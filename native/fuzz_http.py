"""Mutation fuzzer for the native HTTP front door.

Usage: python3 native/fuzz_http.py [seconds]

Starts a server (build/rgl, or the binary in RGL_BIN, for example an
AddressSanitizer build) and sends mutated variants of real requests: headers,
JSON actions, ranges, WebSocket upgrades and page loads. Fails when the
process dies or stops answering a normal request.
"""
import os
import random
import socket
import sys
import tempfile
import time
from pathlib import Path

import test_storefront as storefront

SEEDS = [
    b"GET / HTTP/1.1\r\nHost: localhost\r\nAccept: text/html\r\n\r\n",
    b"GET /de/kollektion?q=arc&sort=price HTTP/1.1\r\nHost: localhost\r\nCookie: rgl_session=" + b"a" * 64 + b"\r\n\r\n",
    b"GET /img/ripple.webp HTTP/1.1\r\nHost: localhost\r\nRange: bytes=10-200,300-400\r\nIf-None-Match: \"x\"\r\n\r\n",
    b"POST /api/v1/actions/basket.add HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n"
    b"Content-Length: 46\r\n\r\n{\"id\":\"ripple\",\"qty\":2,\"key\":\"abc-123-xyz\"}",
    b"POST /api/v1/actions/order.place HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n"
    b"Content-Length: 61\r\n\r\n{\"name\":\"A\",\"items\":[{\"id\":\"x\",\"qty\":1e308}],\"lang\":\"\xff\"}",
    b"POST /mcp HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\n"
    b"Content-Length: 58\r\n\r\n{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\",\"params\":{}}",
    b"GET /live HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
    b"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nOrigin: http://localhost\r\n\r\n\x81\x85\x00\x00\x00\x00hello",
    b"POST /api/webhooks/stripe HTTP/1.1\r\nHost: localhost\r\nStripe-Signature: t=1,v1=00\r\nContent-Length: 2\r\n\r\n{}",
    b"GET /api/page/en/order/RGL-12345678 HTTP/1.1\r\nHost: localhost\r\n\r\n",
    b"GET /api/downloads/" + b"f" * 32 + b" HTTP/1.1\r\nHost: localhost\r\nRange: bytes=-5\r\n\r\n",
]
TOKENS = [b"\r\n", b"\n", b"\x00", b"%00", b"%2e%2e/", b"../", b"\xff\xfe", b"{", b"}", b"[", b"\"", b"\\u0000",
          b"Content-Length: 99999999999999999999\r\n", b"Transfer-Encoding: chunked\r\n", b"Range: bytes=0-0,0-0,0-0\r\n",
          b"-1", b"18446744073709551616", b"1e400", b"\xc0\xae", b" " * 300, b"A" * 5000]


def mutate(seed, rng):
    data = bytearray(seed)
    for _ in range(rng.randint(1, 6)):
        op = rng.random()
        at = rng.randrange(len(data) + 1)
        if op < .35:
            data[at:at] = rng.choice(TOKENS)
        elif op < .6 and data:
            del data[at:at + rng.randint(1, 16)]
        elif op < .85 and data:
            for i in range(at, min(len(data), at + rng.randint(1, 8))):
                data[i] = rng.randrange(256)
        else:
            data[at:at] = bytes(data[max(0, at - 64):at])
    return bytes(data)


def send(port, raw):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1) as s:
            s.sendall(raw)
            s.shutdown(socket.SHUT_WR)
            while s.recv(65536):
                pass
    except OSError:
        pass


def main():
    seconds = float(sys.argv[1]) if len(sys.argv) > 1 else 60
    if os.environ.get("RGL_BIN"):
        storefront.BIN = Path(os.environ["RGL_BIN"])
    rng = random.Random(int(os.environ.get("RGL_FUZZ_SEED", "1")))
    with tempfile.TemporaryDirectory() as folder:
        server = storefront.Server(Path(folder))
        try:
            end, sent = time.time() + seconds, 0
            while time.time() < end:
                send(server.port, mutate(rng.choice(SEEDS), rng))
                sent += 1
                if sent % 500 == 0:
                    if server.process.poll() is not None:
                        raise SystemExit(f"server exited after {sent} inputs")
                    status = storefront.Client(server).request("/api/v1/actions/shop.state", {})[0]
                    if status != 200:
                        raise SystemExit(f"health check failed with {status} after {sent} inputs")
            if server.process.poll() is not None:
                raise SystemExit("server exited")
            print(f"{sent} mutated requests, server healthy")
        finally:
            server.close()


if __name__ == "__main__":
    main()
