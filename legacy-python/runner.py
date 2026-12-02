"""Side-by-side runs: the same prompt with and without the harness's lessons.

What the harness changes about a Claude Code session is the lessons text it injects at session start.
So the two runs are identical except for that text:

  without harness   the prompt alone
  with harness      the same prompt, plus the lessons text the harness would inject (the digest the
                    dashboard computed with the harness's own selection code), added to the system prompt

Both runs set ``HARNESS_KILL=1``, so the real hooks stay switched off: nothing is injected by the
harness itself, nothing is logged to ``~/.harness``, and the only difference is the text we pass. Both run
text-only (``--tools ""``), in a throwaway empty folder, without saving a session, under a spending cap,
so a run cannot read or change any of your files. Your normal Claude settings (model, plugins, global
instructions) apply to both equally.

This is a simulation of the harness's effect, not a run of its hooks. The lessons arrive in the system
prompt, not as hook context, which is close but not identical. One run each is an anecdote, not evidence:
model output varies from run to run, so repeat a prompt before concluding anything.
"""
import sys

sys.dont_write_bytecode = True

import json
import os
import re
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

RUN_ID = re.compile(r"^r_[0-9a-f]{8}$")
MODEL_OK = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:\[\]-]{0,63}$")
DEFAULT_BUDGET = 0.50
MAX_PROMPT = 20000
RATINGS = ("with", "without", "same")


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_claude(explicit=None):
    return explicit or os.environ.get("DASHBOARD_CLAUDE") or shutil.which("claude")


def child_env():
    """The environment for a test run: yours, with the harness switched off for the run."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("HARNESS_")}
    env["HARNESS_KILL"] = "1"
    return env


def build_cmd(claude, digest=None, model=None, budget=DEFAULT_BUDGET):
    cmd = [claude, "-p", "--output-format", "json", "--tools", "", "--no-session-persistence",
           "--max-budget-usd", "%.2f" % budget]
    if model:
        cmd += ["--model", model]
    if digest:
        cmd += ["--append-system-prompt", digest]
    return cmd


def parse_output(stdout):
    """Pull the answer and the numbers out of ``claude -p --output-format json``. Tolerant of shape."""
    out = {"text": "", "cost_usd": None, "turns": None, "api_ms": None, "tokens": None, "is_error": False,
           "detail": ""}
    raw = (stdout or "").strip()
    try:
        data = json.loads(raw)
    except ValueError:
        out["text"] = raw
        return out
    if isinstance(data, list):                      # a stream: take the last result object
        data = next((d for d in reversed(data) if isinstance(d, dict) and d.get("type") == "result"), {})
    if not isinstance(data, dict):
        out["text"] = raw
        return out
    result = data.get("result")
    out["text"] = result if isinstance(result, str) else ""
    out["cost_usd"] = data.get("total_cost_usd", data.get("cost_usd"))
    out["turns"] = data.get("num_turns")
    out["api_ms"] = data.get("duration_api_ms", data.get("duration_ms"))
    usage = data.get("usage")
    if isinstance(usage, dict):
        out["tokens"] = {"input": usage.get("input_tokens"), "output": usage.get("output_tokens")}
    out["is_error"] = bool(data.get("is_error")) or str(data.get("subtype", "")).startswith("error")
    if out["is_error"]:
        out["detail"] = out["text"] or str(data.get("subtype", ""))
    return out


class RunStore:
    """Saved runs, one JSON file each, in the dashboard's own folder (never in ~/.harness)."""

    def __init__(self, directory):
        self.dir = Path(directory).expanduser()
        self.mem = {}                               # runs not saved to disk, and runs in progress
        self.lock = threading.Lock()

    def _path(self, rid):
        return self.dir / (rid + ".json")

    def save(self, run):
        with self.lock:
            self.mem[run["id"]] = run
            if run.get("saved"):
                self.dir.mkdir(mode=0o700, parents=True, exist_ok=True)
                tmp = self._path(run["id"]).with_suffix(".tmp")
                fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as fh:
                    json.dump(_public(run), fh, indent=2)
                os.replace(str(tmp), str(self._path(run["id"])))

    def get(self, rid):
        if not RUN_ID.match(rid or ""):
            return None
        with self.lock:
            if rid in self.mem:
                return self.mem[rid]
        try:
            with open(str(self._path(rid)), "r", encoding="utf-8") as fh:
                run = json.load(fh)
        except (OSError, ValueError):
            return None
        return run if isinstance(run, dict) else None

    def delete(self, rid):
        if not RUN_ID.match(rid or ""):
            return False
        with self.lock:
            existed = self.mem.pop(rid, None) is not None
        try:
            os.unlink(str(self._path(rid)))
            return True
        except OSError:
            return existed

    def list(self):
        runs = {}
        try:
            for f in self.dir.glob("r_*.json"):
                try:
                    with open(str(f), "r", encoding="utf-8") as fh:
                        r = json.load(fh)
                    if isinstance(r, dict) and RUN_ID.match(str(r.get("id", ""))):
                        runs[r["id"]] = r
                except (OSError, ValueError):
                    continue
        except OSError:
            pass
        with self.lock:
            runs.update(self.mem)
        rows = [summary(r) for r in runs.values()]
        return sorted(rows, key=lambda r: r["created"], reverse=True)


def _public(run):
    return {k: v for k, v in run.items() if not k.startswith("_")}


def summary(run):
    return {"id": run["id"], "created": run.get("created"), "status": run.get("status"),
            "prompt": (run.get("prompt") or "")[:140], "rating": run.get("rating"),
            "lessons": len(run.get("lesson_ids") or []), "saved": bool(run.get("saved")),
            "cost_usd": _sum_cost(run)}


def _sum_cost(run):
    vals = [(run.get(s) or {}).get("cost_usd") for s in ("with", "without")]
    vals = [v for v in vals if isinstance(v, (int, float))]
    return round(sum(vals), 4) if vals else None


def _side():
    return {"status": "pending", "text": "", "error": "", "duration_s": None, "cost_usd": None, "turns": None,
            "tokens": None, "returncode": None}


class Runner:
    """Starts the two runs together, tracks them, and lets one batch be cancelled."""

    def __init__(self, store, claude=None, timeout=180):
        self.store, self.claude, self.timeout = store, claude, timeout
        self.active = None
        self.lock = threading.Lock()

    def available(self):
        path = find_claude(self.claude)
        return path if path and os.access(path, os.X_OK) else None

    def start(self, prompt, digest, lesson_ids=(), stack=(), project_id=None, model=None,
              budget=DEFAULT_BUDGET, save=True):
        prompt = (prompt or "").strip()
        if not prompt:
            raise ValueError("write a prompt first")
        if len(prompt) > MAX_PROMPT:
            raise ValueError("the prompt is too long (at most %d characters)" % MAX_PROMPT)
        if model and not MODEL_OK.match(model):
            raise ValueError("that does not look like a model name")
        if not isinstance(budget, (int, float)) or not 0.01 <= budget <= 5:
            raise ValueError("the spending cap must be between $0.01 and $5 per run")
        if not digest:
            raise ValueError("there are no lessons to add, so there is nothing to compare. Pick a project "
                             "or stack that has approved lessons.")
        claude = self.available()
        if not claude:
            raise RuntimeError("the `claude` command was not found. Install Claude Code, or set DASHBOARD_CLAUDE.")
        with self.lock:
            if self.active and self.active.get("status") == "running":
                raise RuntimeError("a comparison is already running; wait for it or cancel it")
            run = {"id": "r_" + uuid.uuid4().hex[:8], "created": now_iso(), "status": "running", "saved": bool(save),
                   "prompt": prompt, "model": model or "", "budget_usd": float(budget), "digest": digest,
                   "lesson_ids": list(lesson_ids), "stack": list(stack), "project_id": project_id,
                   "with": _side(), "without": _side(), "rating": None, "note": "",
                   "_procs": {}, "_cancel": False}
            self.active = run
        self.store.save(run)
        threads = [threading.Thread(target=self._side_run, args=(run, side, claude), daemon=True)
                   for side in ("with", "without")]
        for t in threads:
            t.start()
        threading.Thread(target=self._finish, args=(run, threads), daemon=True).start()
        return run["id"]

    def _side_run(self, run, side, claude):
        rec = run[side]
        rec["status"] = "running"
        tmp = tempfile.mkdtemp(prefix="harness-dash-")
        cmd = build_cmd(claude, run["digest"] if side == "with" else None, run["model"] or None, run["budget_usd"])
        began = time.time()
        try:
            proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                    cwd=tmp, env=child_env(), text=True, start_new_session=True)
            run["_procs"][side] = proc
            try:
                out, err = proc.communicate(run["prompt"], timeout=self.timeout)
                rec["returncode"] = proc.returncode
            except subprocess.TimeoutExpired:
                self._kill(proc)
                out, err = proc.communicate()
                rec["status"], rec["error"] = "timeout", "no answer within %d seconds" % self.timeout
            if run["_cancel"]:
                rec["status"], rec["error"] = "cancelled", "cancelled"
            elif rec["status"] != "timeout":
                parsed = parse_output(out)
                rec.update(text=parsed["text"], cost_usd=parsed["cost_usd"], turns=parsed["turns"], tokens=parsed["tokens"])
                if proc.returncode != 0 or parsed["is_error"]:
                    rec["status"] = "error"
                    rec["error"] = (parsed["detail"] or (err or "").strip() or "claude exited with code %s" % proc.returncode)[:2000]
                else:
                    rec["status"] = "done"
        except OSError as exc:
            rec["status"], rec["error"] = "error", "could not start claude: %s" % exc
        finally:
            rec["duration_s"] = round(time.time() - began, 1)
            shutil.rmtree(tmp, ignore_errors=True)

    @staticmethod
    def _kill(proc):
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except (OSError, ProcessLookupError):
            pass

    def _finish(self, run, threads):
        for t in threads:
            t.join()
        run["status"] = "cancelled" if run["_cancel"] else "done"
        self.store.save(run)

    def cancel(self, rid):
        run = self.store.get(rid)
        if not run or run.get("status") != "running":
            return False
        run["_cancel"] = True
        for proc in list(run.get("_procs", {}).values()):
            self._kill(proc)
        return True

    def rate(self, rid, rating, note=""):
        run = self.store.get(rid)
        if not run:
            return False
        if rating is not None and rating not in RATINGS:
            raise ValueError("rating must be one of: %s" % ", ".join(RATINGS))
        run["rating"] = rating
        run["note"] = (note or "")[:1000]
        self.store.save(run)
        return True

    def view(self, rid):
        run = self.store.get(rid)
        return _public(run) if run else None
