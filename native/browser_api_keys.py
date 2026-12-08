"""Create, use and revoke an API key in the back office, and confirm the password before a refund."""
import os
import re
import sqlite3
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from test_actions import order
from test_storefront import Client, Server

SHOTS = os.environ.get("RGL_SCREENSHOTS")


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")), full_page=True)


def idle(page):
    # The back office marks running work with aria-busy on <body> and ignores clicks meanwhile.
    expect(page.locator("body")).not_to_have_attribute("aria-busy", "true", timeout=10000)


def run():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        server = Server(Path(tmp), tls=True)
        try:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage"])
            errors = []
            email, password = "keys@example.test", "Keys-owner-passphrase"
            shopper = Client(server)
            assert shopper.request("/api/v1/actions/account.register", {"name": "Owner", "email": email, "password": password})[0] == 200
            server.grant(email)
            shopper.request("/api/v1/actions/basket.set", {"id": "ripple", "qty": 1})
            placed = shopper.request("/api/v1/actions/order.place", order())[1]["value"]["id"]

            owner = browser.new_context(ignore_https_errors=True).new_page()
            owner.on("pageerror", lambda e: errors.append(str(e)))
            owner.goto(server.origin + "/en/login?next=merchant")
            login = owner.locator('[data-form="login"]')
            expect(login).to_be_visible(timeout=8000)
            login.locator('[name="email"]').fill(email)
            login.locator('[name="password"]').fill(password)
            login.locator("button.btn.primary").last.click()
            expect(owner).not_to_have_url(re.compile(r"/login"), timeout=8000)

            owner.goto(server.origin + "/en/shop-settings?section=apiKeys")
            create = owner.locator("[data-key-create]")
            expect(create).to_be_visible(timeout=8000)
            create.locator('[name="name"]').fill("Claude agent")
            create.locator('[name="scope"][value="orders:write"]').check()
            create.locator("button.btn.primary").click()
            secret = owner.locator(".rgl-key-secret")
            expect(secret).to_have_text(re.compile(r"^rgl_[0-9a-f]{12}_[0-9a-f]{64}$"))
            token = secret.inner_text()
            expect(owner.locator("[data-key-list]")).to_contain_text("Claude agent")
            idle(owner)
            shot(owner, "api-keys")

            agent = Client(server)
            status, body, _ = agent.request("/api/v1/actions/admin.dashboard", {}, headers={"Authorization": "Bearer " + token})
            assert status == 200, body
            status, body, _ = agent.request("/api/v1/actions/order.refund", {"id": placed, "amount": 100},
                                            headers={"Authorization": "Bearer " + token})
            assert (status, body["error"]) == (403, "scope"), body

            owner.locator("[data-key-revoke]").first.click()
            expect(owner.locator("[data-key-list]")).to_contain_text("Revoked")
            idle(owner)
            assert agent.request("/api/v1/actions/admin.dashboard", {}, headers={"Authorization": "Bearer " + token})[0] == 401

            # Ten minutes after sign-in, a refund asks for the password and then goes through.
            with sqlite3.connect(server.data / "rgl.sqlite") as db:
                db.execute("UPDATE customer_sessions SET confirmed=unixepoch()-601")
            owner.goto(server.origin + "/en/admin?section=orders")
            idle(owner)
            owner.locator(f'[data-admin-order="{placed}"]').first.click()
            owner.locator("summary", has_text="Refund").click()
            refund = owner.locator('form[data-order-action="order.refund"]')
            refund.locator('[name="amount"]').fill("1.00")
            refund.locator("button").click()
            dialog = owner.locator("dialog.rgl-stepup")
            expect(dialog).to_be_visible()
            dialog.locator('[name="password"]').fill("not-the-password")
            dialog.locator("button.btn.primary").click()
            expect(dialog.locator(".inline-error")).to_be_visible()
            shot(owner, "step-up")
            dialog.locator('[name="password"]').fill(password)
            dialog.locator("button.btn.primary").click()
            expect(dialog).to_have_count(0)
            expect(owner.locator(".rgl-dash-detail")).to_contain_text("Refunded")
            assert errors == [], errors
            print("API keys and password confirmation in the browser: ok")
        finally:
            server.close()


if __name__ == "__main__":
    run()
