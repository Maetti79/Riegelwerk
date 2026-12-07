"""Loopback HTTPS benchmark. Run with python3 native/bench_http.py [--requests 1000]."""
import argparse
import concurrent.futures
import gzip
import http.client
import json
import math
import ssl
import statistics
import tempfile
import threading
import time
from pathlib import Path
from test_storefront import Server


def run(server, count, clients):
    tls = ssl.create_default_context(cafile=str(server.cert))
    tls.minimum_version = ssl.TLSVersion.TLSv1_3
    paths = ["/de", "/de/objekt/arc", "/ui/app.js", "/ui/framework.css", "/ui/demo/studio.webm"]
    assets = Path(__file__).resolve().parents[1] / "public"
    expected = {p: (assets / p[4:]).read_bytes() for p in paths[2:]}
    barrier = threading.Barrier(clients + 1)

    def visit(client):
        # Four active connections per direct IP, inside the server's five-slot budget.
        address = f"127.0.0.{1 + client // 4}"
        conn = http.client.HTTPSConnection("127.0.0.1", server.port, context=tls,
                                           source_address=(address, 0), timeout=12)
        results = []
        try:
            conn.request("GET", "/de", headers={"Connection": "close"})
            first = conn.getresponse()
            cookie = first.getheader("Set-Cookie").split(";", 1)[0]
            assert first.status == 200 and first.read()
            barrier.wait(timeout=20)
            for i in range(client, count, clients):
                path = paths[i % len(paths)]
                headers = {"Cookie": cookie, "Accept-Encoding": "gzip"}
                if path.endswith(".webm"):
                    headers["Range"] = "bytes=32-1055"
                opened = conn.sock is None
                start = time.perf_counter_ns()
                conn.request("GET", path, headers=headers)
                response = conn.getresponse()
                body = response.read()
                elapsed = (time.perf_counter_ns() - start) / 1e6
                raw = gzip.decompress(body) if response.getheader("Content-Encoding") == "gzip" else body
                if path.endswith(".webm"):
                    good = response.status == 206 and raw == expected[path][32:1056]
                elif path in expected:
                    good = response.status == 200 and raw == expected[path]
                else:
                    good = response.status == 200 and b'id="initial-state"' in raw and b"</html>" in raw
                if not good:
                    raise RuntimeError(f"Unexpected response for {path}: {response.status}")
                results.append((elapsed, len(body), opened))
        finally:
            conn.close()
        return results

    with concurrent.futures.ThreadPoolExecutor(max_workers=clients) as pool:
        futures = [pool.submit(visit, client) for client in range(clients)]
        barrier.wait(timeout=20)
        start = time.perf_counter()
        rows = [r for f in futures for r in f.result()]
        seconds = time.perf_counter() - start
    times = sorted(r[0] for r in rows)
    return dict(requests=len(rows), clients=clients, bytes=sum(r[1] for r in rows),
                connections=sum(r[2] for r in rows), requests_per_second=round(len(rows) / seconds, 1),
                median_ms=round(statistics.median(times), 2), p95_ms=round(times[math.ceil(.95 * len(times)) - 1], 2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--requests", type=int, default=1000)
    parser.add_argument("--clients", type=int, choices=range(1, 33), default=16, metavar="1..32")
    args = parser.parse_args()
    if args.requests < args.clients:
        parser.error("Provide at least one request per client")
    with tempfile.TemporaryDirectory() as work:
        server = Server(Path(work), tls=True)
        try:
            print(json.dumps(run(server, args.requests, args.clients)))
        finally:
            server.close()
