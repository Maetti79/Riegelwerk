"""Verify the hosted adapter with real WebAuthn ceremonies and temporary browser identities."""
import os
import sqlite3
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def add_authenticator(cdp):
    return cdp.send("WebAuthn.addVirtualAuthenticator", {"options": {
        "protocol": "ctap2", "transport": "internal", "hasResidentKey": True,
        "hasUserVerification": True, "isUserVerified": True,
        "automaticPresenceSimulation": True,
    }})["authenticatorId"]


def account_flow(browser, origin, account):
    ctx = browser.new_context(ignore_https_errors=True, extra_http_headers={"x-fixture-account": account})
    try:
        page = ctx.new_page()
        cdp = ctx.new_cdp_session(page)
        cdp.send("WebAuthn.enable")
        first = add_authenticator(cdp)
        page.goto(origin + "/en/account")
        enroll = page.locator('[data-act="enrollHostedKey"]')
        verify = page.locator('[data-act="verifyHostedKey"]')
        expect(enroll).to_be_enabled()
        admin_api = origin + "/api/page/en/admin"
        admin_status = 200 if account == "owner" else 403
        assert ctx.request.get(admin_api).status == admin_status
        key_api = origin + "/api/account/keys/"
        assert ctx.request.post(key_api + "register/options", data={}, headers={"Origin": "https://elsewhere.example"}).status == 403

        def finish(button, kind):
            with page.expect_response(lambda r: r.url == key_api + kind + "/finish") as received:
                button.click()
            assert received.value.status == 200, (received.value.status, received.value.text())

        finish(enroll, "register")
        state = lambda: ctx.request.get(origin + "/api/page/en/account").json()["state"]
        assert state()["hostedKeys"] == {"count": 1, "verified": True}
        cookie = next(c for c in ctx.cookies() if c["name"] == "__Host-rgl_device")
        assert cookie["secure"] and cookie["httpOnly"] and cookie["sameSite"] == "Strict"
        ctx.clear_cookies(name="__Host-rgl_device")
        page.reload()
        expect(enroll).to_be_disabled()
        assert ctx.request.get(admin_api).status == 403
        assert state()["orders"] == [] and state()["profile"] is None
        assert ctx.request.post(key_api + "register/options", data={}, headers={"Origin": origin}).status == 403
        # A click from the login screen triggers a private registration snapshot.
        page.goto(origin + "/de/anmelden?currency=USD")
        with page.expect_response(lambda r: "/api/page/de/registrieren" in r.url) as denied:
            page.locator('main a[href^="/de/registrieren"]').click()
        assert denied.value.status == 403
        expect(page).to_have_url(origin + "/de/konto?next=register&currency=USD")
        expect(verify).to_be_visible()
        expect(page.locator("#notice")).not_to_contain_text("Verbindung unterbrochen")
        finish(verify, "verify")
        expect(page).to_have_url(origin + "/de/registrieren?currency=USD")
        expect(page.locator('[data-form="register"]')).to_be_visible()
        page.goto(origin + "/en/account")
        assert state()["hostedKeys"]["verified"]
        assert ctx.request.get(admin_api).status == admin_status
        expect(enroll).to_be_enabled()
        # The account can add a second, separate security key.
        cdp.send("WebAuthn.removeVirtualAuthenticator", {"authenticatorId": first})
        add_authenticator(cdp)
        finish(enroll, "register")
        assert state()["hostedKeys"] == {"count": 2, "verified": True}
    finally:
        ctx.close()


def guest_login_links(browser, origin):
    locales = [
        ("de", "anmelden", "Anmelden", "Passwort vergessen?", "de-de"),
        ("en", "login", "Sign in", "Forgot your password?", "en"),
        ("fr", "connexion", None, "Mot de passe oublié ?", "fr-fr"),
        ("it", "accesso", None, "Password dimenticata?", "it-it"),
        ("es", "iniciar-sesion", None, "¿Has olvidado tu contraseña?", "es-es"),
    ]
    with browser.new_context(ignore_https_errors=True, viewport={"width": 360, "height": 800}) as ctx:
        page = ctx.new_page()
        for lang, slug, label, recovery, help_locale in locales:
            page.goto(f"{origin}/{lang}")
            entry = page.locator("header a.header-login")
            expect(entry).to_be_visible()
            if label:
                expect(entry).to_have_text(label)
            expect(entry).to_have_attribute("href", f"/{lang}/{slug}")
            entry.click()
            help_url = f"https://help.openai.com/{help_locale}/articles/4936828-resetting-or-changing-your-chatgpt-password"
            link = page.get_by_role("link", name=recovery, exact=True)
            expect(link).to_be_visible()
            expect(link).to_have_attribute("href", help_url)
            expect(page.locator('main a[href^="/signin-with-chatgpt"]')).to_have_attribute("target", "_top")


def browser_contexts(browser, origin):
    account = origin + "/de/konto"
    preview = origin.replace("localhost", "127.0.0.1") + "/preview-frame"
    for signed in (True, False):
        headers = {"x-fixture-account": "customer"} if signed else {}
        ctx = browser.new_context(ignore_https_errors=True, extra_http_headers=headers)
        try:
            page = ctx.new_page()
            page.goto(preview)
            frame = page.frame_locator("iframe")
            direct = frame.get_by_role("link", name="Konto in neuem Tab öffnen")
            expect(direct).to_be_visible()
            expect(direct).to_have_attribute("href", account + "?next=checkout")
            expect(direct).to_have_attribute("rel", "noopener noreferrer")
            expect(frame.locator('[data-act="enrollHostedKey"]')).to_be_hidden()
            with ctx.expect_page() as opened:
                direct.click()
            opened.value.wait_for_load_state()
            expect(opened.value).to_have_url(account + "?next=checkout")
            if signed:
                expect(opened.value.locator('[data-act="enrollHostedKey"]')).to_be_enabled()
            alias = account.replace("localhost", "127.0.0.1")
            page.goto(alias)
            direct = page.get_by_role("link", name="Konto in neuem Tab öffnen")
            expect(direct).to_be_visible()
            expect(direct).to_have_attribute("href", account)
            expect(page.locator('[data-act="enrollHostedKey"]')).to_have_count(0)
            if signed:
                response = ctx.request.post(alias.split("/de/")[0] + "/api/account/keys/register/options",
                                            headers={"Origin": alias.split("/de/")[0]}, data={})
                assert response.status == 403
        finally:
            ctx.close()


def browser_errors(browser, origin):
    ctx = browser.new_context(ignore_https_errors=True, extra_http_headers={"x-fixture-account": "customer"})
    try:
        page = ctx.new_page()
        account = origin + "/fr/compte"
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        # Refusal by a top-level permissions policy needs its own explanation.
        def block_creation(route):
            response = route.fetch()
            route.fulfill(response=response, headers={
                **response.headers, "Permissions-Policy": "publickey-credentials-create=()"})
        page.route(account, block_creation)
        page.goto(account)
        expect(page.locator("[data-passkey-note]")).to_contain_text("Votre navigateur bloque")
        expect(page.locator('[data-act="enrollHostedKey"]')).to_be_hidden()
        expect(page.locator("[data-passkey-direct]")).to_be_hidden()
        page.unroute(account, block_creation)
        page.goto(account)
        enroll = page.locator('[data-act="enrollHostedKey"]')
        expect(enroll).to_be_enabled()
        requests = []
        page.on("request", lambda req: requests.append(req.url) if "/api/account/keys/" in req.url else None)
        for error, hint in (("NotAllowedError", "Réessayez"), ("InvalidStateError", "déjà enregistrée"),
                            ("NotSupportedError", "navigateur à jour")):
            page.evaluate("""code => Object.defineProperty(navigator.credentials, "create", {
                configurable: true, value: async () => { throw new DOMException("private browser details", code); }
            }) && true""", error)
            enroll.click()
            expect(page.locator("#notice")).to_contain_text(hint)
            expect(page.locator("#notice")).not_to_contain_text("private browser details")
        assert requests and all(url.endswith("register/options") for url in requests)
        assert not errors, errors
        page.add_init_script('Object.defineProperty(window, "PublicKeyCredential", {value: undefined})')
        page.reload()
        expect(page.locator("[data-passkey-note]")).to_contain_text("navigateur à jour")
        expect(enroll).to_be_hidden()
    finally:
        ctx.close()


def run():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        directory = Path(tmp)
        subprocess.run(["openssl","req","-x509","-newkey","ec","-pkeyopt","ec_paramgen_curve:prime256v1",
                        "-nodes","-keyout",str(directory/"key.pem"),"-out",str(directory/"cert.pem"),
                        "-subj","/CN=localhost","-days","1","-addext","subjectAltName=DNS:localhost"],
                       check=True, capture_output=True)
        server = subprocess.Popen(["node","tests/fixtures/hosted-key-server.mjs",tmp], cwd=ROOT,
                                  stdout=subprocess.PIPE, text=True)
        try:
            origin = server.stdout.readline().strip()
            assert origin.startswith("https://localhost:")
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                         args=["--no-sandbox","--disable-dev-shm-usage"])
            guest = browser.new_context(ignore_https_errors=True)
            assert guest.request.post(origin + "/api/account/keys/register/options", data={},headers={"Origin":origin}).status == 401
            guest.close()
            guest_login_links(browser, origin)
            browser_contexts(browser, origin)
            browser_errors(browser, origin)
            for account in ("customer", "owner"):
                account_flow(browser, origin, account)
            with sqlite3.connect(directory/"shop.sqlite") as db:
                assert db.execute("SELECT account,admin FROM shop_roles WHERE admin=1").fetchall() == [("fixture-owner",1)]
                db.execute("UPDATE shop_roles SET admin=0 WHERE account='fixture-owner'")
            owner = browser.new_context(ignore_https_errors=True, extra_http_headers={"x-fixture-account": "owner"})
            owner.request.get(origin + "/en/account")
            with sqlite3.connect(directory/"shop.sqlite") as db:
                assert db.execute("SELECT admin FROM shop_roles WHERE account='fixture-owner'").fetchone() == (0,)
            owner.close()
            browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("Hosted HTTPS: customer and admin passkey enrollment, second keys, verification, guest denial and persistent admin role, first-party handoff, browser policy and localized errors passed.")


if __name__ == "__main__":
    run()
