"""Exercise the browser UI against the compiled server. Chromium is a test dependency."""
import os
import re
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from test_storefront import Server


def run():
    with tempfile.TemporaryDirectory() as tmp:
        server=Server(Path(tmp),tls=True)
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN","/usr/bin/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
                context=browser.new_context(ignore_https_errors=True)
                page=context.new_page()
                errors=[]
                page.on("pageerror",lambda e: errors.append(str(e)))
                page.goto(server.origin+"/de/objekt/ripple")
                form=page.locator('form[data-form="add"]')
                page.locator("[data-inspect-toggle]").click()
                form.locator("button").click()
                loaded = page.evaluate("performance.getEntriesByType('resource').map(e => new URL(e.name).pathname)")
                assert not any(path.endswith(("/qr.js", "/components.js", "/capture.js")) for path in loaded), loaded
                inspector=page.locator(".inspect-dialog[open]")
                expect(inspector.locator("textarea")).to_have_value(re.compile('"key": "add"'))
                inspector.locator("select").select_option("en")
                expect(inspector.locator("textarea")).to_have_value(re.compile('"lang": "en"'))
                inspector.get_by_role("button",name="RGL-Methode").click()
                expect(inspector.locator("textarea")).to_have_value(re.compile("Store.add"))
                inspector.get_by_role("button",name="Schließen").click()
                expect(page.locator('[data-bind="cart.count"]')).to_have_text("0")
                page.locator(".inspect-bar button").click()
                form.locator('[name="qty"]').fill("2")
                form.locator("button").click()
                expect(page.locator('[data-bind="cart.count"]')).to_have_text("2")
                page.goto(server.origin+"/de/kasse")
                expect(page.locator('[data-form="checkout"]')).to_have_count(0)
                page.locator('a[href*="registrieren?next=checkout"]').click()
                form=page.locator('[data-form="signup"]')
                email="browser-testing@example.test"
                for k,v in {"name":"Browser Test","email":email,"password":"Browser-only test passphrase"}.items():
                    form.locator(f'[name="{k}"]').fill(v)
                form.locator("button").click();page.wait_for_url("**/de/kasse")
                page.goto(server.origin+"/de/kasse");form=page.locator('[data-form="checkout"]')
                for k,v in {"name":"Browser Test","email":email,"street":"Studio 21","city":"Berlin","postal":"10115"}.items():
                    form.locator(f'[name="{k}"]').fill(v)
                form.locator('[name="terms"]').check()
                form.locator('button[type="submit"],button.btn.primary').last.click()
                page.wait_for_url("**/de/bestellung/*")
                expect(page.locator(".total")).to_contain_text("68,00")
                server.grant(email)
                page.goto(server.origin+"/en/account")
                for width in (1440,768,390,320):
                    page.set_viewport_size({"width":width,"height":850})
                    panel=page.locator(".account-panel")
                    expect(panel.locator(".account-email")).to_have_text(email)
                    expect(panel.locator(".account-management a")).to_have_count(2)
                    metrics=panel.evaluate("""el => {
                      const rect = q => el.querySelector(q).getBoundingClientRect();
                      return [rect('.account-actions').top-rect('.account-identity').bottom,
                              rect('.account-actions .btn').height,
                              document.documentElement.scrollWidth-window.innerWidth];
                    }""")
                    assert metrics[0] >= 20 and metrics[1] >= 44 and metrics[2] <= 1,(width,metrics)
                page.set_viewport_size({"width":1280,"height":850})
                page.goto(server.origin+"/de/gestaltung");design=page.locator('[data-form="design"]')
                design.locator('[name="brand"]').fill("Native Edition")
                design.locator('button.btn.primary').click()
                expect(page.locator("#notice")).to_be_visible()
                page.reload()
                expect(page.locator('[name="brand"]')).to_have_value("Native Edition")
                page.goto(server.origin+"/de/verwaltung")
                expect(page.locator('[data-admin-kpi="revenue"]')).to_contain_text("68,00")
                expect(page.locator('[data-admin-chart]')).to_have_count(2)
                lookup = page.locator('[data-admin-form="customers"]')
                lookup.locator('[name="q"]').fill(email)
                lookup.locator('button[type="submit"]').click()
                customer = page.locator('[data-admin-region="customers"] [data-admin-customer]').first
                customer.click()
                expect(page.locator('[data-admin-detail="customer"]')).to_contain_text(email)
                page.locator('[data-admin-detail="customer"] [data-admin-order]').first.click()
                receipt = page.locator('[data-admin-detail="order"]')
                expect(receipt).to_contain_text("Ripple")
                expect(receipt).to_contain_text("Studio 21")
                receipt.locator("[data-status]").select_option("prepared")
                expect(page.locator("#notice")).to_contain_text("Gespeichert")
                page.locator("[data-window-close]").click()
                filters = page.locator('[data-admin-form="orders"]')
                filters.locator('[name="status"]').select_option("prepared")
                filters.locator('button[type="submit"]').click()
                expect(page.locator('[data-admin-region="orders"] [data-admin-order]')).to_have_count(1)
                page.locator('[data-act="catalogExport"]').click()
                expect(page.locator('[data-export-status] a')).to_be_visible(timeout=15000)
                assert not errors,errors
                browser.close()
        finally:
            server.close()


if __name__=="__main__":
    run()
    print("Native HTTPS browser shop: signup, purchase, layout save and ZIP export passed")
