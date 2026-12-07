"""Test the hosted shop in Chromium with synthetic customers and a temporary database."""
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def open_checkout(page, origin, language, currency, product):
    detail, checkout = ("objekt", "kasse") if language == "de" else ("object", "checkout")
    page.goto(f"{origin}/{language}/{detail}/{product}?currency={currency}")
    page.locator('[data-form="add"] button').click()
    expect(page.locator('[data-bind="cart.count"]')).to_have_text("1")
    page.goto(f"{origin}/{language}/{checkout}?currency={currency}")


def guest_return(browser, origin):
    with browser.new_context(ignore_https_errors=True) as ctx:
        page = ctx.new_page()
        open_checkout(page, origin, "en", "USD", "ripple")
        expect(page.locator('[data-form="checkout"]')).to_have_count(0)
        page.get_by_role("main").get_by_role("link", name="Register", exact=True).click()
        href = page.locator('main a[href^="/signin-with-chatgpt"]').get_attribute("href")
        assert parse_qs(urlsplit(href).query)["return_to"] == ["/en/checkout?currency=USD"]


def buy(browser, origin, language, currency, product, use_voucher, starting, discount, due):
    with browser.new_context(ignore_https_errors=True, extra_http_headers={"x-fixture-account": "customer"}) as ctx:
        # Both action transports must lead to the same recorded order.
        if language == "en":
            ctx.add_init_script("window.WebSocket = class { constructor() { throw Error('Use HTTP'); } };")
        ctx.add_cookies([{"url": origin, "name": "rgl_preferences", "value": "v1.deny"}])
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        open_checkout(page, origin, language, currency, product)
        checkout = page.locator('[data-form="checkout"]')
        place = checkout.locator("[data-place]")
        expect(place).to_be_enabled()
        expect(checkout.locator('[name="email"], [name="street"]')).to_have_count(0)
        if use_voucher:
            checkout.locator("[data-demo-voucher]").click()
            expect(checkout.locator("[data-demo-balance]")).not_to_be_empty()
            expect(checkout.locator('[name="voucher"]')).to_have_value("DEMO100" if starting else "")
            expect(place).to_be_enabled()
        checkout.locator('[name="terms"]').check()
        place.click()
        receipt = "bestellung" if language == "de" else "order"
        page.wait_for_url(f"**/{receipt}/*")

        receipt_path = urlsplit(page.url).path
        snapshot = ctx.request.get(origin + "/api/page" + receipt_path)
        assert snapshot.ok, snapshot.status
        order = snapshot.json()["state"]["orders"][0]
        assert order["id"] == receipt_path.rsplit("/", 1)[1]
        assert (order["currency"], order["discount"], order["total"]) == (currency, discount, due)
        grant = ctx.request.post(origin + "/api/action", headers={"Origin": origin},
                                 data={"name": "demo.voucher", "input": {"currency": currency}})
        assert grant.ok, grant.status
        assert grant.json()["result"]["value"]["remaining"] == starting - discount

        note = "Demoshop" if language == "de" else "no items are shipped"
        expect(page.locator("main [role=status]")).to_contain_text(note)
        expect(page.locator("main .total")).to_contain_text("€" if currency == "EUR" else "$")
        expect(page.locator("[data-pay-order], main a[download]")).to_have_count(0)
        assert not errors, errors


def run():
    with tempfile.TemporaryDirectory() as tmp:
        cert = Path(tmp)
        subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
                        "-nodes", "-keyout", str(cert / "key.pem"), "-out", str(cert / "cert.pem"),
                        "-subj", "/CN=localhost", "-days", "1", "-addext", "subjectAltName=DNS:localhost"],
                       check=True, capture_output=True)
        server = subprocess.Popen(["node", "tests/fixtures/hosted-key-server.mjs", tmp], cwd=ROOT,
                                  stdout=subprocess.PIPE, text=True)
        try:
            origin = server.stdout.readline().strip()
            assert origin.startswith("https://localhost:"), origin
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                             args=["--no-sandbox", "--disable-dev-shm-usage"])
                guest_return(browser, origin)
                buy(browser, origin, "de", "EUR", "ripple", True, 10000, 3400, 0)
                buy(browser, origin, "en", "USD", "arc", True, 10000, 10000, 8900)
                buy(browser, origin, "en", "USD", "ripple", True, 0, 0, 3900)
                buy(browser, origin, "de", "EUR", "ripple", False, 6600, 0, 3400)
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("Hosted checkout passed guest sign-in return, EUR/USD, full, partial, exhausted and unused credit.")


if __name__ == "__main__":
    run()
