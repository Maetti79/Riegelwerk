"""Issue a test voucher in the native back office and redeem it as a different customer."""
import os
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from test_actions import order
from test_storefront import Client, Server


def run():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        server = Server(Path(tmp), tls=True)
        try:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                args=["--no-sandbox", "--disable-dev-shm-usage"],
            )
            ctx = browser.new_context(ignore_https_errors=True)
            page = ctx.new_page()
            email = "merchant@example.test"
            customer = Client(server)
            credentials = {"name": "Shop owner", "email": email, "password": "Shop-owner-test-passphrase"}
            assert customer.request("/api/auth/signup", credentials)[0] == 200
            assert customer.request("/api/v1/actions/merchant.settings", {})[0] == 403
            page.goto(server.origin + "/en/shop-settings?section=vouchers")
            expect(page.locator('[data-form="login"]')).to_be_visible()
            server.grant(email)
            # Sign in through the same browser entry an operator uses.
            login = page.locator('[data-form="login"]')
            login.locator('[name="email"]').fill(email)
            login.locator('[name="password"]').fill(credentials["password"])
            login.locator('button[type="submit"],button.btn.primary').last.click()
            page.wait_for_url(lambda url: urlsplit(url).path == "/en/shop-settings")
            page.goto(server.origin + "/en/admin")
            page.locator('#rgl-admin-navigation a[href*="?section=vouchers"]').click()
            issue = page.locator("[data-voucher-issue]")
            issue.locator('[name="value"]').fill("100.00")
            issue.locator('[name="currency"]').select_option("USD")
            issue.locator('button[type="submit"]').click()
            code = page.locator("[data-issued-code] code").inner_text()
            page.locator("[data-dismiss-code]").click()
            expect(page.locator("[data-voucher-list]")).to_contain_text(code[-4:])
            assert code not in page.locator("main").inner_text()

            buyer = Client(server)
            credentials = {"name": "Shop buyer", "email": "buyer@example.test", "password": "Shop-buyer-test-passphrase"}
            assert buyer.request("/api/auth/signup", credentials)[0] == 200
            assert buyer.action("cart", {"id": "ripple", "qty": 1})[0] == 200
            fields = {**order(), "email": credentials["email"], "currency": "USD", "voucher": code}
            status, quote, _ = buyer.request("/api/v1/actions/checkout.quote", {"currency": "USD", "voucher": code})
            assert status == 200 and quote["value"]["total"] == 0 and quote["value"]["discount"] > 0
            status, placed = buyer.action("checkout", {**fields, "expectedTotal": 0})
            assert status == 200 and not placed.get("paymentRequired")
            order_id = placed["id"]

            page.locator('#rgl-admin-navigation a[href*="?section=invoices"]').click()
            filters = page.locator('[data-admin-form="orders"]')
            filters.locator('[name="currency"]').select_option("USD")
            filters.locator('button[type="submit"]').click()
            pdf = page.locator(f'a[href="/api/invoices/{order_id}.pdf"]')
            expect(pdf).to_be_visible()
            response = ctx.request.get(server.origin + pdf.get_attribute("href"))
            assert response.ok and response.body().startswith(b"%PDF-")
            page.goto(server.origin + "/en/shop-settings?section=vouchers")
            page.locator("[data-voucher-disable]").click()
            page.locator("[data-confirm-disable]").click()
            expect(page.locator("[data-voucher-list]")).to_contain_text("Disabled")
            browser.close()
        finally:
            server.close()
    print("Native HTTPS merchant: role check, USD voucher redemption, invoice PDF and voucher deactivation passed.")


if __name__ == "__main__":
    run()
