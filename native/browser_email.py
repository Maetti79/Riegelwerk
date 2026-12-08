"""Reset a password from the email link, then edit a template and ship, refund and cancel orders in the back office."""
import os
import re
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


def sign_in(page, server, email, password, next_route=""):
    page.goto(server.origin + "/en/login" + ("?next=" + next_route if next_route else ""))
    login = page.locator('[data-form="login"]')
    expect(login).to_be_visible(timeout=8000)
    login.locator('[name="email"]').fill(email)
    login.locator('[name="password"]').fill(password)
    login.locator("button.btn.primary").last.click()
    expect(page).not_to_have_url(re.compile(r"/login"), timeout=8000)


def run():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        server = Server(Path(tmp), tls=True)
        try:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage"])
            errors = []

            # Customer: confirmation reminder and the forgot-password flow. Without SMTP messages are held,
            # so the last step checks the error path with a token that was never issued.
            customer = browser.new_context(ignore_https_errors=True).new_page()
            customer.on("pageerror", lambda e: errors.append(str(e)))
            email, password = "reset@example.test", "Reset-browser-passphrase"
            api = Client(server)
            assert api.request("/api/v1/actions/account.register", {"name": "Reset", "email": email, "password": password})[0] == 200
            sign_in(customer, server, email, password)
            customer.goto(server.origin + "/en/account")
            expect(customer.locator(".account-verify")).to_be_visible()
            customer.locator('[data-act="verifyResend"]').click()
            expect(customer.locator("#notice")).to_contain_text("on its way")
            # Signed out, in a fresh browser: the login form links to the reset page. Close the first
            # browser so its live connection does not count against the per-address connection limit.
            customer.context.close()
            customer = browser.new_context(ignore_https_errors=True).new_page()
            customer.on("pageerror", lambda e: errors.append(str(e)))
            customer.goto(server.origin + "/en/login")
            customer.locator('a[href$="/en/reset-password"]').first.click()
            request = customer.locator('[data-form="resetRequest"]')
            expect(request).to_be_visible()
            request.locator('[name="email"]').fill(email)
            request.locator("button").click()
            expect(customer.locator(".rgl-inline-note")).to_contain_text("60 minutes")
            customer.goto(server.origin + "/en/reset-password#" + "0" * 64)
            complete = customer.locator('[data-form="resetComplete"]')
            complete.locator('[name="password"]').fill("A-new-browser-passphrase")
            complete.locator("button").click()
            expect(customer.locator("#notice")).to_contain_text(re.compile("invalid|expired", re.I))
            shot(customer, "reset-invalid")
            customer.context.close()

            # Owner: templates, invoice text and the order workflow.
            owner = browser.new_context(ignore_https_errors=True).new_page()
            owner.on("pageerror", lambda e: errors.append(str(e)))
            owner_email, owner_password = "workflow@example.test", "Workflow-owner-passphrase"
            shopper = Client(server)
            assert shopper.request("/api/v1/actions/account.register",
                                   {"name": "Owner", "email": owner_email, "password": owner_password})[0] == 200
            server.grant(owner_email)
            ids = []
            for _ in range(2):
                shopper.request("/api/v1/actions/basket.set", {"id": "ripple", "qty": 1})
                ids.append(shopper.request("/api/v1/actions/order.place", order())[1]["value"]["id"])
            sign_in(owner, server, owner_email, owner_password, "merchant")
            owner.goto(server.origin + "/en/shop-settings?section=emails")
            template = owner.locator("[data-mail-template]")
            expect(template).to_be_visible(timeout=8000)
            template.locator('[name="type"]').select_option("order.shipped")
            template.locator('[name="subject"]').fill("On its way: ")
            template.locator('[data-placeholder="order"]').click()
            template.locator("[data-mail-preview]").click()
            expect(owner.locator("[data-preview-subject]")).to_have_text("On its way: RGL-1A2B3C4D")
            template.locator("button.btn.primary").click()
            expect(owner.locator("#notice")).to_contain_text("Saved")
            shot(owner, "mail-templates")
            owner.goto(server.origin + "/en/shop-settings?section=invoiceTemplate")
            invoice = owner.locator("[data-invoice-template]")
            invoice.locator('[name="footer"]').fill("IBAN DE00 1234 5678")
            invoice.locator("[data-invoice-preview]").click()
            expect(owner.locator("[data-invoice-link] a")).to_be_visible()
            owner.goto(server.origin + "/en/shop-settings?section=outbox")
            expect(owner.locator("[data-outbox-list]")).to_contain_text("Held")

            owner.goto(server.origin + "/en/admin?section=orders")
            owner.locator(f'[data-admin-order="{ids[0]}"]').first.click()
            ship = owner.locator('form[data-order-action="order.ship"]')
            owner.locator("summary", has_text="Ship").click()
            ship.locator('[name="tracking"]').fill("00340434161234567890")
            ship.locator("button").click()
            expect(owner.locator(".rgl-dash-history")).to_contain_text("00340434161234567890")
            idle(owner)
            owner.locator("summary", has_text="Refund").click()
            refund = owner.locator('form[data-order-action="order.refund"]')
            refund.locator('[name="amount"]').fill("10.00")
            refund.locator("button").click()
            expect(owner.locator(".rgl-dash-detail")).to_contain_text("Refunded")
            idle(owner)
            shot(owner, "order-workflow")
            owner.locator("#window [data-window-close]").click()
            expect(owner.locator("#window")).not_to_be_visible()
            idle(owner)
            owner.locator(f'[data-admin-order="{ids[1]}"]').first.click()
            expect(owner.locator(".rgl-dash-detail .rgl-dash-receipt strong")).to_have_text(ids[1])
            owner.locator("summary", has_text="Cancel order").click()
            owner.locator('form[data-order-action="order.cancel"] button').click()
            expect(owner.locator(".rgl-dash-history")).to_contain_text("Canceled")
            assert errors == [], errors
            print("email and order workflow in the browser: ok")
        finally:
            server.close()


if __name__ == "__main__":
    run()
