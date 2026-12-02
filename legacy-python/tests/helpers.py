"""Shared test helpers: a demo harness store, a stub `claude`, and a running dashboard on a free port."""
import sys

sys.dont_write_bytecode = True

import hashlib
import http.client
import json
import os
import stat
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))

import bridge  # noqa: E402
import dashboard  # noqa: E402

HARNESS_SCRIPTS = ROOT.parent / "harness" / "scripts"          # the sibling harness repo (0.8.0 or newer)


def iso(days_ago=0):
    return (datetime.now(timezone.utc) - timedelta(days=days_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")


def opaque(raw):
    return "s_" + hashlib.sha256(raw.encode()).hexdigest()[:12]


def write_demo(home):
    """A small, realistic harness store: ``home`` is what would be ~/.harness."""
    home = Path(home)
    for sub in ("learnings", "inbox"):
        (home / sub).mkdir(parents=True, exist_ok=True)

    def lesson(n, text, stack, days, kind="technique", source="explicit", status="approved", **extra):
        rec = {"schema_version": 1, "id": "L-20261029-%03d" % n, "status": status, "scope": "personal", "kind": kind,
               "statement": text, "stack": stack, "source": source, "origin_projects": ["p_abc123"],
               "sensitivity_of_origin": "internal", "created": iso(days + 1), "transfer": {"helped_in": 0, "misses_in": 0}}
        if status == "approved":
            rec["approved"] = iso(days)
        rec.update(extra)
        (home / ("learnings" if status == "approved" else "inbox") / (rec["id"] + ".json")).write_text(json.dumps(rec))

    lesson(1, "When you give shell commands for a pnpm workspace, always put `time` in front of them.", ["node", "pnpm"], 10, "convention")
    lesson(2, "Use pnpm --filter to run one workspace's tests, otherwise it runs every workspace.", ["node", "pnpm"], 90, "error-fix")
    lesson(3, "npm ci is faster and stricter than npm install in CI pipelines.", ["node"], 3)
    lesson(4, "Pin the Python version in CI to match local development.", ["python"], 20, source="suggested")
    lesson(5, "Use pnpm, not npm, for installs in this stack.", ["node", "pnpm"], 5)
    lesson(6, "Always use npm for installs; it is what the registry mirrors support.", ["node", "npm"], 2,
           conflicts_with=["L-20261029-005"], source="suggested")
    lesson(7, "Prefer small, reviewable pull requests over one large change.", [], 40, "preference")
    lesson(8, "Run the formatter before committing, or CI rejects the diff.", ["node"], 1, status="proposed", source="suggested")
    (home / "registry.json").write_text(json.dumps({"schema_version": 1, "salt": "ab" * 16, "projects": {
        "p_abc123": {"sensitivity": "internal", "stack": ["node", "pnpm"], "term_hashes": ["0123456789abcdef"],
                     "lessons_off": ["L-20261029-003"]},
        "p_def456": {"sensitivity": "client-confidential", "stack": ["python"], "term_hashes": []}}}))
    (home / "config.json").write_text(json.dumps({"schema_version": 1, "deny_list": ["Initech", "Night Owl"], "token_budget": 1500}))
    with open(str(home / "injections.log"), "w") as fh:
        for days, sess, ids, skipped in ((9, "a", ["L-20261029-001", "L-20261029-002"], None),
                                          (6, "b", ["L-20261029-001", "L-20261029-005"], {"conflict": 1}),
                                          (2, "c", ["L-20261029-001", "L-20261029-005", "L-20261029-007"], {"off-here": 1})):
            e = {"ts": iso(days), "project": "p_abc123", "session": opaque(sess), "ids": ids}
            if skipped:
                e["skipped"] = skipped
            fh.write(json.dumps(e) + "\n")
    with open(str(home / "audit.log"), "w") as fh:
        for days, ev, extra in ((10, "init", {"project": "p_abc123"}), (10, "learning_approved", {"id": "L-20261029-001"})):
            fh.write(json.dumps(dict({"ts": iso(days), "event": ev}, **extra)) + "\n")


STUB = '''#!%(python)s
import json, os, sys, time
args = sys.argv[1:]
prompt = sys.stdin.read()
log = os.environ.get("STUB_LOG")
if log:
    with open(log, "a") as fh:
        fh.write(json.dumps({"args": args, "prompt": prompt, "cwd": os.getcwd(),
                             "harness_kill": os.environ.get("HARNESS_KILL"),
                             "harness_other": sorted(k for k in os.environ if k.startswith("HARNESS_") and k != "HARNESS_KILL")}) + "\\n")
mode = os.environ.get("STUB_MODE", "")
if mode == "slow":
    time.sleep(30)
if mode == "error":
    sys.stderr.write("boom: something failed")
    sys.exit(1)
if mode == "garbage":
    print("this is not json at all")
    sys.exit(0)
if mode == "apierror":
    print(json.dumps({"type": "result", "subtype": "error_during_execution", "is_error": True, "result": "credit balance too low"}))
    sys.exit(0)
with_lessons = "--append-system-prompt" in args
text = ("WITH: time pnpm --filter app test " if with_lessons else "WITHOUT: pnpm --filter app test ") + "ok"
print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": text,
                  "total_cost_usd": 0.0123 if with_lessons else 0.0101, "num_turns": 1, "duration_api_ms": 900,
                  "usage": {"input_tokens": 120 if with_lessons else 40, "output_tokens": 30}}))
'''


def make_stub(directory):
    p = Path(directory) / "claude"
    p.write_text(STUB % {"python": sys.executable})
    p.chmod(p.stat().st_mode | stat.S_IXUSR)
    return p


def snapshot(*roots):
    """{path: (size, mtime_ns)} of every file under the roots: used to prove something wrote nothing."""
    out = {}
    for root in roots:
        for dirpath, _dirs, files in os.walk(str(root)):
            for f in files:
                p = os.path.join(dirpath, f)
                try:
                    st = os.lstat(p)
                    out[p] = (st.st_size, st.st_mtime_ns)
                except OSError:
                    pass
    return out


class DashTest(unittest.TestCase):
    """A dashboard serving a demo store, using a stub claude, on a free port."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="dash-test-")).resolve()
        cls.home = cls.tmp / "harness-home"
        write_demo(cls.home)
        cls.runs = cls.tmp / "runs"
        cls.bin = cls.tmp / "bin"
        cls.bin.mkdir()
        cls.stub = make_stub(cls.bin)
        cls.log = cls.tmp / "stub.log"
        os.environ["STUB_LOG"] = str(cls.log)

    @classmethod
    def tearDownClass(cls):
        os.environ.pop("STUB_LOG", None)
        import shutil
        shutil.rmtree(str(cls.tmp), ignore_errors=True)

    def setUp(self):
        for var in ("STUB_MODE",):
            os.environ.pop(var, None)
        if self.log.exists():
            self.log.unlink()
        self.harness = bridge.Harness(scripts_dir=HARNESS_SCRIPTS, home=self.home)
        self.assertIsNone(self.harness.error, self.harness.error)
        self.app = dashboard.App(self.harness, self.runs, claude=str(self.stub), timeout=20)
        self.server = dashboard.make_server(self.app, port=0)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()

    def tearDown(self):
        os.environ.pop("STUB_MODE", None)
        active = self.app.runner.active
        if active and active.get("status") == "running":
            self.app.runner.cancel(active["id"])
        self.server.shutdown()
        self.server.server_close()
        import shutil
        shutil.rmtree(str(self.runs), ignore_errors=True)

    # ------------------------------------------------------------------ http
    def req(self, method, path, body=None, token=True, host=None, origin=None, headers=None, raw=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.app.port, timeout=15)
        hdrs = {"Host": host or "127.0.0.1:%d" % self.app.port}
        if token is True:
            hdrs["X-Dashboard-Token"] = self.app.token
        elif token:
            hdrs["X-Dashboard-Token"] = token
        if origin:
            hdrs["Origin"] = origin
        hdrs.update(headers or {})
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        if data is not None:
            hdrs["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=hdrs)
        resp = conn.getresponse()
        payload = resp.read()
        conn.close()
        try:
            parsed = json.loads(payload.decode()) if payload and "json" in (resp.getheader("Content-Type") or "") else None
        except ValueError:
            parsed = None
        return resp.status, parsed, payload, resp

    def get(self, path, **kw):
        s, j, _p, _r = self.req("GET", path, **kw)
        return s, j

    def post(self, path, body=None, **kw):
        s, j, _p, _r = self.req("POST", path, body if body is not None else {}, **kw)
        return s, j

    def wait_run(self, rid, timeout=20):
        import time
        end = time.time() + timeout
        while time.time() < end:
            _s, run = self.get("/api/runs/" + rid)
            if run and run["status"] != "running":
                return run
            time.sleep(0.1)
        self.fail("run did not finish")

    def stub_calls(self):
        if not self.log.exists():
            return []
        return [json.loads(l) for l in self.log.read_text().splitlines() if l.strip()]
