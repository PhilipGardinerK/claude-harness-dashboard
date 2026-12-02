#!/usr/bin/env python3
"""Command-line face of bridge.py, for the Next.js dashboard. Read-only.

    bridge_cli.py COMMAND [--scripts DIR] [--harness-home DIR] [options]

Prints exactly one JSON document on stdout. A failure is ``{"error": "..."}`` with exit status 1
(``overview`` instead reports a missing harness as ``{"ok": false, "error": "..."}``, so the page
can explain it). The dashboard calls this with an argument list, never through a shell.

Commands: overview, state, lessons, projects, activity, skills, conflicts, capacity,
          relevant --stack a,b --project p_xxxxxx --already L-...,L-...   (the message on standard input)
          preview --stack a,b --project p_xxxxxx --exclude L-...,L-... --include L-...
          check-prompt   (reads the prompt from standard input)
          check-lesson   --stack a,b [--id L-...]   (reads the lesson from standard input; writes nothing;
                         --id checks it as an edit of that waiting lesson)
          propose        --stack a,b --kind K   (reads the lesson from standard input)
          edit           --id L-... --stack a,b --kind K   (reword one waiting lesson; text on standard input)
          stack          --project p_xxxxxx --action add|remove --tags a,b   (YOUR tags for one project)
          approve        --id L-...   (approve one waiting lesson)
          reject         --id L-...   (reject one waiting lesson)

Everything is read-only EXCEPT ``propose`` (queue a lesson for review), ``edit`` (reword one waiting lesson),
``approve`` and ``reject`` (decide one waiting lesson) and ``stack`` (your tags for a project), which call the harness's own functions with the same checks as
its terminal commands. Nothing here can remove a lesson, edit an approved one, or approve a contradiction with
``--keep-both``. A refusal is
``{"error": "...", "refused": true}``.
"""
import sys

sys.dont_write_bytecode = True

import argparse
import json
import os
import re
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bridge  # noqa: E402

LESSON_ID = re.compile(r"^L-\d{8}-\d{3}$")
PROJECT_ID = re.compile(r"^p_[0-9a-f]{6}$")


def dispatch(h, args):
    cmd = args.command
    if cmd == "overview":
        return h.overview()
    if cmd == "state":
        return h.state()
    if cmd == "lessons":
        return {"lessons": h.lessons()}
    if cmd == "projects":
        return {"projects": h.projects()}
    if cmd == "activity":
        return h.activity(args.limit)
    if cmd == "skills":
        return h.skills()
    if cmd == "conflicts":
        return h.conflicts()
    if cmd == "stack":
        if not PROJECT_ID.match(args.project or ""):
            raise ValueError("bad project id")
        if args.action not in ("add", "remove"):
            raise ValueError("action must be add or remove")
        return h.set_tags(args.project, [t for t in args.tags.split(",")], args.action)
    if cmd == "capacity":
        return h.capacity()
    if cmd == "relevant":
        if args.project and not PROJECT_ID.match(args.project):
            raise ValueError("bad project id")
        already = [x for x in args.already.split(",") if LESSON_ID.match(x)]
        return h.relevant(sys.stdin.read(4000), [t for t in args.stack.split(",") if t.strip()], args.project or None, already)
    if cmd == "check-prompt":
        return {"warnings": h.check_prompt(sys.stdin.read(20000))}
    if cmd == "check-lesson":
        if args.id and not LESSON_ID.match(args.id):
            raise ValueError("that is not a lesson id (expected L-YYYYMMDD-NNN)")
        return h.check_lesson(sys.stdin.read(2000), [t for t in args.stack.split(",")], args.id or None)
    if cmd == "edit":
        if not LESSON_ID.match(args.id):
            raise ValueError("that is not a lesson id (expected L-YYYYMMDD-NNN)")
        return h.edit(args.id, sys.stdin.read(2000), [t for t in args.stack.split(",")], args.kind)
    if cmd in ("approve", "reject"):
        if not LESSON_ID.match(args.id):
            raise ValueError("that is not a lesson id (expected L-YYYYMMDD-NNN)")
        return h.approve(args.id) if cmd == "approve" else h.reject(args.id)
    if cmd == "propose":
        return h.propose(sys.stdin.read(2000), [t for t in args.stack.split(",")], args.kind)
    if cmd == "preview":
        if args.project and not PROJECT_ID.match(args.project):
            raise ValueError("bad project id")
        stack = [t for t in args.stack.split(",") if t.strip()]
        exclude = [x for x in args.exclude.split(",") if LESSON_ID.match(x)]
        include = [x for x in args.include.split(",") if LESSON_ID.match(x)]
        return h.preview(stack, args.project or None, exclude, include)
    raise ValueError("unknown command: %s" % cmd)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="bridge_cli.py", description=__doc__.split("\n\n")[0])
    ap.add_argument("command", choices=["overview", "state", "lessons", "projects", "activity", "skills", "conflicts", "capacity", "relevant", "stack", "preview", "check-prompt", "check-lesson", "propose", "edit", "approve", "reject"])
    ap.add_argument("--scripts", default=os.environ.get("HARNESS_SCRIPTS") or None)
    ap.add_argument("--harness-home", default=os.environ.get("HARNESS_HOME") or None)
    ap.add_argument("--stack", default="")
    ap.add_argument("--project", default="")
    ap.add_argument("--exclude", default="")
    ap.add_argument("--include", default="")
    ap.add_argument("--already", default="")
    ap.add_argument("--action", default="")
    ap.add_argument("--tags", default="")
    ap.add_argument("--id", default="")
    ap.add_argument("--kind", default="technique")
    ap.add_argument("--limit", type=int, default=100)
    args = ap.parse_args(argv)
    h = bridge.Harness(scripts_dir=args.scripts, home=args.harness_home)
    try:
        out = dispatch(h, args)
    except Exception as exc:                     # reported as data, never a traceback
        # a deliberate refusal by the harness (not generic, duplicate, halted...) is for the user, not a fault
        refused = type(exc).__name__ in ("Refused", "ConfigError")
        print(json.dumps({"error": str(exc), **({"refused": True} if refused else {})}))
        return 1
    print(json.dumps(out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
