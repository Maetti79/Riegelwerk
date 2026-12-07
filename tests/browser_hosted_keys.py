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
        finish(verify, "verify")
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
    print("Hosted HTTPS: customer and admin passkey enrollment, second keys, verification, guest denial and persistent admin role passed.")


if __name__ == "__main__":
    run()
