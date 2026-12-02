"""Helpers for the bridge tests: a demo harness store, and the harness code to read it with."""
import sys

sys.dont_write_bytecode = True

import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent                                   # the bridge/ folder
sys.path.insert(0, str(ROOT))


def _find_harness_scripts():
    """$HARNESS_SCRIPTS, else the usual places. Tests need a harness checkout of version 0.8.0 or newer."""
    candidates = [os.environ.get("HARNESS_SCRIPTS"), str(ROOT.parent.parent / "harness" / "scripts"),
                  str(Path.home() / "Documents" / "harness" / "scripts")]
    for c in candidates:
        if c and (Path(c) / "learnings.py").is_file():
            return Path(c)
    raise SystemExit("These tests need the harness code: set HARNESS_SCRIPTS=/path/to/harness/scripts")


HARNESS_SCRIPTS = _find_harness_scripts()
os.environ.setdefault("HARNESS_SCRIPTS", str(HARNESS_SCRIPTS))     # so the lookup tests see the same code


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
