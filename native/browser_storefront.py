"""Exercise the browser UI against the compiled server. Chromium is a test dependency."""
import os
import re
import tempfile
import subprocess
import uuid
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from test_storefront import Client, Server


def checkout_with_voucher(browser, server):
    """Buy in USD from a French account, using distinct saved addresses and a real local voucher."""
    clerk = Client(server)
    def action(client, name, args):
        status, body, _ = client.request('/api/v1/actions/'+name,args)
        assert status == 200, (status, name, body.get('error'))
        return body['value']
    action(clerk,'account.register',{'name':'Store clerk','email':'ui-clerk@example.test','password':'Synthetic checkout clerk passphrase'})
    server.grant('ui-clerk@example.test')
    gift = action(clerk,'voucher.issue',{'currency':'USD','value':10000,'key':str(uuid.uuid4())})['code']
    addr = {'name':'Emma March','street':'Shop Street 9','city':'Paris','postal':'75001','country':'FR'}
    invoice = {**addr,'name':'Emma Invoice','street':'Market Street 6','city':'Lille','postal':'59000'}
    buyer = Client(server)
    credentials = {'email':'ui-customer@example.test','password':'Synthetic checkout browser passphrase'}
    action(buyer,'account.register',{'name':addr['name'],**credentials})
    ctx = browser.new_context(ignore_https_errors=True)
    page = ctx.new_page()
    errors = []
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.goto(server.origin+'/fr/connexion')
    form=page.locator('form[data-form=login]')
    for key, value in credentials.items():
        form.locator(f'[name="{key}"]').fill(value)
    form.locator('button').click()
    page.wait_for_url('**/fr/compte')
    page.locator('a[href="/fr/adresses"]').click()
    addresses=page.locator('form[data-form=addresses]')
    addresses.locator('[data-billing-toggle]').uncheck()
    for prefix, data in [('shipping',addr), ('billing',invoice)]:
        for field, value in data.items():
            entry = addresses.locator(f'[name="{prefix}.{field}"]')
            if prefix == 'shipping' and field == 'country':
                entry.select_option(value)
            else:
                entry.fill(value)
    addresses.locator('button[type=submit]').click()
    page.wait_for_url('**/fr/compte')
    page.goto(server.origin+'/fr/objet/ripple')
    expect(page.locator('.detail-price')).to_contain_text('€')
    page.locator('[data-currency]').select_option('USD')
    expect(page.locator('.detail-price')).to_contain_text('39,00')
    expect(page.locator('.detail-price')).to_contain_text('$')
    page.locator('[data-form=add] button').click()
    expect(page.locator('[data-bind="cart.count"]')).to_have_text('1')
    # On an HTTP fallback connection, deliver an earlier quote after its replacement.
    delayed = []
    page.add_init_script("window.WebSocket = class { constructor() { throw new Error('WebSocket unavailable'); } };")
    def delay_quote(route):
        body = route.request.post_data_json
        if body.get("name") == "checkout.quote" and body["input"].get("voucher") == "DELAYED-EXAMPLE":
            delayed.append(route)
        else:
            route.continue_()
    page.route("**/api/action", delay_quote)
    page.goto(server.origin+'/fr/paiement')
    checkout=page.locator('form[data-form=checkout]')
    expect(checkout.locator('[name=street]')).to_have_value(addr['street'])
    expect(checkout.locator('[name="billing.street"]')).to_have_value(invoice['street'])
    expect(page.locator('[data-quote-summary] .total b').last).to_contain_text('39,00')
    code=checkout.locator('[name=voucher]')
    code.fill('INVALID-EXAMPLE')
    checkout.locator('[data-quote]').click()
    expect(checkout.locator('[data-error]')).to_be_visible()
    expect(checkout.locator('[data-place]')).to_be_disabled()
    code.fill('DELAYED-EXAMPLE')
    checkout.locator('[data-quote]').click()
    expect(checkout.locator('[data-quote]')).to_be_disabled()
    code.fill(gift)
    checkout.locator('[data-quote]').click()
    expect(page.locator('[data-quote-summary] .total b').last).to_contain_text('0,00')
    expect(checkout.locator('[data-place]')).to_be_enabled()
    assert len(delayed) == 1
    with page.expect_response(lambda response: response.request == delayed[0].request):
        delayed[0].continue_()
    expect(checkout.locator('[data-place]')).to_be_enabled()
    expect(checkout.locator('[data-error]')).to_have_count(0)
    checkout.locator('[name=terms]').check()
    checkout.locator('[data-place]').click()
    page.wait_for_url('**/fr/commande/*')
    expect(page.locator('main .total b').last).to_contain_text('0,00')
    expect(page.locator('[data-pay-order]')).to_have_count(0)
    # Chromium's download manager sometimes cancels HTTPS downloads from the self-signed
    # test certificate when it opens a new connection. Fetch the linked PDF in the same
    # browser context instead, with the customer's cookies.
    link = page.locator('main a[download]')
    expect(link).to_have_attribute('href', re.compile(r'^/api/invoices/RGL-[0-9a-f]+\.pdf$'))
    response = page.request.get(server.origin + link.get_attribute('href'))
    assert response.ok and response.headers['content-type'] == 'application/pdf', response.status
    pdf = Path(tempfile.mkdtemp()) / 'invoice.pdf'
    pdf.write_bytes(response.body())
    assert pdf.read_bytes().startswith(b'%PDF')
    invoice_text=subprocess.check_output(['pdftotext','-layout',pdf,'-']).decode()
    for part in ('Facture',invoice['street'],'USD'):
        assert part in invoice_text, part
    assert not errors,errors
    ctx.close()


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
                expect(page.locator("[data-inspect-toggle]")).to_have_count(0)
                page.locator("footer a[href='/de/entwickler']").click()
                page.locator("[data-inspect-toggle]").click()
                form=page.locator('form[data-form="add"]')
                form.locator("button").click()
                loaded = page.evaluate("performance.getEntriesByType('resource').map(e => new URL(e.name).pathname)")
                assert not any(path.endswith(("/qr.js", "/components.js", "/capture.js")) for path in loaded), loaded
                inspector=page.locator(".inspect-dialog[open]")
                expect(inspector.locator("textarea")).to_have_value(re.compile('"key": "add"'))
                inspector.locator("select").select_option("en")
                expect(inspector.locator("textarea")).to_have_value(re.compile('"lang": "en"'))
                inspector.get_by_role("button",name="RGL-Methode").click()
                # Guests see translations; RGL source is reserved for administrators by default.
                expect(inspector).to_contain_text("Shop-Verwaltung reserviert")
                expect(inspector.locator("textarea")).to_have_value("")
                inspector.get_by_role("button",name="Schließen").click()
                expect(page.locator('[data-bind="cart.count"]')).to_have_text("0")
                page.locator(".inspect-bar button").click()
                page.goto(server.origin+"/de/objekt/ripple")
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
                    expect(page.locator('a[href="/en/admin"], a[href="/en/editor"]')).to_have_count(0)
                    expect(page.locator('.account-addresses a[href="/en/addresses"]')).to_have_count(1)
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
                # Expiring the session in a second tab must return a stale account page to sign-in.
                page.goto(server.origin + "/de/konto")
                second = context.new_page()
                second.goto(server.origin + "/de/konto")
                second.locator('[data-act="logout"]').click()
                second.wait_for_url(server.origin + "/de")
                page.locator('.account-addresses a').click()
                expect(page.locator('[data-form="login"]')).to_be_visible()
                expect(page).to_have_url(re.compile(r"/de/anmelden\?next="))
                expect(page.locator("#notice")).not_to_contain_text("Verbindung unterbrochen")
                second.close()
                checkout_with_voucher(browser,server)
                browser.close()
        finally:
            server.close()


if __name__=="__main__":
    run()
    print("Native HTTPS shop: signup, USD voucher purchase, saved addresses, French invoice, layout and ZIP export passed")
