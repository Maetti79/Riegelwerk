"""Edit the home page copy in the back office, then send and handle a contact message."""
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
            errors = []
            visitor = browser.new_context(ignore_https_errors=True).new_page()
            visitor.on("pageerror", lambda e: errors.append(str(e)))
            visitor.goto(server.origin + "/en/contact")
            form = visitor.locator('[data-form="contact"]')
            form.locator('[name="name"]').fill("Grace")
            form.locator('[name="email"]').fill("grace@example.test")
            form.locator('[name="message"]').fill("Do you ship the Fold tray to Switzerland?")
            shot(visitor, "contact-page")
            form.locator("button").click()
            expect(visitor.locator("#notice")).to_contain_text("Thank you")
            # The server limits connections per address; the visitor's live connection would hold one.
            visitor.context.close()

            owner = browser.new_context(ignore_https_errors=True).new_page()
            owner.on("pageerror", lambda e: errors.append(str(e)))
            email, password = "texts@example.test", "Texts-owner-test-passphrase"
            assert Client(server).request("/api/auth/signup", {"name": "Owner", "email": email, "password": password})[0] == 200
            server.grant(email)
            owner.goto(server.origin + "/en/login?next=merchant")
            login = owner.locator('[data-form="login"]')
            expect(login).to_be_visible(timeout=8000)
            login.locator('[name="email"]').fill(email)
            login.locator('[name="password"]').fill(password)
            login.locator("button.btn.primary").last.click()
            owner.wait_for_url(lambda url: urlsplit(url).path == "/en/shop-settings")

            owner.goto(server.origin + "/en/shop-settings?section=messages")
            message = owner.locator("[data-message]")
            expect(message).to_contain_text("Switzerland")
            shot(owner, "admin-messages")
            message.locator('[data-message-state="done"]').click()
            expect(owner.locator("[data-message]")).to_have_count(0)

            owner.goto(server.origin + "/en/shop-settings?section=content")
            panel = owner.locator('[data-merchant-panel="content"]')
            panel.locator('[name="content_heroTitle_en"]').fill("Handmade in")
            panel.locator('[name="content_heroItalic_en"]').fill("Hamburg.")
            shot(owner, "admin-texts")
            owner.locator(".rgl-merchant-save button[type=submit]").click()
            expect(owner.locator("#notice")).to_contain_text("Saved")
            expect(owner.locator("body")).not_to_have_attribute("aria-busy", "true", timeout=10000)
            # The subtitle lives with the shop title.
            owner.goto(server.origin + "/en/shop-settings?section=shop")
            owner.locator('[data-merchant-panel="shop"] [name="content_footerLine_en"]').fill("Small batch objects since 2019.")
            owner.locator(".rgl-merchant-save button[type=submit]").click()
            expect(owner.locator("#notice")).to_contain_text("Saved")
            expect(owner.locator("body")).not_to_have_attribute("aria-busy", "true", timeout=10000)
            owner.goto(server.origin + "/en")
            expect(owner.locator(".hero h1")).to_contain_text("Handmade in")
            expect(owner.locator(".hero h1 em")).to_have_text("Hamburg.")
            expect(owner.locator("footer.footer")).to_contain_text("Small batch objects since 2019.")
            shot(owner, "home-edited")
            assert not errors, errors
        finally:
            server.close()


if __name__ == "__main__":
    run()
    print("Edited shop texts appear on the home page; contact messages reach the back office.")
