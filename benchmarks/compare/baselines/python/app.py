"""Baseline: FastAPI + uvicorn (uvloop, httptools) + sqlite3. A typical modern Python API stack."""
import html
import json
import os
import re
import secrets
import sqlite3
import threading
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

DB = os.environ["BASELINE_DB"]
local = threading.local()
app = FastAPI()
SID = re.compile(r"^[a-f0-9]{32}$")


def db():
    if not hasattr(local, "conn"):
        local.conn = sqlite3.connect(DB, isolation_level=None, check_same_thread=False)
        local.conn.execute("PRAGMA synchronous=FULL")
        local.conn.execute("PRAGMA busy_timeout=5000")
    return local.conn


def en(value):
    return value.get("en", "") if isinstance(value, dict) else str(value)


def euro(cents):
    return f"{cents / 100:.2f}".replace(".", ",") + " €"


@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    rows = [json.loads(r[0]) for r in
            db().execute("SELECT data FROM products WHERE active=1 ORDER BY position LIMIT 6").fetchall()]
    cards = "".join(
        f'<article class="card"><a href="/en/product/{html.escape(p["id"])}"><h2>{html.escape(en(p["name"]))}</h2></a>'
        f'<p>{html.escape(en(p["description"]))}</p><p class="price">{euro(p["price"])}</p><form method="post" '
        f'action="/api/cart"><input type="hidden" name="id" value="{html.escape(p["id"])}"><button>Add to cart'
        '</button></form></article>' for p in rows)
    state = json.dumps({"products": rows}).replace("<", "\\u003c")
    body = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" '
            'content="width=device-width,initial-scale=1"><title>Shop</title>'
            '<meta name="description" content="Lighting, ceramics and everyday objects. Selected for their form, their material and the place they hold in daily life."><meta property="og:type" content="website"><meta property="og:title" content="The studio collection"><meta property="og:description" content="Lighting, ceramics and everyday objects. Selected for their form, their material and the place they hold in daily life."><meta property="og:locale" content="en_GB">'
            '<link rel="stylesheet" href="/shop.css">'
            '</head><body><header><a href="/">Shop</a><nav><a href="/catalog">Catalog</a><a href="/cart">Cart</a>'
            f'</nav></header><main><h1>Featured</h1><section class="grid">{cards}</section></main>'
            '<footer>Benchmark baseline</footer><script type="application/json" id="initial-state">'
            f'{state}</script></body></html>')
    response = HTMLResponse(body)
    if not SID.match(request.cookies.get("sid", "")):
        response.set_cookie("sid", secrets.token_hex(16), httponly=True, samesite="lax")
    return response


@app.post("/api/products")
def products():
    rows = db().execute("SELECT data FROM products WHERE active=1 ORDER BY position").fetchall()
    return {"value": [json.loads(r[0]) for r in rows]}


class Item(BaseModel):
    id: str = Field(max_length=80)
    qty: int = Field(ge=1, le=99)
    key: str = Field(pattern=r"^[0-9a-f-]{36}$")


@app.post("/api/cart")
def cart(item: Item, request: Request):
    session = request.cookies.get("sid", "")
    if not SID.match(session):
        return JSONResponse({"error": "form"}, 400)
    return write(session, item.id, item.qty, item.key)


def write(session, product, qty, key):
    conn = db()
    if not conn.execute("SELECT 1 FROM products WHERE id=? AND active=1", (product,)).fetchone():
        return JSONResponse({"error": "form"}, 400)
    conn.execute("BEGIN IMMEDIATE")
    try:
        if conn.execute("INSERT OR IGNORE INTO cart_requests VALUES(?,?,?,?)", (session, key, product, qty)).rowcount:
            conn.execute("INSERT INTO cart VALUES(?,?,?) ON CONFLICT(session,product) DO UPDATE SET "
                         "qty=min(99,qty+excluded.qty)", (session, product, qty))
        n = conn.execute("SELECT coalesce(sum(qty),0) FROM cart WHERE session=?", (session,)).fetchone()[0]
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    return {"value": {"count": n}}
