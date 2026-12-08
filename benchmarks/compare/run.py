"""Compare Riegelwerk with baseline stacks on the same machine, data and workload.

python3 benchmarks/compare/run.py --fixture /tmp/rgl-scale/fixture --output results.json

Each server is pinned to CPU 0 and the load generator to CPU 1, so every stack
gets exactly one core. The script measures throughput, latency percentiles,
server CPU time per request and peak memory of the whole server process tree.
"""
import argparse
import json
import os
import shutil
import signal
import socket
import sqlite3
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
LOADGEN = HERE / "loadgen"
TICK = os.sysconf("SC_CLK_TCK")
SERVER_CPU, CLIENT_CPU = "0", "1"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_port(port, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        try:
            socket.create_connection(("127.0.0.1", port), 0.2).close()
            return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"port {port} did not open")


def tree(roots):
    """All live pids below (and including) the given roots."""
    children = {}
    for d in Path("/proc").iterdir():
        if d.name.isdigit():
            try:
                ppid = int((d / "stat").read_text().rsplit(")", 1)[1].split()[1])
                children.setdefault(ppid, []).append(int(d.name))
            except (OSError, IndexError):
                pass
    out, todo = [], list(roots)
    while todo:
        pid = todo.pop()
        out.append(pid)
        todo.extend(children.get(pid, []))
    return out


def cpu_seconds(pids):
    total = 0
    for pid in pids:
        try:
            fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
            total += int(fields[11]) + int(fields[12])
        except (OSError, IndexError):
            pass
    return total / TICK


def memory_mib(pids):
    """Proportional set size: shared pages, such as a memory-mapped database
    file mapped by several connections, count once."""
    total = 0
    for pid in pids:
        try:
            for line in Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines():
                if line.startswith("Pss:"):
                    total += int(line.split()[1])
        except OSError:
            pass
    return total / 1024


class Stack:
    def __init__(self, name, processes, port, paths, scheme="http"):
        self.name, self.processes, self.port, self.paths, self.scheme = name, processes, port, paths, scheme

    @property
    def base(self):
        return f"{self.scheme}://127.0.0.1:{self.port}"

    def roots(self):
        return [p.pid for p in self.processes]

    def stop(self):
        for p in reversed(self.processes):
            if p.poll() is None:
                p.send_signal(signal.SIGTERM)
        for p in self.processes:
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()


def pinned(cmd, **kw):
    return subprocess.Popen(["taskset", "-c", SERVER_CPU, *map(str, cmd)], **kw)


def start_riegelwerk(work, fixture, tls_policy=None):
    data = work / "riegelwerk-state"
    if data.exists():
        shutil.rmtree(data)
    shutil.copytree(fixture / "state", data)
    port = free_port()
    env = {**os.environ, "RGL_KEY_DIR": str(fixture / "keys")}
    args = [REPO / "build/rgl", "serve", REPO / "shop/app.json", "--data", data, "--port", port]
    scheme = "http"
    if tls_policy:
        cert, key = work / "cert.pem", work / "key.pem"
        if not cert.exists():
            subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
                            "-nodes", "-days", "1", "-subj", "/CN=localhost", "-keyout", key, "-out", cert],
                           check=True, capture_output=True)
        args += ["--tls-cert", cert, "--tls-key", key, "--tls-key-exchange", tls_policy]
        scheme = "https"
    proc = pinned(args, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    wait_port(port)
    return Stack("Riegelwerk (C++ native)", [proc], port, {
        "home": ("GET", "/en", "", None),
        "catalog": ("POST", "/api/v1/actions/products.list", "{}", None),
        "cart": ("POST", "/api/v1/actions/basket.add", '{"id":"{{item}}","qty":1,"key":"{{uuid}}"}', "/en"),
    }, scheme)


BASELINE_PATHS = {
    "home": ("GET", "/", "", None),
    "catalog": ("POST", "/api/products", "{}", None),
    "cart": ("POST", "/api/cart", '{"id":"{{item}}","qty":1,"key":"{{uuid}}"}', "/"),
}


def baseline_db(work, products):
    path = work / "baseline.sqlite"
    for suffix in ("", "-wal", "-shm"):
        Path(str(path) + suffix).unlink(missing_ok=True)
    db = sqlite3.connect(path)
    db.executescript((HERE / "baselines/schema.sql").read_text())
    db.executemany("INSERT INTO products(id,name,price,position,data) VALUES(?,?,?,?,?)",
                   [(p["id"], p["name"], p["price"], i, json.dumps(p, ensure_ascii=False)) for i, p in enumerate(products)])
    db.commit()
    db.close()
    os.chmod(path, 0o666)
    os.chmod(work, 0o777)
    return path


def start_node(work, db):
    port = free_port()
    proc = pinned(["node", "--no-warnings", HERE / "baselines/node/server.mjs", db, port],
                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    wait_port(port)
    return Stack(f"Node.js {subprocess.check_output(['node', '--version'], text=True).strip()} (node:http, no framework)",
                 [proc], port, BASELINE_PATHS)


def start_python(work, db, python):
    port = free_port()
    proc = pinned([python, "-m", "uvicorn", "app:app", "--port", port, "--workers", "1", "--log-level", "warning",
                   "--no-access-log"], cwd=HERE / "baselines/python", env={**os.environ, "BASELINE_DB": str(db)},
                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    wait_port(port)
    version = subprocess.check_output([python, "-c", "import sys,fastapi;print(sys.version.split()[0],fastapi.__version__)"],
                                      text=True).split()
    return Stack(f"Python {version[0]} FastAPI {version[1]} (uvicorn, 1 worker)", [proc], port, BASELINE_PATHS)


def start_php(work, db, children=4):
    port, fpm_sock = free_port(), work / "php-fpm.sock"
    fpm_conf, nginx_conf = work / "php-fpm.conf", work / "nginx.conf"
    fpm_conf.write_text(f"""[global]
error_log = {work}/php-fpm.log
daemonize = no
[www]
listen = {fpm_sock}
listen.mode = 0666
pm = static
pm.max_children = {children}
clear_env = no
catch_workers_output = yes
php_admin_value[error_log] = {work}/php-errors.log
php_admin_flag[log_errors] = on
php_admin_value[opcache.enable] = 1
php_admin_value[opcache.validate_timestamps] = 0
""")
    nginx_conf.write_text(f"""worker_processes 1;
daemon off;
pid {work}/nginx.pid;
error_log {work}/nginx-error.log;
events {{ worker_connections 1024; }}
http {{
  access_log off;
  client_body_temp_path {work}/nginx-body;
  fastcgi_temp_path {work}/nginx-fastcgi;
  proxy_temp_path {work}/nginx-proxy;
  uwsgi_temp_path {work}/nginx-uwsgi;
  scgi_temp_path {work}/nginx-scgi;
  keepalive_requests 100000;
  server {{
    listen 127.0.0.1:{port};
    location / {{
      include /etc/nginx/fastcgi_params;
      fastcgi_param SCRIPT_FILENAME {HERE}/baselines/php/index.php;
      fastcgi_pass unix:{fpm_sock};
    }}
  }}
}}
""")
    fpm_bin = shutil.which("php-fpm8.3") or shutil.which("php-fpm")
    fpm = pinned([fpm_bin, "-F", "-R", "-y", fpm_conf], env={**os.environ, "BASELINE_DB": str(db)},
                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        if fpm_sock.exists():
            break
        time.sleep(0.1)
    nginx = pinned(["nginx", "-c", nginx_conf], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    wait_port(port)
    version = subprocess.check_output(["php", "-r", "echo PHP_VERSION;"], text=True)
    return Stack(f"PHP {version} (nginx + PHP-FPM, OPcache, {children} workers)", [fpm, nginx], port, BASELINE_PATHS)


def load(stack, scenario, connections, seconds, warmup, items, rate=0, extra=()):
    method, path, body, session = stack.paths[scenario]
    cmd = ["taskset", "-c", CLIENT_CPU, LOADGEN / "loadgen", "-url", stack.base + path, "-method", method,
           "-c", connections, "-d", f"{seconds}s", "-warmup", f"{warmup}s", "-label", f"{stack.name}/{scenario}",
           "-items", ",".join(items), *extra]
    if body:
        cmd += ["-body", body, "-H", "Content-Type: application/json"]
    if session:
        cmd += ["-session", session]
    if rate:
        cmd += ["-rate", rate]
    roots = stack.roots()
    peak = [0.0]
    stop = threading.Event()

    def sample():
        while not stop.wait(0.5):
            peak[0] = max(peak[0], memory_mib(tree(roots)))

    proc = subprocess.Popen(list(map(str, cmd)), stdout=subprocess.PIPE, text=True)
    time.sleep(warmup)
    sampler = threading.Thread(target=sample)
    sampler.start()
    cpu0, t0 = cpu_seconds(tree(roots)), time.time()
    out, _ = proc.communicate(timeout=seconds + warmup + 120)
    cpu1, t1 = cpu_seconds(tree(roots)), time.time()
    stop.set()
    sampler.join()
    result = json.loads(out)
    result["server_cpu_seconds"] = round(cpu1 - cpu0, 2)
    result["server_cpu_utilization"] = round((cpu1 - cpu0) / (t1 - t0), 3)
    result["server_cpu_ms_per_request"] = round(1000 * (cpu1 - cpu0) / max(result["ok"], 1), 3)
    result["server_peak_pss_mib"] = round(peak[0], 1)
    return result


def median_run(runs):
    """The run with the median throughput, plus the spread of all runs."""
    ordered = sorted(runs, key=lambda r: r["rps"])
    chosen = dict(ordered[len(ordered) // 2])
    chosen["rps_runs"] = [round(r["rps"], 1) for r in runs]
    return chosen


def catalog_products(stack):
    req = urllib.request.Request(stack.base + "/api/v1/actions/products.list", data=b"{}",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        # Full product records, so every stack stores and returns the same data.
        return json.load(r)["value"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixture", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--seconds", type=int, default=15)
    parser.add_argument("--warmup", type=int, default=5)
    parser.add_argument("--repeat", type=int, default=3)
    parser.add_argument("--python", default=sys.executable, help="interpreter with fastapi and uvicorn installed")
    parser.add_argument("--only", nargs="*", default=["riegelwerk", "node", "python", "php"])
    parser.add_argument("--parts", nargs="*", default=["compare", "ramp", "latency", "tls"])
    parser.add_argument("--keep", action="store_true", help="keep the work directory with server logs")
    args = parser.parse_args()
    subprocess.run(["go", "build", "-o", "loadgen", "."], cwd=LOADGEN, check=True)
    results = {"machine": {
        "cpu": next((l.split(":", 1)[1].strip() for l in open("/proc/cpuinfo") if l.startswith("model name")), ""),
        "logical_cpus": os.cpu_count(), "kernel": os.uname().release,
        "server_cpus": SERVER_CPU, "client_cpus": CLIENT_CPU,
        "openssl": subprocess.check_output(["openssl", "version"], text=True).strip(),
        "riegelwerk_commit": subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=REPO, text=True).strip()},
        "settings": vars(args) | {"fixture": str(args.fixture), "output": str(args.output)}}
    results["settings"].pop("fixture")
    work = Path(tempfile.mkdtemp(prefix="rgl-compare-"))
    try:
        probe = start_riegelwerk(work, args.fixture)
        products = catalog_products(probe)
        probe.stop()
        items = [p["id"] for p in products]
        results["dataset"] = {"products": len(products), "riegelwerk_buyers": 2000, "riegelwerk_orders": 2000}
        db = baseline_db(work, products)
        starters = {"riegelwerk": lambda: start_riegelwerk(work, args.fixture), "node": lambda: start_node(work, db),
                    "python": lambda: start_python(work, db, args.python), "php": lambda: start_php(work, db)}

        def fresh(name):
            if name != "riegelwerk":
                baseline_db(work, products)
            return starters[name]()

        if "compare" in args.parts:
            results["compare"] = []
            for name in args.only:
                for scenario in ("home", "catalog", "cart"):
                    runs = []
                    for _ in range(args.repeat):
                        stack = fresh(name)
                        try:
                            runs.append(load(stack, scenario, 32, args.seconds, args.warmup, items))
                        finally:
                            stack.stop()
                    row = median_run(runs) | {"stack": name, "stack_name": stack.name, "scenario": scenario}
                    results["compare"].append(row)
                    print(f"{stack.name:60} {scenario:8} {row['rps']:9.1f} rps  p99 {row['p99_ms']:7.2f} ms  "
                          f"cpu {row['server_cpu_ms_per_request']:.3f} ms/req  pss {row['server_peak_pss_mib']} MiB  "
                          f"err {row['errors']}", flush=True)
                    json.dump(results, open(args.output, "w"), indent=2)

        if "ramp" in args.parts:
            results["ramp"] = []
            for name in args.only:
                stack = fresh(name)
                try:
                    for c in (1, 8, 32, 64, 120):
                        row = load(stack, "home", c, max(args.seconds // 2, 8), 3, items) | {"stack": name}
                        results["ramp"].append(row)
                        print(f"ramp {name:10} c={c:3} {row['rps']:9.1f} rps  p50 {row['p50_ms']:.2f}  "
                              f"p99 {row['p99_ms']:.2f} ms  err {row['errors']}", flush=True)
                finally:
                    stack.stop()
                json.dump(results, open(args.output, "w"), indent=2)

        if "latency" in args.parts:
            # Fixed arrival rates as a share of each stack's own closed-loop maximum.
            results["latency"] = []
            peak = {r["stack"]: r["rps"] for r in results.get("compare", []) if r["scenario"] == "home"}
            for name in args.only:
                if name not in peak:
                    continue
                stack = fresh(name)
                try:
                    for share in (0.25, 0.5, 0.75, 0.9):
                        rate = round(peak[name] * share)
                        row = load(stack, "home", 64, max(args.seconds // 2, 8), 3, items, rate=rate)
                        row |= {"stack": name, "share_of_peak": share}
                        results["latency"].append(row)
                        print(f"open {name:10} {share:4.0%} of peak = {rate:6} rps  p50 {row['p50_ms']:.2f}  "
                              f"p99 {row['p99_ms']:.2f}  p99.9 {row['p999_ms']:.2f} ms", flush=True)
                finally:
                    stack.stop()
                json.dump(results, open(args.output, "w"), indent=2)

        if "tls" in args.parts and "riegelwerk" in args.only:
            results["tls"] = []
            for policy, group, close in (("required", "X25519MLKEM768", False), ("required", "X25519MLKEM768", True),
                                         ("preferred", "X25519", True)):
                runs = []
                for _ in range(args.repeat):
                    stack = start_riegelwerk(work, args.fixture, policy)
                    stack.paths = {"asset": ("GET", "/robots.txt", "", None), **stack.paths}
                    try:
                        extra = ["-tls-group", group] + (["-close"] if close else [])
                        scenario = "asset" if close else "home"
                        runs.append(load(stack, scenario, 32, args.seconds, args.warmup, items, extra=extra))
                    finally:
                        stack.stop()
                row = median_run(runs) | {"policy": policy, "group": group, "new_connection_per_request": close}
                results["tls"].append(row)
                print(f"tls {group:15} close={close!s:5} {row['rps']:9.1f} rps  p99 {row['p99_ms']:.2f} ms  "
                      f"cpu {row['server_cpu_ms_per_request']:.3f} ms/req", flush=True)
            json.dump(results, open(args.output, "w"), indent=2)
    finally:
        if args.keep:
            print("work directory:", work)
        else:
            shutil.rmtree(work, ignore_errors=True)
    json.dump(results, open(args.output, "w"), indent=2)


if __name__ == "__main__":
    main()
