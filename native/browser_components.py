"""Browser regression for passkeys, the demo controls and private camera capture."""
import os
from pathlib import Path
import tempfile
import subprocess
import json
from playwright.sync_api import sync_playwright,expect
from test_storefront import Client, Server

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
                page.locator("[data-act=logout]").click();page.wait_for_url("**/en")
                api=Client(server);status,res,_=api.request("/api/v1/actions/account.login",dict(email=email,password=pwd));assert status==200,res
                pending=res["value"];assert pending["requiresPasskey"] and not pending["signed"]
                assert api.request("/api/v1/actions/order.place",{})[0]==401
                page.goto(pending["verificationUrl"]);page.locator("[data-act=confirmPasskey]").click();expect(page.locator("#notice")).to_contain_text("Confirmed")
                assert api.request("/api/v1/actions/account.complete",{"ticket":pending["ticket"]})[1]["value"]["signed"]
                assert api.request("/api/v1/actions/account.complete",{"ticket":pending["ticket"]})[0]!=200
                cookie=next(iter(api.jar));context.add_cookies([{"name":"wa_session","value":cookie.value,"url":server.origin}])
                page.goto(server.origin+"/en/components");expect(page.locator("[data-kit]")).to_be_visible()
                page.locator("[data-display]").select_option("table");page.locator("[data-find]").fill("ripple");expect(page.locator("[data-samples] tbody tr")).to_have_count(1)
                page.locator("[data-demo=tour]").click();expect(page.locator(".kit-tour")).to_be_visible();page.locator("[data-demo=next]").click();expect(page.locator(".kit-tour h3")).to_have_text("Feedback");page.keyboard.press("Escape")
                page.locator("[data-zoom=arc]").click();expect(page.locator(".kit-zoom")).to_be_visible();page.keyboard.press("Escape")
                page.locator("[data-qr] input").fill("Formwerk · Köln");page.locator("[data-qr] button").click();expect(page.locator("[data-code] svg path")).to_be_visible()
                png=page.locator("[data-code] svg").screenshot()
                qr=subprocess.run([os.environ.get("ZBAR_BIN","zbarimg"),"--quiet","--raw","-"],input=png,capture_output=True,check=True)
                assert qr.stdout.decode().strip()=="Formwerk · Köln",qr.stdout
                page.locator("[data-demo=spinner]").click();expect(page.locator("#loading")).to_be_visible();page.wait_for_timeout(4600);expect(page.locator("#loading")).to_be_visible();expect(page.locator("#loading")).to_be_hidden(timeout=2000)
                page.locator("[data-device=video]").click();expect(page.locator("[data-camera]")).to_be_visible();expect(page.locator("[data-camera]")).to_have_js_property("videoWidth",640)
                page.locator("[data-record]").click();expect(page.locator("[data-stop]")).to_be_enabled();page.wait_for_timeout(1600);page.locator("[data-stop]").click();expect(page.locator("[data-saved] a")).to_contain_text("MP4",timeout=20000)
                page.goto(server.origin+"/en/collection?sort=low&view=table");expect(page.locator("table.wa-table tbody tr").first).to_be_visible()
                assert not errors,errors;browser.close()
        finally:server.close()

if __name__=="__main__":
    run();print("Passkey enrollment, MFA across browser/API, components, camera, level meter and private recording passed")
