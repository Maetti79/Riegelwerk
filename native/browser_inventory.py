"""Configure a second currency, a reduced tax class, stock and a digital product in the native back office."""
import os
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from test_storefront import Client, Server

SHOTS = os.environ.get("RGL_SCREENSHOTS")


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")), full_page=True)


def run():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        server = Server(Path(tmp), tls=True)
        try:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage"])
            page = browser.new_context(ignore_https_errors=True).new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            email, password = "stock@example.test", "Stock-owner-test-passphrase"
            assert Client(server).request("/api/auth/signup", {"name": "Owner", "email": email, "password": password})[0] == 200
            server.grant(email)
            page.goto(server.origin + "/en/login?next=merchant")
            login = page.locator('[data-form="login"]')
            login.locator('[name="email"]').fill(email)
            login.locator('[name="password"]').fill(password)
            login.locator('button.btn.primary').last.click()
            page.wait_for_url(lambda url: urlsplit(url).path == "/en/shop-settings")

            # Delivery: offer CHF and add a reduced tax class.
            page.goto(server.origin + "/en/shop-settings?section=delivery")
            panel = page.locator('[data-merchant-panel="delivery"]')
            expect(panel).to_be_visible()
            panel.locator('[name="currency_CHF"]').check()
            panel.locator('[name="taxMode"]').select_option("inclusive_vat")
            panel.locator("[data-add-tax-class]").click()
            added = panel.locator("[data-tax-class]").last
            added.locator('[name="taxClassId"]').fill("reduced")
            added.locator('[name="taxClassRate"]').fill("7")
            for code in ("de", "en", "fr", "it", "es"):
                added.locator('[name="label_' + code + '"]').fill("Reduced")
            panel.locator("[data-tax-class]").first.locator('[name="taxClassRate"]').fill("19")
            shot(page, "merchant-delivery")
            page.locator(".rgl-merchant-save button[type=submit]").click()
            expect(page.locator("#notice")).to_contain_text("Saved")

            # Product: CHF price, reduced class, low stock, then a digital file.
            page.goto(server.origin + "/en/admin?section=products")
            page.locator('[data-edit="ripple"]').click()
            form = page.locator('[data-form="product"]')
            delivery = form.locator("[data-delivery]")
            delivery.locator('[name="prices_CHF"]').fill("42.00")
            delivery.locator('[name="taxClass"]').select_option("reduced")
            delivery.locator('[name="stock"]').fill("3")
            delivery.locator("[data-product-type]").select_option("digital")
            expect(delivery.locator("[data-download-box]")).to_be_visible()
            upload = Path(tmp) / "guide.pdf"
            upload.write_bytes(os.urandom(70_000))
            delivery.locator("[data-download-upload]").set_input_files(str(upload))
            expect(delivery.locator("[data-download-name]")).to_have_text("guide.pdf")
            shot(page, "product-editor")
            form.locator('[data-rgl-element="product.save"]').click()
            expect(page.locator("#notice")).to_contain_text("Saved")

            # Storefront: CHF selector, digital and stock notes.
            page.goto(server.origin + "/en/object/ripple")
            expect(page.locator(".stock-note")).to_contain_text("Digital download")
            expect(page.locator(".stock-note")).to_contain_text("Only 3 left")
            page.locator("[data-currency]").first.select_option("CHF")
            expect(page.locator(".detail-price")).to_contain_text("42")
            shot(page, "product-page")
            assert not errors, errors
        finally:
            server.close()


if __name__ == "__main__":
    run()
    print("Back office configured currencies, tax classes, stock and a digital product.")
