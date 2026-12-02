#!/usr/bin/env python3
"""Harness Dashboard: look at what the harness has learned, and test with and without it, side by side.

    python3 dashboard.py            start it and open your browser (Ctrl-C to stop)
    python3 dashboard.py --help

It is a separate program. It never writes to ``~/.harness`` or to the harness itself, never installs a
hook, and never changes the command line harness; it reads the harness's data and reuses its code. Its
own saved test runs go in ``~/.harness-dashboard``. It listens on 127.0.0.1 only, so nothing else on the
network can reach it. Python 3.9 standard library only: nothing to install.
"""
import sys

sys.dont_write_bytecode = True

import argparse
import hmac
import http.server
import json
import os
import re
import secrets
import socketserver
import threading
import urllib.parse
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import bridge  # noqa: E402
import runner  # noqa: E402

VERSION = "0.1.0"
STATIC = {"/": ("index.html", "text/html; charset=utf-8"), "/app.js": ("app.js", "application/javascript; charset=utf-8"),
          "/style.css": ("style.css", "text/css; charset=utf-8")}
MAX_BODY = 100_000
LESSON_ID = re.compile(r"^L-\d{8}-\d{3}$")
PROJECT_ID = re.compile(r"^p_[0-9a-f]{6}$")
TAG = re.compile(r"^[a-z0-9][a-z0-9.+#-]{0,23}$")
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; "
       "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


class App:
    """Everything the request handler needs; one per running dashboard."""

    def __init__(self, harness, runs_dir, claude=None, timeout=180):
        self.harness = harness
        self.store = runner.RunStore(runs_dir)
        self.runner = runner.Runner(self.store, claude=claude, timeout=timeout)
        self.token = secrets.token_urlsafe(24)
        self.port = None

    def info(self):
        ov = self.harness.overview()
        ov["dashboard"] = {"version": VERSION, "claude": self.runner.available(), "runs_dir": str(self.store.dir),
                           "timeout_s": self.runner.timeout}
        return ov


def _tags(text):
    return [t for t in (text or "").lower().split(",") if t.strip() and TAG.match(t.strip())]


def make_handler(app):
    class Handler(http.server.BaseHTTPRequestHandler):
        server_version = "HarnessDashboard/" + VERSION
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):            # quiet by default
            if os.environ.get("DASHBOARD_VERBOSE"):
                sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

        # ------------------------------------------------------------ plumbing
        def _send(self, code, body, ctype, extra=None):
            data = body if isinstance(body, bytes) else body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", CSP)
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(data)

        def _json(self, code, obj):
            self._send(code, json.dumps(obj), "application/json; charset=utf-8")

        def _error(self, code, message):
            self._json(code, {"error": message})

        def _host_ok(self):
            host = (self.headers.get("Host") or "").lower()
            return host in ("127.0.0.1:%s" % app.port, "localhost:%s" % app.port)

        def _write_ok(self):
            """State-changing requests need the per-launch token and, if present, our own origin."""
            if not hmac.compare_digest(self.headers.get("X-Dashboard-Token", ""), app.token):
                return False
            origin = self.headers.get("Origin")
            return origin is None or origin.lower() in ("http://127.0.0.1:%s" % app.port, "http://localhost:%s" % app.port)

        def _body(self):
            try:
                n = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise ValueError("bad Content-Length")
            if n > MAX_BODY:
                raise ValueError("request too large")
            raw = self.rfile.read(n) if n else b""
            try:
                data = json.loads(raw.decode("utf-8")) if raw else {}
            except ValueError:
                raise ValueError("the request body is not valid JSON")
            if not isinstance(data, dict):
                raise ValueError("the request body must be a JSON object")
            return data

        def _guard(self, writing):
            if not self._host_ok():
                self._error(403, "unexpected Host header")
                return False
            if writing and not self._write_ok():
                self._error(403, "missing or wrong dashboard token; reload the page")
                return False
            return True

        def _run(self, fn):
            try:
                result = fn()
                if result is None:
                    return self._error(404, "not found")
                self._json(200, result)
            except ValueError as exc:
                self._error(400, str(exc))
            except RuntimeError as exc:
                self._error(409, str(exc))
            except Exception as exc:                  # never leak a traceback to the page
                if os.environ.get("DASHBOARD_VERBOSE"):
                    raise
                self._error(500, "something went wrong (%s)" % type(exc).__name__)

        # ---------------------------------------------------------------- GET
        def do_GET(self):
            if not self._guard(False):
                return
            url = urllib.parse.urlparse(self.path)
            path, q = url.path, urllib.parse.parse_qs(url.query)
            if path in STATIC:
                name, ctype = STATIC[path]
                try:
                    body = (HERE / "static" / name).read_bytes()
                except OSError:
                    return self._error(404, "missing file")
                if name == "index.html":
                    body = body.replace(b"__TOKEN__", app.token.encode())
                return self._send(200, body, ctype)
            h = app.harness
            routes = {
                "/api/overview": app.info,
                "/api/lessons": lambda: {"lessons": h.lessons()},
                "/api/projects": lambda: {"projects": h.projects()},
                "/api/skills": h.skills,
                "/api/activity": lambda: h.activity(),
                "/api/runs": lambda: {"runs": app.store.list()},
            }
            if path in routes:
                return self._run(routes[path])
            if path == "/api/preview":
                stack = _tags((q.get("stack") or [""])[0])
                pid = (q.get("project") or [""])[0]
                if pid and not PROJECT_ID.match(pid):
                    return self._error(400, "bad project id")
                exclude = [x for x in (q.get("exclude") or [""])[0].split(",") if LESSON_ID.match(x)]
                return self._run(lambda: h.preview(stack, pid or None, exclude))
            m = re.match(r"^/api/runs/(r_[0-9a-f]{8})$", path)
            if m:
                return self._run(lambda: app.runner.view(m.group(1)))
            self._error(404, "not found")

        # --------------------------------------------------------------- POST
        def do_POST(self):
            if not self._guard(True):
                return
            path = urllib.parse.urlparse(self.path).path
            try:
                body = self._body()
            except ValueError as exc:
                return self._error(400, str(exc))
            if path == "/api/check-prompt":
                return self._run(lambda: {"warnings": app.harness.check_prompt(str(body.get("prompt", ""))[:runner.MAX_PROMPT])})
            if path == "/api/runs":
                return self._run(lambda: self._start(body))
            m = re.match(r"^/api/runs/(r_[0-9a-f]{8})/(cancel|rate)$", path)
            if m:
                rid, action = m.groups()
                if action == "cancel":
                    return self._run(lambda: {"cancelled": True} if app.runner.cancel(rid) else None)
                return self._run(lambda: {"ok": True} if app.runner.rate(rid, body.get("rating"), str(body.get("note", ""))) else None)
            self._error(404, "not found")

        def _start(self, body):
            state = app.harness.state()
            if state["name"] == "halted":
                raise RuntimeError("the harness is halted [%s]%s, so it is not injecting anything. Resume it with "
                                   "`harness resume` in a terminal to test with its lessons."
                                   % (state["scope"], (": " + state["reason"]) if state["reason"] else ""))
            pid = str(body.get("project_id") or "")
            if pid and not PROJECT_ID.match(pid):
                raise ValueError("bad project id")
            exclude = [x for x in (body.get("exclude") or []) if isinstance(x, str) and LESSON_ID.match(x)]
            stack = _tags(",".join(body.get("stack") or []) if isinstance(body.get("stack"), list) else str(body.get("stack") or ""))
            prev = app.harness.preview(stack, pid or None, exclude)   # the server decides what is injected
            budget = body.get("budget", runner.DEFAULT_BUDGET)
            rid = app.runner.start(str(body.get("prompt", "")), prev["digest"],
                                   lesson_ids=[r["id"] for r in prev["lessons"] if r["included"]],
                                   stack=prev["stack"], project_id=pid or None, model=(str(body.get("model") or "").strip() or None),
                                   budget=float(budget) if isinstance(budget, (int, float)) else -1,
                                   save=bool(body.get("save", True)))
            return {"id": rid}

        # ------------------------------------------------------------- DELETE
        def do_DELETE(self):
            if not self._guard(True):
                return
            m = re.match(r"^/api/runs/(r_[0-9a-f]{8})$", urllib.parse.urlparse(self.path).path)
            if not m:
                return self._error(404, "not found")
            self._run(lambda: {"deleted": True} if app.store.delete(m.group(1)) else None)

    return Handler


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def make_server(app, port=8765, tries=20):
    """A server on 127.0.0.1 only. Tries the next ports if the first is busy; port 0 picks any free one."""
    last = None
    for p in ([0] if port == 0 else range(port, port + tries)):
        try:
            srv = Server(("127.0.0.1", p), make_handler(app))
            app.port = srv.server_address[1]
            return srv
        except OSError as exc:
            last = exc
    raise OSError("no free port from %d: %s" % (port, last))


def main(argv=None):
    ap = argparse.ArgumentParser(prog="dashboard.py", description=__doc__.split("\n\n")[0])
    ap.add_argument("--port", type=int, default=8765, help="port to listen on (default 8765; the next one is used if busy)")
    ap.add_argument("--no-browser", action="store_true", help="do not open a browser window")
    ap.add_argument("--harness-home", default=os.environ.get("HARNESS_HOME"),
                    help="read harness data from this folder instead of ~/.harness (read-only; for demos)")
    ap.add_argument("--scripts", default=None, help="folder with the harness scripts (default: the installed plugin)")
    ap.add_argument("--data-dir", default=os.path.join("~", ".harness-dashboard", "runs"),
                    help="where saved test runs go (default ~/.harness-dashboard/runs)")
    ap.add_argument("--claude", default=None, help="path to the claude command (default: found on PATH)")
    ap.add_argument("--timeout", type=int, default=180, help="seconds to wait for each test run (default 180)")
    args = ap.parse_args(argv)

    harness = bridge.Harness(scripts_dir=args.scripts, home=args.harness_home)
    app = App(harness, args.data_dir, claude=args.claude, timeout=args.timeout)
    srv = make_server(app, args.port)
    url = "http://127.0.0.1:%d/" % app.port
    print("Harness Dashboard %s is running at %s" % (VERSION, url))
    if harness.error:
        print("  WARNING: %s" % harness.error)
    else:
        print("  harness %s, reading %s (read-only)%s" % (harness.version, harness.data_dir,
                                                         ("; " + harness.note) if harness.note else ""))
    print("  test runs are saved in %s" % app.store.dir)
    print("  %s" % ("claude found: " + app.runner.available() if app.runner.available()
                    else "the `claude` command was not found, so side-by-side tests are disabled"))
    print("Press Ctrl-C to stop.")
    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever(poll_interval=0.3)
    except KeyboardInterrupt:
        print("\nStopping.")
    finally:
        if app.runner.active and app.runner.active.get("status") == "running":
            app.runner.cancel(app.runner.active["id"])
        srv.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
