"""Read-only access to a Harness installation, for the dashboard.

The dashboard lives outside the harness. This module is the only place it touches harness data. It reads,
and the only things it can change are the five the user asks for with a click: queue a lesson for review,
reword one waiting lesson, approve one, reject one, add or remove their own tags for a project. Each goes through the harness's own function with its
own checks; nothing here writes a file itself. It reuses the harness's own code (the same functions
the hooks and the command line use) so what the dashboard shows is what the harness actually does,
rather than a second copy of the rules that could drift.

Where the harness code comes from, in order: an explicit path, ``$HARNESS_SCRIPTS`` (the dashboard sets
this from its ``.env.local``), the installed plugin (``~/.claude/skills/harness``), then a ``harness``
folder next to the dashboard folder. Anything older than
MIN_VERSION lacks the functions needed and is skipped. Where the data comes from: ``~/.harness``, or
``--harness-home`` / ``$HARNESS_HOME`` (used for demos and tests).
"""
import sys

sys.dont_write_bytecode = True

import json
import os
import re
import tempfile
from pathlib import Path

MIN_VERSION = (0, 8, 0)
HERE = Path(__file__).resolve().parent                 # the bridge/ folder
SKILL_KEYS = ("name", "description", "when_to_use", "argument-hint")


def _version_tuple(text):
    try:
        return tuple(int(x) for x in str(text).split("."))
    except ValueError:
        return ()


def _plugin_version(scripts_dir):
    try:
        with open(str(Path(scripts_dir).parent / ".claude-plugin" / "plugin.json"), "r", encoding="utf-8") as fh:
            return json.load(fh).get("version", "")
    except (OSError, ValueError):
        return ""


def candidate_script_dirs(explicit=None):
    claude_dir = Path(os.environ.get("CLAUDE_CONFIG_DIR") or (Path.home() / ".claude"))
    out = []
    for label, p in (("given", explicit), ("$HARNESS_SCRIPTS", os.environ.get("HARNESS_SCRIPTS")),
                     ("installed plugin", claude_dir / "skills" / "harness" / "scripts"),
                     ("sibling folder", HERE.parent.parent / "harness" / "scripts")):
        if p:
            out.append((label, Path(p).expanduser()))
    return out


def locate_scripts(explicit=None):
    """``(path, version, note)`` for the newest usable harness code, or ``(None, "", reason)``."""
    seen, problems = [], []
    for label, p in candidate_script_dirs(explicit):
        if not (p / "learnings.py").is_file():
            problems.append("%s: no harness scripts at %s" % (label, p))
            continue
        version = _plugin_version(p)
        if _version_tuple(version) >= MIN_VERSION:
            note = "" if not problems and not seen else "using the %s (%s); " % (label, version) + "; ".join(seen)
            return p, version, note
        seen.append("%s is %s (needs %s or newer)" % (label, version or "unknown", ".".join(map(str, MIN_VERSION))))
    return None, "", "; ".join(seen + problems) or "no harness found"


def _frontmatter(text):
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    out = {}
    if not m:
        return out
    for line in m.group(1).splitlines():
        km = re.match(r"^([A-Za-z_-]+):\s*(.*)$", line)
        if km and km.group(1) in SKILL_KEYS:
            out[km.group(1)] = km.group(2).strip().strip('"').replace('\\"', '"')
    return out


class Harness:
    """Everything the dashboard shows about the harness, plus the five actions above."""

    def __init__(self, scripts_dir=None, home=None):
        self.path, self.version, self.note = locate_scripts(scripts_dir)
        self.home = Path(home).expanduser() if home else None
        self.error = None
        self.m = None
        if self.path is None:
            self.error = "Could not find a usable Harness (%s). Install it with ./install.sh in the harness folder." % self.note
            return
        sys.path.insert(0, str(self.path))
        try:
            import conflicts, learnings, leakcheck, scopes, usage, vocab  # noqa: F401
            self.m = type("M", (), dict(conflicts=conflicts, learnings=learnings, leakcheck=leakcheck,
                                       scopes=scopes, usage=usage, vocab=vocab))
        except Exception as exc:               # pragma: no cover - a broken install
            self.error = "The Harness code could not be loaded: %s" % exc
            return
        if self.home is not None:
            home_path = self.home
            self.m.scopes.home_dir = lambda: home_path        # read a different store (demos, tests)

    # ------------------------------------------------------------------ basics
    def _need(self):
        if self.error:
            raise RuntimeError(self.error)
        return self.m

    @property
    def data_dir(self):
        return self.m.scopes.home_dir() if self.m else (self.home or Path.home() / ".harness")

    def state(self):
        m = self._need()
        st = m.scopes.harness_state(None)
        return {"name": st.name, "scope": st.scope, "reason": st.reason}

    def deny_count(self):
        m = self._need()
        terms = m.leakcheck.personal_deny_list()
        return len(terms) if terms is not None else None

    # ---------------------------------------------------------------- overview
    def overview(self):
        if self.error:
            return {"ok": False, "error": self.error}
        m = self.m
        store = m.learnings.listing()
        reg = self._registry()
        inj = m.usage.read_injections()
        last = inj[-1] if inj else None
        return {
            "ok": True, "harness_version": self.version, "scripts": str(self.path), "note": self.note,
            "data_dir": str(self.data_dir), "state": self.state(),
            "approved": len(store["approved"]), "waiting": len(store["inbox"]),
            "rejected": len(list((self.data_dir / "rejected").glob("*.json"))) if (self.data_dir / "rejected").is_dir() else 0,
            "projects": len(reg.get("projects", {})), "deny_terms": self.deny_count(),
            "sessions_with_lessons": len({e.get("session") for e in inj if e.get("session")}),
            "last_loaded": {"ts": last.get("ts"), "ids": last.get("ids", [])} if last else None,
        }

    def _registry(self):
        try:
            return self.m.scopes.load_config(self.data_dir / "registry.json") or {"projects": {}}
        except Exception:
            return {"projects": {}}

    # ----------------------------------------------------------------- lessons
    def lessons(self):
        m = self._need()
        stats = m.usage.per_lesson()
        reg = self._registry().get("projects", {})
        off_in = {}
        for pid, entry in reg.items():
            for lid in (entry.get("lessons_off") or []) if isinstance(entry, dict) else []:
                off_in.setdefault(lid, []).append(pid)
        out = []
        store = m.learnings.listing()
        for status, recs in (("approved", store["approved"]), ("waiting", store["inbox"])):
            for rec in sorted(recs, key=lambda r: r["id"]):
                seen = stats.get(rec["id"])
                out.append({
                    "id": rec["id"], "status": status, "statement": rec.get("statement", ""),
                    "kind": rec.get("kind"), "stack": rec.get("stack") or [], "source": rec.get("source") or "explicit",
                    "sensitivity_of_origin": rec.get("sensitivity_of_origin"),
                    "origin_projects": rec.get("origin_projects") or [],
                    "created": rec.get("created"), "approved": rec.get("approved"), "edited": rec.get("edited"),
                    "conflicts_with": rec.get("conflicts_with") or [], "similar_to": rec.get("similar_to") or [],
                    "sessions": seen["sessions"] if seen else 0, "last_loaded": seen["last"] if seen else None,
                    "flags": m.usage.flags(rec, stats) if status == "approved" else [],
                    "off_in": off_in.get(rec["id"], []),
                    "loading": rec.get("loading") if rec.get("loading") in ("always", "match") else None,   # harness 0.11.0 mark
                })
        return out

    def projects(self):
        m = self._need()
        out = []
        for pid, entry in sorted(self._registry().get("projects", {}).items()):
            if not isinstance(entry, dict):
                continue
            stack = entry.get("stack") or []
            if hasattr(m.learnings, "effective_stack"):          # harness 0.10.0: your own tags count too
                stack = m.learnings.effective_stack(stack, pid)
            chosen, _d = m.learnings.select_detailed(stack, m.learnings.injection_budget(), project_id=pid)
            out.append({"id": pid, "sensitivity": entry.get("sensitivity"), "stack": stack,
                        "lessons_off": len(entry.get("lessons_off") or []),
                        "would_load": len(chosen), "covered_by_hashes": bool(entry.get("term_hashes"))})
        return out

    # ----------------------------------------------------------------- preview
    def preview(self, stack, project_id=None, exclude=(), include=()):
        """What the harness would inject for this stack, with the reason each approved lesson was held back.

        ``include`` names lessons still *waiting for review* to add to the test text, so a new lesson can be
        tried before it is approved. The real harness never injects those."""
        m = self._need()
        stack = [t.strip().lower() for t in (stack or []) if t and t.strip()]
        chosen, decisions = m.learnings.select_detailed(stack, m.learnings.injection_budget(), project_id=project_id or None)
        exclude = set(exclude or ())
        used = [r for r in chosen if r["id"] not in exclude]
        approved = {r["id"]: r for r in m.learnings.listing()["approved"]}
        rows = []
        for lid in sorted(approved):
            rec = approved[lid]
            why = decisions.get(lid, "stack")
            rows.append({"id": lid, "statement": rec.get("statement", ""), "stack": rec.get("stack") or [],
                         "decision": why, "included": lid in {r["id"] for r in used},
                         "excluded_by_you": lid in exclude and why == "loaded"})
        waiting = {r["id"]: r for r in m.learnings.listing()["inbox"] if isinstance(r.get("statement"), str)}
        wanted = set(include or ())
        trial = [waiting[i] for i in sorted(wanted) if i in waiting]
        digest = m.learnings.render_digest(used + trial) if (used or trial) else ""
        waiting_rows = [{"id": i, "statement": r["statement"], "stack": r.get("stack") or [], "kind": r.get("kind"),
                         "included": i in wanted} for i, r in sorted(waiting.items())]
        return {"stack": stack, "project_id": project_id or None, "digest": digest,
                "lessons": rows, "waiting": waiting_rows, "count": len(used) + len(trial),
                "tokens_estimate": len(digest) // 4}

    # ---------------------------------------------------------------- activity
    def activity(self, limit=100):
        m = self._need()
        inj = m.usage.read_injections()[-limit:]
        audit = m.scopes.read_audit()[-limit:]
        return {"injections": list(reversed(inj)), "audit": list(reversed(audit))}

    # ------------------------------------------------------------ skills, cmds
    def skills(self):
        m = self._need()
        skills_dir = Path(self.path).parent / "skills"
        out = []
        if skills_dir.is_dir():
            for d in sorted(skills_dir.iterdir()):
                f = d / "SKILL.md"
                if f.is_file():
                    fm = _frontmatter(f.read_text(encoding="utf-8", errors="replace"))
                    out.append({"name": fm.get("name", d.name), "command": "/harness:" + fm.get("name", d.name),
                                "description": fm.get("description", ""), "when": fm.get("when_to_use", ""),
                                "argument": fm.get("argument-hint", "")})
        commands = []
        try:
            import harness as harness_cli
            for c in harness_cli.COMMANDS.values():
                commands.append({"name": c.name, "command": "harness " + c.name, "summary": c.summary,
                                 "examples": list(c.examples)})
        except Exception:
            pass
        return {"skills": out, "commands": commands}

    # --------------------------------------------------------------- capacity
    def capacity(self):
        """How many approved lessons actually load, per project and for untagged lessons (which load everywhere),
        and which ones the limits drop. The harness's own report (``harness doctor`` runs it too), read-only.
        Needs harness 0.10.0 or newer."""
        m = self._need()
        if not hasattr(m.learnings, "capacity_report"):
            raise RuntimeError("the installed harness (%s) cannot report how many lessons load yet: it needs 0.10.0 "
                               "or newer. Run ./install.sh in the harness folder." % (self.version or "unknown"))
        rep = m.learnings.capacity_report()
        text = {r["id"]: r.get("statement", "") for r in m.learnings.listing()["approved"]}
        def named(cut):
            return [dict(c, statement=text.get(c["id"], "")) for c in cut]
        rep["universal"] = dict(rep["universal"], cut=named(rep["universal"]["cut"]))
        rep["projects"] = [dict(p, cut=named(p["cut"])) for p in rep["projects"]]
        import relevance
        rep["loading"] = relevance.loading_mode()
        return rep

    # ------------------------------------------------------------ your tags
    def set_tags(self, project_id, tags, action):
        """Add or remove YOUR tags for one project through the harness's own ``set_extra_tags``: it checks the tags
        like a lesson (generic, not a client name), refuses when the harness is halted, and keeps them in your
        personal registry, never in the project's committed config. A lesson tagged with a topic (git, testing)
        loads only where the project has that tag. Needs harness 0.10.0 or newer."""
        m = self._need()
        if not hasattr(m.learnings, "set_extra_tags"):
            raise RuntimeError("the installed harness (%s) cannot change a project's tags yet: it needs 0.10.0 or "
                               "newer. Run ./install.sh in the harness folder." % (self.version or "unknown"))
        with tempfile.TemporaryDirectory(prefix="harness-dash-") as neutral:
            mine = m.learnings.set_extra_tags([t for t in tags if str(t).strip()], add=(action == "add"), cwd=neutral, project_id=project_id)
        return {"project_id": project_id, "extra_tags": mine}

    # ------------------------------------------------------ relevant loading
    def relevant(self, prompt, stack, project_id=None, already=()):
        """What relevant-mode loading would put in front of the model for one message: the always-on lessons
        (preference and convention) and the task lessons the message matches, with the words that matched. The
        harness's own plan (``harness relevant``), read-only; ``already`` are IDs the conversation has had.
        Needs harness 0.10.0 or newer."""
        m = self._need()
        try:
            import relevance
        except ImportError:
            raise RuntimeError("the installed harness (%s) has no relevant loading yet: it needs 0.10.0 or newer. "
                               "Run ./install.sh in the harness folder." % (self.version or "unknown"))
        stack = [t.strip().lower() for t in (stack or []) if t and t.strip()]
        p = relevance.plan(stack, project_id or None, prompt or "", already=already)
        budget, cap = m.learnings.injection_budget(), m.learnings.injection_max_items()
        core, used = [], 0
        for r in p["core_all"]:                              # the always-on lessons, within the usual limits
            cost = len(r["statement"]) // 4 + 6
            if (cap is None or len(core) < cap) and used + cost <= budget:
                core.append(r)
                used += cost
        chosen = p["chosen"]
        text = ("Harness: approved lessons that match this message.\n" + "\n".join("- [%s] %s" % (r["id"], r["statement"]) for r in chosen)) if chosen else ""
        return {"core": [{"id": r["id"], "statement": r["statement"]} for r in core],
                "core_digest": m.learnings.render_digest(core) if core else "",
                "added": [{"id": r["id"], "statement": r["statement"]} for r in chosen],
                "text": text, "left_out": p["left_out"],
                "matches": [{"id": x["rec"]["id"], "score": x["score"], "terms": x["terms"], "tag": x["tag_hit"]} for x in p["matches"][:12]],
                "retrievable": p["retrievable"]}

    # ---------------------------------------------------------- contradictions
    def conflicts(self):
        """Do any stored lessons contradict each other? The harness's own whole-store check (the same one
        ``harness conflicts`` and ``harness doctor`` run), read-only. Needs harness 0.9.0 or newer."""
        m = self._need()
        if not hasattr(m.learnings, "audit_conflicts"):
            raise RuntimeError("the installed harness (%s) cannot check lessons for contradictions yet: it needs "
                               "0.9.0 or newer. Run ./install.sh in the harness folder." % (self.version or "unknown"))
        import lessoncmd                                  # the harness's own wording and its "what counts as a problem" rule
        res = m.learnings.audit_conflicts()
        live = lessoncmd.live_contradictions(res)
        return dict(res, live=len(live), ok=not live, limits=lessoncmd.LIMITS)

    # ---------------------------------------------------------------- add a lesson
    def check_lesson(self, text, stack, exclude_id=None):
        """Would this lesson be accepted? Runs the harness's own checks (generic enough, not a duplicate, tags
        valid) and writes nothing. Returns ``{"ok": True, ...notes}`` or ``{"ok": False, "message": ...}``.

        ``exclude_id`` is a waiting lesson being reworded: it is checked as an edit (so it does not count as a
        duplicate of itself, and a frozen harness refuses it as it would the edit)."""
        m = self._need()
        with tempfile.TemporaryDirectory(prefix="harness-dash-") as neutral:
            try:
                m.learnings._gate("edit" if exclude_id else "propose", neutral)
                tags = m.learnings._clean_tags([t for t in stack if str(t).strip()])
                statement = m.learnings._check_statement(text, tags, neutral, exclude_id=exclude_id)
            except (m.learnings.Refused, m.scopes.ConfigError) as exc:
                return {"ok": False, "message": str(exc)}
            _fields, lines = m.learnings._notes_for(statement, tags, exclude_id=exclude_id)
        return {"ok": True, "statement": statement, "tags": tags, "notes": lines}

    def propose(self, text, stack, kind):
        """Queue a lesson for review through the harness's own ``propose``: the same leak check, duplicate and
        contradiction checks, halted/frozen refusal and audit entry as ``harness learn``. Nothing is active
        until it is approved."""
        m = self._need()
        # a neutral empty directory: the lesson is not tied to whatever project the dashboard lives in
        with tempfile.TemporaryDirectory(prefix="harness-dash-") as neutral:
            rec = m.learnings.propose(text, [t for t in stack if str(t).strip()], kind, cwd=neutral)
        return {"id": rec["id"], "statement": rec["statement"], "stack": rec["stack"], "kind": rec["kind"],
                "notes": rec.get("notes", [])}

    # ------------------------------------------------------- change a waiting lesson
    def edit(self, lesson_id, text, stack, kind):
        """Reword, retag or re-kind ONE waiting lesson through the harness's own ``edit``: the same checks as a
        new lesson, and it stays waiting (editing never approves). The harness refuses to edit an approved
        lesson, so what is injected can only change through a fresh approval."""
        m = self._need()
        with tempfile.TemporaryDirectory(prefix="harness-dash-") as neutral:
            rec = m.learnings.edit(lesson_id, text=text, stack=[t for t in stack if str(t).strip()], kind=kind, cwd=neutral)
        return {"id": rec["id"], "statement": rec["statement"], "stack": rec["stack"], "kind": rec["kind"],
                "status": "waiting", "notes": rec.get("notes", [])}

    def approve(self, lesson_id):
        """Approve ONE waiting lesson through the harness's own ``approve``: it re-runs the leak check, refuses
        if the lesson may contradict an approved one, and refuses when the harness is halted or frozen. The
        option that approves a contradiction anyway is never used from here: that is settled in a terminal."""
        m = self._need()
        with tempfile.TemporaryDirectory(prefix="harness-dash-") as neutral:
            rec = m.learnings.approve(lesson_id, cwd=neutral)
        return {"id": rec["id"], "statement": rec["statement"], "stack": rec["stack"], "status": rec["status"]}

    def reject(self, lesson_id):
        """Reject ONE waiting lesson through the harness's own ``reject`` (it leaves a tombstone, so the same
        wording is not proposed again)."""
        m = self._need()
        m.learnings.reject(lesson_id)
        return {"id": lesson_id, "status": "rejected"}

    # ------------------------------------------------------------- prompt check
    def check_prompt(self, text):
        """Advisory only: does a test prompt contain something that should not be pasted anywhere?"""
        m = self._need()
        deny = m.leakcheck.personal_deny_list() or []
        hits = m.leakcheck.check(text or "", root=None, deny_list=deny)
        keep = [h for h in hits if h["kind"] in ("secret", "deny-list", "email", "ip")]
        return [{"kind": h["kind"], "match": h["match"][:60]} for h in keep]
