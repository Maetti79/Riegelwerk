"""Set the shop title and subtitle, describe and reorder a category, and publish a page in the back office."""
import os
import re
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from test_storefront import Client, Server

SHOTS = os.environ.get("RGL_SCREENSHOTS")


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")), full_page=True)


def idle(page):
    expect(page.locator("body")).not_to_have_attribute("aria-busy", "true", timeout=10000)


def run():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        server = Server(Path(tmp), tls=True)
        try:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                         args=["--no-sandbox", "--disable-dev-shm-usage"])
            errors = []
            email, password = "pages@example.test", "Pages-owner-passphrase"
            assert Client(server).request("/api/v1/actions/account.register", {"name": "Owner", "email": email, "password": password})[0] == 200
            server.grant(email)
            owner = browser.new_context(ignore_https_errors=True).new_page()
            owner.on("pageerror", lambda e: errors.append(str(e)))
            owner.goto(server.origin + "/en/login?next=merchant")
            login = owner.locator('[data-form="login"]')
            expect(login).to_be_visible(timeout=8000)
            login.locator('[name="email"]').fill(email)
            login.locator('[name="password"]').fill(password)
            login.locator("button.btn.primary").last.click()
            expect(owner).not_to_have_url(re.compile(r"/login"), timeout=8000)

            # Shop: title and subtitle.
            owner.goto(server.origin + "/en/shop-settings?section=shop")
            panel = owner.locator('[data-merchant-panel="shop"]')
            expect(panel).to_be_visible(timeout=8000)
            panel.locator('[name="brand"]').fill("Atelier Nord")
            panel.locator('[name="content_footerLine_en"]').fill("Ceramics from Hamburg")
            owner.locator(".rgl-merchant-save button[type=submit]").click()
            expect(owner.locator("#notice")).to_contain_text("Saved")
            idle(owner)
            shot(owner, "shop-title")

            # Categories: description and order.
            owner.goto(server.origin + "/en/shop-settings?section=categories")
            rows = owner.locator("[data-category]")
            expect(rows.first).to_be_visible(timeout=8000)
            second_id = rows.nth(1).locator('[name="categoryId"]').input_value()
            expect(rows.first.locator("legend")).to_contain_text("products")
            rows.nth(1).locator('[data-move="-1"]').click()
            expect(rows.first.locator('[name="categoryId"]')).to_have_value(second_id)
            rows.first.locator("details summary").click()
            rows.first.locator('[name="description_en"]').fill("Our favourite pieces.")
            owner.locator(".rgl-merchant-save button[type=submit]").click()
            expect(owner.locator("#notice")).to_contain_text("Saved")
            idle(owner)

            # Pages: a new published page linked in the footer.
            owner.goto(server.origin + "/en/shop-settings?section=pages")
            owner.locator("[data-add-page]").click()
            page = owner.locator("[data-page]").last
            page.locator('[name="pageId"]').fill("about")
            page.locator('[name="pagePublished"]').check()
            page.locator('[name="pageTitle_en"]').fill("About us")
            page.locator('[name="pageBody_en"]').fill("We make ceramics.\n\nVisit us in Hamburg.")
            shot(owner, "pages-admin")
            owner.locator(".rgl-merchant-save button[type=submit]").click()
            expect(owner.locator("#notice")).to_contain_text("Saved")
            idle(owner)

            visitor = browser.new_context(ignore_https_errors=True).new_page()
            visitor.on("pageerror", lambda e: errors.append(str(e)))
            owner.context.close()
            visitor.goto(server.origin + "/en")
            expect(visitor).to_have_title("Ceramics from Hamburg · Atelier Nord")
            expect(visitor.locator(".site-header .brand")).to_contain_text("Atelier Nord")
            expect(visitor.locator("footer")).to_contain_text("Ceramics from Hamburg")
            visitor.locator("footer a", has_text="About us").click()
            expect(visitor.locator("main h1")).to_have_text("About us")
            expect(visitor.locator("main p").nth(1)).to_have_text("Visit us in Hamburg.")
            expect(visitor).to_have_title("About us · Atelier Nord")
            visitor.goto(server.origin + "/en/category/" + second_id)
            expect(visitor.locator(".category-intro")).to_have_text("Our favourite pieces.")
            shot(visitor, "category-intro")
            assert errors == [], errors
            print("Shop title, categories and pages in the browser: ok")
        finally:
            server.close()


if __name__ == "__main__":
    run()
