"""Helpers shared by the native browser tests (native/browser_*.py)."""
import os
import re
from pathlib import Path

from playwright.sync_api import expect

SHOTS = os.environ.get("RGL_SCREENSHOTS")


def shot(page, name):
    """Save a full-page screenshot when RGL_SCREENSHOTS names a folder."""
    if SHOTS:
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")), full_page=True)


def idle(page):
    """Wait until the back office has finished its work; it ignores clicks while <body> is aria-busy."""
    expect(page.locator("body")).not_to_have_attribute("aria-busy", "true", timeout=10000)


def sign_in(page, server, email, password, next_route=""):
    """Sign in through the login form and wait until the browser has left the login page."""
    page.goto(server.origin + "/en/login" + ("?next=" + next_route if next_route else ""))
    login = page.locator('[data-form="login"]')
    expect(login).to_be_visible(timeout=8000)
    login.locator('[name="email"]').fill(email)
    login.locator('[name="password"]').fill(password)
    login.locator("button.btn.primary").last.click()
    expect(page).not_to_have_url(re.compile(r"/login"), timeout=8000)
