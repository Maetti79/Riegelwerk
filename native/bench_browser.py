"""Measure a fresh Chromium shop visit and a second navigation in the same profile."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from playwright.sync_api import sync_playwright
from test_storefront import Server


def measure(server, shaped):
    pem = subprocess.check_output(["openssl","x509","-in",server.cert,"-pubkey","-noout"])
    der = subprocess.check_output(["openssl","pkey","-pubin","-outform","DER"], input=pem)
    pin = base64.b64encode(hashlib.sha256(der).digest()).decode()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium"),
                                     args=["--no-sandbox", "--disable-dev-shm-usage",
                                           "--ignore-certificate-errors-spki-list=" + pin])
        context = browser.new_context(viewport={"width":1280, "height":800},device_scale_factor=1)
        page = context.new_page()
        page.add_init_script("""new PerformanceObserver(list => {
          for (const entry of list.getEntries()) window.benchLcp = entry.startTime;
        }).observe({type:"largest-contentful-paint", buffered:true});""")
        if shaped:
            cdp = context.new_cdp_session(page)
            cdp.send("Network.enable")
            cdp.send("Network.emulateNetworkConditions", {
                "offline":False, "latency":40, "downloadThroughput":1_250_000, "uploadThroughput":250_000
            })
        for visit in ["cold","repeat"]:
            page.goto(server.origin + "/de")
            page.locator(".bag [data-bind]").wait_for()
            page.wait_for_load_state("networkidle")
            assert page.locator(".bag [data-bind]").inner_text() == "0"
            result = page.evaluate("""() => {
                const rows = [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")]
                    .filter(entry => entry.name.startsWith(location.origin + "/"));
                if (rows.some(e => ![200,304].includes(e.responseStatus))) throw Error("Incomplete navigation");
                return {
                    lcp_ms: Math.round(window.benchLcp || 0),
                    transfer_bytes: rows.reduce((sum,e) => sum + e.transferSize,0),
                    network_requests: rows.filter(e => e.transferSize > 0).length,
                    html_body_bytes: rows[0].encodedBodySize,
                    hero: new URL(document.querySelector(".hero-photo img").currentSrc).pathname
                };
            }""")
            print(json.dumps({"visit":visit, **result}), flush=True)
            page.goto("about:blank")
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wan", action="store_true", help="Emulate 40 ms latency and 10/2 Mbit/s in Chromium")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        server = Server(Path(work), tls=True)
        try:
            measure(server, args.wan)
        finally:
            server.close()
