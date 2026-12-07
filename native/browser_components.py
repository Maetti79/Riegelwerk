"""Browser regression for passkeys, the demo controls and private camera capture."""
import os
from pathlib import Path
import tempfile
import subprocess
import json
from playwright.sync_api import sync_playwright,expect
from test_storefront import Client, Server

def check_tour_spotlight(page):
    target = page.locator(".filter-row.kit-highlight")
    expect(target).to_be_visible()
    bounds = target.bounding_box()
    # Compare the same pixels at the same scroll position, with only the scrim toggled.
    inside = {"x": round(bounds["x"] + 4), "y": round(bounds["y"] + 4), "width": 8, "height": 8}
    outside = {"x": 1, "y": 1, "width": 8, "height": 8}
    lit, dim = (page.screenshot(clip=area) for area in (inside, outside))
    transparent = page.add_style_tag(content=".kit-tour::backdrop { background: transparent !important; }")
    try:
        assert page.screenshot(clip=inside) == lit, "The current target is dimmed"
        assert page.screenshot(clip=outside) != dim, "The surroundings should be dimmed"
    finally:
        transparent.evaluate("(style) => style.remove()")


def check_design(page, server):
    page.goto(server.origin + "/de")
    expect(page.locator(".hero h1")).to_be_visible()
    expect(page.locator("header a[href='/de/komponenten']")).to_have_count(0)
    page.locator("[data-shop-tour]").click()
    expect(page.locator(".kit-tour h3")).to_have_text("Startseite")
    page.keyboard.press("Escape")
    expect(page.locator("[data-shop-tour]")).to_be_focused()

    expect(page.locator("footer a[href='/de/komponenten']")).to_have_count(0)
    page.locator("footer a[href='/de/entwickler']").click()
    page.locator("main a[href='/de/komponenten']").click()
    tabs = page.locator("[data-rgl-tabs] [role=tab]")
    tabs.first.focus()
    page.keyboard.press("ArrowRight")
    expect(page.locator("#kit-pane-statuses")).to_be_visible()
    page.keyboard.press("End")
    page.locator("[data-error-toast]").click()
    expect(page.locator(".rgl-toast--danger")).to_be_visible()
    tabs.first.click()
    trigger = page.locator("[data-rgl-menu] [aria-haspopup]")
    trigger.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    dialog = page.locator("#kit-edit")
    expect(dialog).to_be_visible()
    field = dialog.locator("input")
    field.fill("")
    dialog.locator("button[type=submit]").click()
    expect(field).to_have_attribute("aria-invalid", "true")
    field.fill("Winterkatalog")
    dialog.locator("button[type=submit]").click()
    expect(page.locator("[data-item-title]")).to_have_text("Winterkatalog")
    page.locator("[data-approve-trigger]").click()
    page.locator("[data-confirm]").click()
    expect(page.locator("[data-pending]")).to_have_text("0")
    page.locator("[data-refresh]").click()
    expect(page.locator("[data-rgl-overlay]")).to_be_visible()
    expect(page.locator("[data-rgl-overlay]")).to_be_hidden()
    page.locator("[data-demo=spinner]").click()
    expect(page.locator("#loading")).to_be_visible()
    expect(page.locator("#loading")).to_be_hidden(timeout=7000)
    expect(page.locator(".rgl-toast--danger")).to_be_visible()
    page.locator(".rgl-toast--danger button").click()

    # Optional settings stay in this document until the visitor opts in.
    before = page.locator("html").get_attribute("data-theme")
    page.locator("[data-rgl-theme]").click()
    assert page.evaluate("localStorage.getItem('riegelwerk-theme')") is None
    page.reload()
    expect(page.locator("html")).to_have_attribute("data-theme", before)
    page.locator("[data-preference-choice=allow]").click()
    page.locator("[data-rgl-theme]").click()
    theme = page.locator("html").get_attribute("data-theme")
    page.reload()
    expect(page.locator("html")).to_have_attribute("data-theme", theme)
    page.goto(server.origin+"/de/cookies")
    page.locator("[data-rgl-cookie-preferences] [data-preference-choice=deny]").click()
    assert page.evaluate("localStorage.getItem('riegelwerk-theme')") is None
    assert not any(c["name"]=="rgl_lang" for c in page.context.cookies())
    page.goto(server.origin+"/de/komponenten")
    for width in (1440, 768, 390):
        page.set_viewport_size({"width":width, "height":880})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        if width < 900:
            page.locator("[data-rgl-open=kit-drawer]").click()
            page.locator("#kit-drawer [data-section=feedback]").click()
            expect(page.locator("#kit-drawer")).to_be_hidden()
    page.goto(server.origin+"/de/kollektion?view=table")
    page.locator("[data-shop-tour]").click()
    page.locator(".kit-tour [data-demo=next]").click()
    expect(page.locator(".kit-tour h3")).to_have_text("Kollektion")
    check_tour_spotlight(page)
    page.set_viewport_size({"width": 1280, "height": 850})
    check_tour_spotlight(page)
    page.keyboard.press("Escape")
    expect(page.locator(".kit-highlight")).to_have_count(0)
    expect(page.locator(".table-product-photo").first).to_be_visible()
    page.locator(".collection .search-form input").fill("Ripple")
    page.locator(".collection .search-form button").click()
    expect(page.locator(".rgl-table tbody tr")).to_have_count(1)
    expect(page.locator(".rgl-table tbody tr img")).to_be_visible()

def run():
    with tempfile.TemporaryDirectory() as tmp:
        server=Server(Path(tmp),tls=True,passkeys=True)
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN","/usr/bin/chromium"),args=["--no-sandbox","--disable-dev-shm-usage","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
                context=browser.new_context(ignore_https_errors=True,permissions=["camera","microphone"])
                page=context.new_page();page.set_default_timeout(10000)
                cdp=context.new_cdp_session(page);cdp.send("WebAuthn.enable")
                cdp.send("WebAuthn.addVirtualAuthenticator",{"options":{"protocol":"ctap2","transport":"internal","hasResidentKey":True,"hasUserVerification":True,"isUserVerified":True,"automaticPresenceSimulation":True}})
                errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
                email="passkey@example.test";pwd="test-secret-browser-auth"
                page.goto(server.origin+"/en/register");form=page.locator('[data-form=signup]')
                for k,v in dict(name="Browser Shopper",email=email,password=pwd).items():form.locator('[name='+k+']').fill(v)
                form.locator("button").click();page.wait_for_url("**/en/account")
                form=page.locator("[data-form=passkey]");form.locator("[name=password]").fill(pwd);form.locator("button").click();expect(page.locator("#notice")).to_be_visible()
                expect(form.locator("[name=password]")).to_have_value("")
                # A second enrollment first needs a verified assertion from an existing key.
                challenge=page.evaluate("""async password => (await (await fetch('/api/v1/actions/passkey.enroll',
                    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})})).json()).value""",pwd)
                assert challenge["requiresPasskey"] and "publicKey" not in challenge
                page.locator("[data-act=logout]").click();page.wait_for_url("**/en")
                api=Client(server);status,res,_=api.request("/api/v1/actions/account.login",dict(email=email,password=pwd));assert status==200,res
                pending=res["value"];assert pending["requiresPasskey"] and not pending["signed"]
                assert api.request("/api/v1/actions/order.place",{})[0]==401
                page.goto(pending["verificationUrl"]);page.locator("[data-act=confirmPasskey]").click();expect(page.locator("#notice")).to_contain_text("Confirmed")
                assert api.request("/api/v1/actions/account.complete",{"ticket":pending["ticket"]})[1]["value"]["signed"]
                assert api.request("/api/v1/actions/account.complete",{"ticket":pending["ticket"]})[0]!=200
                cookie=next(iter(api.jar));context.add_cookies([{"name":"rgl_session","value":cookie.value,"url":server.origin}])
                page.goto(server.origin+"/en/components");expect(page.locator("[data-kit]")).to_be_visible()
                page.locator("[data-display]").select_option("table");page.locator("[data-find]").fill("ripple");expect(page.locator("[data-samples] tbody tr")).to_have_count(1)
                page.locator("[data-demo=tour]").click();expect(page.locator(".kit-tour")).to_be_visible();page.locator("[data-demo=next]").click();expect(page.locator(".kit-tour h3")).to_have_text("Feedback");page.keyboard.press("Escape")
                page.locator("[data-zoom=arc]").click();expect(page.locator(".kit-zoom")).to_be_visible();page.keyboard.press("Escape")
                page.locator("[data-qr] input").fill("Riegelwerk · Köln");page.locator("[data-qr] button").click();expect(page.locator("[data-code] svg path")).to_be_visible()
                png=page.locator("[data-code] svg").screenshot()
                qr=subprocess.run([os.environ.get("ZBAR_BIN","zbarimg"),"--quiet","--raw","-"],input=png,capture_output=True,check=True)
                assert qr.stdout.decode().strip()=="Riegelwerk · Köln",qr.stdout
                page.locator("[data-demo=spinner]").click();expect(page.locator("#loading")).to_be_visible();page.wait_for_timeout(4600);expect(page.locator("#loading")).to_be_visible();expect(page.locator("#loading")).to_be_hidden(timeout=2000)
                page.locator("[data-device=video]").click();expect(page.locator("[data-camera]")).to_be_visible();expect(page.locator("[data-camera]")).to_have_js_property("videoWidth",640)
                page.locator("[data-record]").click();expect(page.locator("[data-stop]")).to_be_enabled();page.wait_for_timeout(1600);page.locator("[data-stop]").click();expect(page.locator("[data-saved] a")).to_contain_text("MP4",timeout=20000)
                page.goto(server.origin+"/en/collection?sort=low&view=table");expect(page.locator("table.rgl-table tbody tr").first).to_be_visible()
                check_design(page,server)
                assert not errors,errors;browser.close()
        finally:server.close()

if __name__=="__main__":
    run();print("Passkey enrollment, MFA across browser/API, components, camera, level meter and private recording passed")
