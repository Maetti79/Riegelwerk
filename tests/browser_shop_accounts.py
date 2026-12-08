"""Exercise the hosted shop's local accounts with synthetic customers and a virtual security key."""
import os
import secrets
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from browser_hosted_keys import add_authenticator

ROOT = Path(__file__).resolve().parents[1]
ADMIN_EMAIL = "owner@example.test"


def api(ctx, origin, action, body):
    return ctx.request.post(origin + "/api/v1/actions/" + action, data=body, headers={"Origin": origin})


def sign_in(page, origin, email, password, query=""):
    page.goto(origin + "/de/anmelden" + query)
    form = page.locator('form[data-form="login"]')
    form.locator('[name="email"]').fill(email)
    form.locator('[name="password"]').fill(password)
    with page.expect_response(lambda r: r.url.endswith("/api/v1/actions/account.login")) as result:
        form.locator("button").click()
    assert result.value.status == 200


def open_socket(page):
    page.evaluate("""() => new Promise((resolve, reject) => {
        const ws = new WebSocket(new URL("/live", location.href.replace(/^http/, "ws")));
        window.shopTestSocket = ws;
        ws.onopen = () => resolve();
        ws.onerror = () => reject(Error("Test connection failed"));
    })""")


def socket_call(page, name, args=None):
    """Report only whether the action ran; closure also revokes access."""
    return page.evaluate("""([name, input]) => new Promise((resolve, reject) => {
        const ws = window.shopTestSocket;
        if (ws.readyState !== WebSocket.OPEN) return resolve(false);
        const seq = (window.shopTestSeq || 0) + 1;
        window.shopTestSeq = seq;
        function finish(value) {
            clearTimeout(timer);
            ws.removeEventListener("message", reply);
            ws.removeEventListener("close", closed);
            resolve(value);
        }
        const closed = () => finish(false);
        const reply = event => {
            const message = JSON.parse(event.data);
            if (message.type === "result" && message.seq === seq) finish(!message.error && !!message.result);
        };
        const timer = setTimeout(() => reject(Error("No action result")), 6000);
        ws.addEventListener("close", closed, {once:true});
        ws.addEventListener("message", reply);
        ws.send(JSON.stringify({type:"action", seq, name, input}));
    })""", [name, args or {}])


def guest_and_customer(browser, origin):
    email = "customer-local@example.test"
    password, renewed = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    with browser.new_context(ignore_https_errors=True, viewport={"width": 390, "height": 844}) as customer:
        page = customer.new_page()
        page.goto(origin + "/de/anmelden")
        expect(page.locator('main a[href^="/signin-with-chatgpt"]')).to_have_count(0)
        expect(page.get_by_role("link", name="Passwort vergessen?")).to_have_attribute("href", "/de/passwort-zuruecksetzen")
        page.get_by_role("main").get_by_role("link", name="Registrieren", exact=True).click()
        signup = page.locator('form[data-form="signup"]')
        for field, value in {"email": email, "password": password}.items():
            signup.locator(f'[name="{field}"]').fill(value)
        signup.locator("button").click()
        backup = page.locator("dialog[open]").filter(has=page.locator("[data-code-saved]"))
        expect(backup).to_be_visible()
        code = backup.locator("input[readonly]").input_value()
        assert len(code) >= 20
        backup.locator("[data-code-saved]").click()
        expect(page).to_have_url(origin + "/de/konto")
        state = customer.request.get(origin + "/api/page/de/konto").json()["state"]
        assert state["identity"]["signed"] and not state["identity"]["admin"]
        assert api(customer, origin, "admin.dashboard", {}).status == 403
        assert code not in page.url
        assert not page.evaluate("""code => [...Object.values(localStorage), ...Object.values(sessionStorage)]
                                    .some(value => value.includes(code))""", code)

        # A separate browsing context can recover the account without an existing session.
        open_socket(page)
        assert socket_call(page, "demo.voucher", {"currency": "EUR"})
        with browser.new_context(ignore_https_errors=True) as recovery:
            other = recovery.new_page()
            other.goto(origin + "/de/anmelden")
            other.get_by_role("link", name="Passwort vergessen?").click()
            expect(other).to_have_title("Passwort vergessen? · Riegelwerk")
            reset = other.locator('form[data-form="shopResetCode"]')
            for field, value in {"email": email, "recoveryCode": code, "password": renewed}.items():
                reset.locator(f'[name="{field}"]').fill(value)
            with other.expect_response(lambda r: r.url.endswith("/api/v1/actions/password.reset.complete")) as done:
                reset.locator("button").click()
            assert done.value.status == 200
            other.locator("[data-code-saved]").click()
            expect(other.locator('form[data-form="login"]')).to_be_visible()
            assert not customer.request.get(origin + "/api/page/de/konto").json()["state"]["identity"]["signed"]
            assert not socket_call(page, "demo.voucher", {"currency": "EUR"})
            assert api(recovery, origin, "account.login", {"email": email, "password": password}).status == 401
            sign_in(other, origin, email, renewed)
            expect(other).to_have_url(origin + "/de/konto")
            cdp = recovery.new_cdp_session(other)
            cdp.send("WebAuthn.enable")
            add_authenticator(cdp)
            with other.expect_response(lambda r: r.url.endswith("/keys/register/finish")) as enrolled:
                other.locator('[data-act="enrollHostedKey"]').click()
            assert enrolled.value.status == 200
            profile = recovery.request.get(origin + "/api/page/de/konto").json()["state"]
            assert profile["hostedKeys"]["verified"] and profile["hostedKeys"]["count"] == 1
            assert api(recovery, origin, "admin.dashboard", {}).status == 403


def administrator(browser, origin, password):
    dashboard = origin + "/api/page/en/admin"
    with browser.new_context(ignore_https_errors=True) as ctx:
        page = ctx.new_page()
        cdp = ctx.new_cdp_session(page)
        cdp.send("WebAuthn.enable")
        add_authenticator(cdp)

        sign_in(page, origin, ADMIN_EMAIL, password, "?next=admin")
        expect(page).to_have_url(origin + "/de/konto?next=admin")
        assert ctx.request.get(dashboard).status == 403
        assert api(ctx, origin, "admin.dashboard", {}).status == 403
        open_socket(page)
        assert not socket_call(page, "dashboard")
        register_options = origin + "/api/account/keys/register/options"
        assert ctx.request.post(register_options, headers={"Origin": origin}, data={}).status == 403

        # The fixture supplies the trusted provider subject through the server adapter.
        # A password alone cannot add the owner's first key.
        ctx.set_extra_http_headers({"x-fixture-account": "owner"})
        page.reload()
        with page.expect_response(lambda r: r.url.endswith("/keys/register/finish")) as enroll:
            page.locator('[data-act="enrollHostedKey"]').click()
        assert enroll.value.status == 200
        assert ctx.request.get(dashboard).status == 200
        ctx.set_extra_http_headers({})

        page.goto(origin + "/de/konto")
        page.locator('[data-act="logout"]').click()
        expect(page).to_have_url(origin + "/de")
        sign_in(page, origin, ADMIN_EMAIL, password, "?next=admin")
        expect(page.locator('[data-act="verifyHostedKey"]')).to_be_visible()
        expect(page).to_have_url(origin + "/de/konto?next=admin")
        assert ctx.request.get(dashboard).status == 403
        assert api(ctx, origin, "admin.dashboard", {}).status == 403
        with page.expect_response(lambda r: r.url.endswith("/keys/verify/finish")) as verified:
            page.locator('[data-act="verifyHostedKey"]').click()
        assert verified.value.status == 200
        expect(page).to_have_url(origin + "/de/verwaltung")
        assert ctx.request.get(dashboard).status == 200
        assert api(ctx, origin, "admin.dashboard", {}).status == 200

        channel_tab = ctx.new_page()
        channel_tab.goto(origin + "/en/account")
        open_socket(channel_tab)
        assert socket_call(channel_tab, "dashboard")
        old_cookies = [cookie for cookie in ctx.cookies() if cookie["name"].startswith("__Host-rgl")]
        assert any(cookie["name"] == "__Host-rgl_shop" for cookie in old_cookies)
        page.goto(origin + "/de/konto")
        page.locator('[data-act="logout"]').click()
        expect(page).to_have_url(origin + "/de")
        assert ctx.request.get(dashboard).status == 401
        assert not socket_call(channel_tab, "dashboard")
        with browser.new_context(ignore_https_errors=True) as prior_session:
            prior_session.add_cookies(old_cookies)
            assert prior_session.request.get(dashboard).status == 401
            stale_account = prior_session.request.get(origin + "/api/page/en/account").json()["state"]
            assert not stale_account["identity"]["signed"]


def run():
    password = secrets.token_urlsafe(24)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        directory = Path(tmp)
        subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
                        "-nodes", "-keyout", str(directory/"key.pem"), "-out", str(directory/"cert.pem"),
                        "-subj", "/CN=localhost", "-days", "1", "-addext", "subjectAltName=DNS:localhost"],
                       check=True, capture_output=True)
        server = subprocess.Popen(["node", "tests/fixtures/hosted-key-server.mjs", tmp, "--shop-auth"], cwd=ROOT,
                                  env={**os.environ, "RGL_FIXTURE_PASSWORD": password}, stdout=subprocess.PIPE, text=True)
        try:
            origin = server.stdout.readline().strip()
            assert origin.startswith("https://localhost:")
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage"])
            try:
                guest_and_customer(browser, origin)
                administrator(browser, origin, password)
            finally:
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("Hosted email registration, recovery, administrator passkeys and socket revocation passed.")


if __name__ == "__main__":
    run()
