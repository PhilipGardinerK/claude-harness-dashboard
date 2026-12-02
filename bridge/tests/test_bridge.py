import json
import tempfile
import unittest
from pathlib import Path

from helpers import HARNESS_SCRIPTS, ROOT, snapshot, write_demo  # noqa: F401

import bridge


class BridgeBase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="bridge-test-")).resolve()
        self.home = self.tmp / "home"
        write_demo(self.home)
        self.h = bridge.Harness(scripts_dir=HARNESS_SCRIPTS, home=self.home)
        self.assertIsNone(self.h.error, self.h.error)

    def tearDown(self):
        import shutil
        shutil.rmtree(str(self.tmp), ignore_errors=True)


class OverviewTests(BridgeBase):
    def test_counts_and_state(self):
        ov = self.h.overview()
        self.assertTrue(ov["ok"])
        self.assertEqual((ov["approved"], ov["waiting"], ov["projects"]), (7, 1, 2))
        self.assertEqual(ov["state"]["name"], "normal")
        self.assertEqual(ov["sessions_with_lessons"], 3)
        self.assertEqual(len(ov["last_loaded"]["ids"]), 3)

    def test_deny_list_is_only_ever_a_count(self):
        ov = self.h.overview()
        self.assertEqual(ov["deny_terms"], 2)
        self.assertNotIn("Initech", json.dumps(ov))
        self.assertNotIn("Initech", json.dumps(self.h.lessons()))
        self.assertNotIn("Initech", json.dumps(self.h.activity()))

    def test_kill_switch_is_reported(self):
        (self.home / "KILL").write_text(json.dumps({"reason": "drill"}))
        st = self.h.overview()["state"]
        self.assertEqual((st["name"], st["reason"]), ("halted", "drill"))
        (self.home / "KILL").unlink()
        (self.home / "FREEZE").write_text("")
        self.assertEqual(self.h.overview()["state"]["name"], "frozen")


class LessonTests(BridgeBase):
    def by_id(self):
        return {l["id"]: l for l in self.h.lessons()}

    def test_approved_and_waiting_with_usage(self):
        ls = self.by_id()
        self.assertEqual(len(ls), 8)
        self.assertEqual(ls["L-20261029-008"]["status"], "waiting")
        self.assertEqual(ls["L-20261029-001"]["sessions"], 3)
        self.assertEqual(ls["L-20261029-002"]["sessions"], 1)
        self.assertEqual(ls["L-20261029-007"]["sessions"], 1)

    def test_flags_notes_and_off_switches(self):
        ls = self.by_id()
        self.assertEqual(ls["L-20261029-004"]["flags"], ["never loaded"])
        self.assertEqual(ls["L-20261029-001"]["flags"], [])
        self.assertEqual(ls["L-20261029-006"]["conflicts_with"], ["L-20261029-005"])
        self.assertEqual(ls["L-20261029-003"]["off_in"], ["p_abc123"])
        self.assertEqual(ls["L-20261029-004"]["source"], "suggested")

    def test_projects_say_how_many_would_load(self):
        ps = {p["id"]: p for p in self.h.projects()}
        self.assertEqual(ps["p_abc123"]["would_load"], 4)           # 001, 002, 005, 007
        self.assertEqual(ps["p_abc123"]["lessons_off"], 1)
        self.assertEqual(ps["p_def456"]["would_load"], 2)           # 004 and the untagged 007
        self.assertFalse(ps["p_def456"]["covered_by_hashes"])


class PreviewTests(BridgeBase):
    def test_it_is_what_the_harness_would_inject_with_the_reasons(self):
        prev = self.h.preview(["node", "pnpm"], "p_abc123")
        decisions = {r["id"][-3:]: r["decision"] for r in prev["lessons"]}
        self.assertEqual(decisions, {"001": "loaded", "002": "loaded", "003": "off-here", "004": "stack",
                                     "005": "loaded", "006": "conflict:L-20261029-005", "007": "loaded"})
        self.assertEqual(prev["count"], 4)
        self.assertIn("[L-20261029-001]", prev["digest"])
        self.assertNotIn("[L-20261029-006]", prev["digest"])
        self.assertIn("win on any conflict", prev["digest"])

    def test_the_digest_is_the_harnesss_own_text(self):
        prev = self.h.preview(["node", "pnpm"], "p_abc123")
        m = self.h.m
        chosen = m.learnings.select(["node", "pnpm"], m.learnings.injection_budget(), project_id="p_abc123")
        self.assertEqual(prev["digest"], m.learnings.render_digest(chosen))

    def test_unticking_removes_a_lesson_from_the_text(self):
        prev = self.h.preview(["node", "pnpm"], "p_abc123", exclude=["L-20261029-001"])
        self.assertEqual(prev["count"], 3)
        self.assertNotIn("[L-20261029-001]", prev["digest"])
        row = [r for r in prev["lessons"] if r["id"].endswith("001")][0]
        self.assertTrue(row["excluded_by_you"])
        self.assertFalse(row["included"])

    def test_an_untagged_lesson_applies_to_every_stack_and_nothing_means_an_empty_digest(self):
        prev = self.h.preview(["cobol"], None)
        self.assertEqual(prev["count"], 1)                          # only the untagged lesson applies everywhere
        self.assertIn("[L-20261029-007]", prev["digest"])
        self.assertEqual(self.h.preview(["cobol"], None, exclude=["L-20261029-007"])["digest"], "")

    def test_odd_tags_are_tidied(self):
        prev = self.h.preview([" Node ", "", "PNPM"], None)
        self.assertEqual(prev["stack"], ["node", "pnpm"])


class ActivityAndSkillsTests(BridgeBase):
    def test_activity_is_newest_first_and_content_free(self):
        act = self.h.activity()
        self.assertEqual(len(act["injections"]), 3)
        self.assertGreater(act["injections"][0]["ts"], act["injections"][-1]["ts"])
        self.assertTrue(all(e["session"].startswith("s_") for e in act["injections"]))
        self.assertEqual(act["audit"][0]["event"], "learning_approved" if act["audit"][0]["ts"] >= act["audit"][1]["ts"] else "init")

    def test_skills_and_commands_come_from_the_harness_itself(self):
        s = self.h.skills()
        names = {k["command"] for k in s["skills"]}
        for expected in ("/harness:init", "/harness:learn", "/harness:review", "/harness:suggest", "/harness:why"):
            self.assertIn(expected, names)
        cmds = {c["name"] for c in s["commands"]}
        for expected in ("status", "doctor", "learn", "lessons", "why", "deny", "rescan"):
            self.assertIn(expected, cmds)
        kill = [k for k in s["skills"] if k["name"] == "kill"][0]
        self.assertNotIn('\\"', kill["argument"])                    # frontmatter quotes are unescaped
        self.assertTrue(all(k["description"] for k in s["skills"]))


class PromptCheckTests(BridgeBase):
    def kinds(self, text):
        return sorted(h["kind"] for h in self.h.check_prompt(text))

    def test_only_things_that_should_not_be_pasted_are_flagged(self):
        self.assertEqual(self.kinds("How do I run one package's tests in a pnpm workspace?"), [])
        self.assertEqual(self.kinds("Our client Initech wants this"), ["deny-list"])
        self.assertEqual(self.kinds("night-owl is the code name"), ["deny-list"])
        self.assertIn("secret", self.kinds("token ghp_abcdefghijklmnopqrstuvwxyz0123456789 here"))
        self.assertIn("email", self.kinds("mail jo@client.co.uk"))
        self.assertEqual(self.kinds("see https://example.org/docs and src/app/main.ts"), [])    # urls and paths are fine here

    def test_matches_are_shortened(self):
        self.assertLessEqual(len(self.h.check_prompt("x" * 5 + " ghp_" + "a" * 100)[0]["match"]), 60)


class LocatingTests(unittest.TestCase):
    def make_scripts(self, root, version):
        (root / "scripts").mkdir(parents=True)
        (root / "scripts" / "learnings.py").write_text("")
        (root / ".claude-plugin").mkdir()
        (root / ".claude-plugin" / "plugin.json").write_text(json.dumps({"name": "harness", "version": version}))
        return root / "scripts"

    def test_too_old_is_skipped_and_the_reason_given(self):
        tmp = Path(tempfile.mkdtemp()).resolve()
        old = self.make_scripts(tmp / "old", "0.7.0")
        path, version, note = bridge.locate_scripts(old)
        installed = json.loads((HARNESS_SCRIPTS.parent / ".claude-plugin" / "plugin.json").read_text())["version"]
        self.assertEqual(version, installed)                         # fell through to $HARNESS_SCRIPTS
        self.assertIn("0.7.0", note)
        self.assertIn("needs 0.8.0", note)

    def test_an_explicit_good_path_wins(self):
        tmp = Path(tempfile.mkdtemp()).resolve()
        new = self.make_scripts(tmp / "new", "9.1.0")
        path, version, note = bridge.locate_scripts(new)
        self.assertEqual((path, version), (new, "9.1.0"))

    def test_nothing_usable_is_an_error_the_ui_can_show(self):
        import os
        tmp = Path(tempfile.mkdtemp()).resolve()
        old = self.make_scripts(tmp / "old", "0.1.0")
        saved, saved_env = bridge.HERE, os.environ.pop("HARNESS_SCRIPTS", None)
        try:
            bridge.HERE = tmp / "nowhere" / "dash" / "bridge"       # no harness next to the dashboard
            os.environ["CLAUDE_CONFIG_DIR"] = str(tmp / "no-claude")
            h = bridge.Harness(scripts_dir=old)
        finally:
            bridge.HERE = saved
            os.environ.pop("CLAUDE_CONFIG_DIR", None)
            if saved_env is not None:
                os.environ["HARNESS_SCRIPTS"] = saved_env
        self.assertIsNotNone(h.error)
        self.assertIn("Could not find a usable Harness", h.error)
        ov = h.overview()
        self.assertFalse(ov["ok"])
        with self.assertRaises(RuntimeError):
            h.lessons()


class ReadOnlyTests(BridgeBase):
    def test_nothing_the_bridge_does_writes_a_byte(self):
        before = snapshot(self.home)
        self.h.overview(); self.h.lessons(); self.h.projects(); self.h.activity(); self.h.skills(); self.h.conflicts()
        self.h.preview(["node", "pnpm"], "p_abc123", ["L-20261029-001"]); self.h.check_prompt("Initech ghp_" + "a" * 40)
        self.assertEqual(snapshot(self.home), before)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()),
                         sorted(["learnings", "inbox", "registry.json", "config.json", "injections.log", "audit.log"]))


class TrialLessonTests(BridgeBase):
    def test_a_waiting_lesson_can_be_tried_but_is_never_part_of_the_normal_text(self):
        plain = self.h.preview(["node"], None)
        self.assertEqual([w["id"] for w in plain["waiting"]], ["L-20261029-008"])
        self.assertFalse(plain["waiting"][0]["included"])
        self.assertNotIn("L-20261029-008", plain["digest"])
        tried = self.h.preview(["node"], None, include=["L-20261029-008"])
        self.assertIn("[L-20261029-008]", tried["digest"])
        self.assertTrue(tried["waiting"][0]["included"])
        self.assertEqual(tried["count"], plain["count"] + 1)

    def test_unknown_and_approved_ids_in_include_change_nothing(self):
        base = self.h.preview(["node"], None)
        other = self.h.preview(["node"], None, include=["L-20261029-001", "L-20990101-999"])
        self.assertEqual(other["digest"], base["digest"])


class AddLessonTests(BridgeBase):
    GOOD = "When a monorepo build is slow, enable the incremental build cache before changing anything else."

    def inbox(self):
        return sorted(p.name for p in (self.home / "inbox").iterdir())

    def test_the_check_writes_nothing_and_says_what_would_happen(self):
        before = snapshot(self.home)
        res = self.h.check_lesson(self.GOOD, ["node"])
        self.assertTrue(res["ok"])
        self.assertEqual(res["tags"], ["node"])
        self.assertEqual(snapshot(self.home), before)

    def test_a_good_lesson_is_queued_for_review_and_never_approved(self):
        before_learnings = snapshot(self.home / "learnings")
        rec = self.h.propose(self.GOOD, ["Node", "pnpm"], "convention")
        self.assertRegex(rec["id"], r"^L-\d{8}-\d{3}$")
        self.assertIn(rec["id"] + ".json", self.inbox())
        stored = json.loads((self.home / "inbox" / (rec["id"] + ".json")).read_text())
        self.assertEqual((stored["status"], stored["kind"], stored["stack"], stored["source"]),
                         ("proposed", "convention", ["node", "pnpm"], "explicit"))
        self.assertNotIn("approved", stored)
        self.assertEqual(snapshot(self.home / "learnings"), before_learnings)        # nothing became active
        self.assertEqual(stored["origin_projects"], [])                              # not tied to a project
        self.assertEqual(self.h.preview(["node", "pnpm"], None)["count"], 5)         # still only the approved ones...
        self.assertNotIn(rec["id"], self.h.preview(["node", "pnpm"], None)["digest"])
        events = [json.loads(l)["event"] for l in (self.home / "audit.log").read_text().splitlines()]
        self.assertIn("learning_proposed", events)

    def test_the_audit_entry_has_no_lesson_text(self):
        self.h.propose(self.GOOD, ["node"], "technique")
        self.assertNotIn("incremental", (self.home / "audit.log").read_text())

    def test_a_lesson_that_names_a_client_is_refused_and_writes_nothing(self):
        before = snapshot(self.home)
        for text in ("When the Initech build is slow, enable the incremental cache before changing anything.",
                     "Use the token ghp_" + "a" * 40 + " to authenticate the package install step."):
            res = self.h.check_lesson(text, ["node"])
            self.assertFalse(res["ok"])
            self.assertIn("not generic", res["message"])
            with self.assertRaises(self.h.m.learnings.Refused):
                self.h.propose(text, ["node"], "technique")
        self.assertEqual(snapshot(self.home), before)                # not even the registry

    def test_too_short_duplicates_and_odd_input_are_refused(self):
        self.assertFalse(self.h.check_lesson("ok", ["node"])["ok"])
        dup = self.h.check_lesson("Use pnpm --filter to run one workspace's tests, otherwise it runs every workspace.", ["node"])
        self.assertFalse(dup["ok"])
        self.assertIn("L-20261029-002", dup["message"])
        self.assertFalse(self.h.check_lesson(self.GOOD, ["Bad Tag!"])["ok"])
        with self.assertRaises(self.h.m.learnings.Refused):
            self.h.propose(self.GOOD, ["node"], "not-a-kind")

    def test_a_contradiction_is_queued_with_a_note_for_the_reviewer(self):
        rec = self.h.propose("Never use pnpm for installs because lockfile merges are painful.", ["node", "pnpm"], "technique")
        self.assertTrue(any("contradict" in n for n in rec["notes"]))

    def test_halted_and_frozen_refuse_without_changing_anything(self):
        before = snapshot(self.home)
        (self.home / "FREEZE").write_text("")
        before = snapshot(self.home)
        self.assertFalse(self.h.check_lesson(self.GOOD, ["node"])["ok"])
        with self.assertRaises(self.h.m.learnings.Refused):
            self.h.propose(self.GOOD, ["node"], "technique")
        (self.home / "FREEZE").unlink()
        (self.home / "KILL").write_text(json.dumps({"reason": "drill"}))
        before = snapshot(self.home)
        res = self.h.check_lesson(self.GOOD, ["node"])
        self.assertFalse(res["ok"])
        self.assertIn("halted", res["message"])
        with self.assertRaises(self.h.m.learnings.Refused):
            self.h.propose(self.GOOD, ["node"], "technique")
        self.assertEqual(snapshot(self.home), before)


class DecideTests(BridgeBase):
    def waiting(self, n, text, stack=("node",)):
        from helpers import iso
        rec = {"schema_version": 1, "id": "L-20261030-%03d" % n, "status": "proposed", "scope": "personal", "kind": "technique",
               "statement": text, "stack": list(stack), "source": "explicit", "origin_projects": [], "sensitivity_of_origin": None,
               "created": iso(0), "transfer": {"helped_in": 0, "misses_in": 0}}
        (self.home / "inbox" / (rec["id"] + ".json")).write_text(json.dumps(rec))
        return rec["id"]

    def audit_events(self):
        return [json.loads(l)["event"] for l in (self.home / "audit.log").read_text().splitlines()]

    def test_approving_moves_exactly_one_lesson_and_it_then_loads(self):
        lid = self.waiting(1, "When a monorepo build is slow, enable the incremental build cache first.")
        others = snapshot(self.home / "learnings")
        got = self.h.approve(lid)
        self.assertEqual((got["id"], got["status"]), (lid, "approved"))
        stored = json.loads((self.home / "learnings" / (lid + ".json")).read_text())
        self.assertEqual(stored["status"], "approved")
        self.assertIn("approved", stored)
        self.assertFalse((self.home / "inbox" / (lid + ".json")).exists())
        self.assertTrue((self.home / "inbox" / "L-20261029-008.json").exists())             # the other waiting one is untouched
        self.assertEqual({k: v for k, v in snapshot(self.home / "learnings").items() if not k.endswith(lid + ".json")}, others)
        self.assertIn("[%s]" % lid, self.h.preview(["node"], None)["digest"])
        self.assertIn("learning_approved", self.audit_events())

    def test_a_contradiction_is_refused_and_keep_both_is_never_offered(self):
        lid = self.waiting(2, "Never use pnpm for installs because lockfile merges are painful.", ("node", "pnpm"))
        before = snapshot(self.home)
        with self.assertRaises(self.h.m.learnings.Refused) as cm:
            self.h.approve(lid)
        self.assertIn("contradict", str(cm.exception))
        self.assertEqual(snapshot(self.home), before)
        import inspect
        self.assertNotIn("keep_both", inspect.getsource(bridge))

    def test_the_leak_check_runs_again_at_approval(self):
        lid = self.waiting(3, "Fix the Initech build by clearing the cache before anything else.")     # on the deny-list
        before = snapshot(self.home)
        with self.assertRaises(self.h.m.learnings.Refused) as cm:
            self.h.approve(lid)
        self.assertIn("leak check", str(cm.exception))
        self.assertEqual(snapshot(self.home), before)

    def test_unknown_ids_are_refused_without_writing(self):
        before = snapshot(self.home)
        for fn in (self.h.approve, self.h.reject):
            with self.assertRaises(self.h.m.learnings.Refused):
                fn("L-20990101-999")
        # an already approved lesson is not in the inbox, so it cannot be approved again or rejected here
        for fn in (self.h.approve, self.h.reject):
            with self.assertRaises(self.h.m.learnings.Refused):
                fn("L-20261029-001")
        self.assertEqual(snapshot(self.home), before)

    def test_frozen_stops_approval_but_not_rejection_and_halted_stops_both(self):
        lid = self.waiting(4, "Use the incremental compiler flag when type checking a large project.")
        (self.home / "FREEZE").write_text("")
        before = snapshot(self.home)
        with self.assertRaises(self.h.m.learnings.Refused):
            self.h.approve(lid)
        self.assertEqual(snapshot(self.home), before)
        (self.home / "FREEZE").unlink()
        (self.home / "KILL").write_text(json.dumps({"reason": "drill"}))
        before = snapshot(self.home)
        for fn in (self.h.approve, self.h.reject):
            with self.assertRaises(self.h.m.learnings.Refused) as cm:
                fn(lid)
            self.assertIn("halted", str(cm.exception))
        self.assertEqual(snapshot(self.home), before)

    def test_editing_rewords_a_waiting_lesson_and_never_approves_it(self):
        lid = self.waiting(6, "Use the incremental compiler flag when type checking a large project.")
        other = self.waiting(7, "Cache the package manager store between CI runs to speed up installs.")
        learned, other_before = snapshot(self.home / "learnings"), (self.home / "inbox" / (other + ".json")).read_text()
        got = self.h.edit(lid, "Use the incremental compiler flag when type checking a big project.", ["Node", "typescript"], "convention")
        self.assertEqual((got["id"], got["status"], got["stack"], got["kind"]), (lid, "waiting", ["node", "typescript"], "convention"))
        stored = json.loads((self.home / "inbox" / (lid + ".json")).read_text())
        self.assertEqual((stored["status"], stored["statement"]), ("proposed", "Use the incremental compiler flag when type checking a big project."))
        self.assertIn("edited", stored)
        self.assertNotIn("approved", stored)
        self.assertFalse((self.home / "learnings" / (lid + ".json")).exists())
        self.assertEqual(snapshot(self.home / "learnings"), learned)
        self.assertEqual((self.home / "inbox" / (other + ".json")).read_text(), other_before)          # only that one changed
        self.assertIn("learning_edited", self.audit_events())
        self.assertNotIn("compiler", (self.home / "audit.log").read_text())
        self.assertNotIn("[%s]" % lid, self.h.preview(["node"], None)["digest"])                       # still not injected

    def test_edit_cannot_reach_an_approved_lesson_or_an_unknown_one(self):
        before = snapshot(self.home)
        for lid in ("L-20261029-001", "L-20990101-999"):
            with self.assertRaises(self.h.m.learnings.Refused):
                self.h.edit(lid, "Always put time in front of shell commands for a pnpm workspace.", ["node"], "convention")
        self.assertEqual(snapshot(self.home), before)

    def test_edit_runs_every_check_again_and_a_refusal_writes_nothing(self):
        lid = self.waiting(8, "Use the incremental compiler flag when type checking a large project.")
        before = snapshot(self.home)
        cases = (("Fix the Initech build by clearing the cache first.", ["node"], "technique", "not generic"),
                 ("ok", ["node"], "technique", "too short"),
                 ("Use pnpm --filter to run one workspace's tests, otherwise it runs every workspace.", ["node"], "technique", "already known"),
                 ("Use the incremental compiler flag when type checking a large project.", ["node"], "technique", "no change"),
                 ("Use the incremental compiler flag when type checking a big project.", ["Bad Tag!"], "technique", "invalid stack tag"),
                 ("Use the incremental compiler flag when type checking a big project.", ["node"], "nonsense", "kind must be"))
        for text, stack, kind, want in cases:
            with self.assertRaises(self.h.m.learnings.Refused) as cm:
                self.h.edit(lid, text, stack, kind)
            self.assertIn(want, str(cm.exception), text)
        self.assertEqual(snapshot(self.home), before)

    def test_edit_is_refused_when_frozen_or_halted(self):
        lid = self.waiting(9, "Use the incremental compiler flag when type checking a large project.")
        (self.home / "FREEZE").write_text("")
        before = snapshot(self.home)
        with self.assertRaises(self.h.m.learnings.Refused):
            self.h.edit(lid, "Use the incremental compiler flag when type checking a big project.", ["node"], "technique")
        (self.home / "FREEZE").unlink()
        (self.home / "KILL").write_text(json.dumps({"reason": "drill"}))
        before = snapshot(self.home)
        with self.assertRaises(self.h.m.learnings.Refused):
            self.h.edit(lid, "Use the incremental compiler flag when type checking a big project.", ["node"], "technique")
        self.assertEqual(snapshot(self.home), before)

    def test_editing_away_a_contradiction_clears_the_flag(self):
        lid = self.waiting(10, "Never use pnpm for installs because lockfile merges are painful.", ("node", "pnpm"))
        rec = json.loads((self.home / "inbox" / (lid + ".json")).read_text())
        rec["conflicts_with"] = ["L-20261029-005"]
        (self.home / "inbox" / (lid + ".json")).write_text(json.dumps(rec))
        got = self.h.edit(lid, "Pin the package manager version in the repository so installs are repeatable.", ["node", "pnpm"], "technique")
        self.assertEqual(got["notes"], [])
        self.assertNotIn("conflicts_with", json.loads((self.home / "inbox" / (lid + ".json")).read_text()))

    def test_the_live_check_for_an_edit_does_not_count_the_lesson_as_its_own_duplicate(self):
        lid = self.waiting(11, "Use the incremental compiler flag when type checking a large project.")
        text = "Use the incremental compiler flag when type checking a large project."
        self.assertFalse(self.h.check_lesson(text, ["node"])["ok"])                            # as a new lesson: already known
        self.assertTrue(self.h.check_lesson(text, ["node"], lid)["ok"])                       # as an edit of itself: fine
        self.assertFalse(self.h.check_lesson("Use pnpm --filter to run one workspace's tests, otherwise it runs every workspace.", ["node"], lid)["ok"])
        (self.home / "FREEZE").write_text("")
        self.assertFalse(self.h.check_lesson("Use the incremental compiler flag when type checking a big project.", ["node"], lid)["ok"])

    def test_rejecting_removes_it_from_the_queue_and_it_is_not_proposed_again(self):
        lid = self.waiting(5, "Use the incremental compiler flag when type checking a large project.")
        learned = snapshot(self.home / "learnings")
        self.assertEqual(self.h.reject(lid)["status"], "rejected")
        self.assertFalse((self.home / "inbox" / (lid + ".json")).exists())
        self.assertTrue((self.home / "rejected" / (lid + ".json")).exists())
        self.assertEqual(snapshot(self.home / "learnings"), learned)                         # nothing became active
        with self.assertRaises(self.h.m.learnings.Refused) as cm:
            self.h.propose("Use the incremental compiler flag when type checking a large project.", ["node"], "technique")
        self.assertIn("rejected earlier", str(cm.exception))
        self.assertIn("learning_rejected", self.audit_events())
        self.assertNotIn("incremental", (self.home / "audit.log").read_text())


class ConflictsTests(BridgeBase):
    def test_it_is_the_harnesss_own_whole_store_check(self):
        res = self.h.conflicts()
        self.assertEqual((res["approved"], res["waiting"]), (7, 1))
        self.assertEqual(res["pairs"], 28)
        self.assertFalse(res["ok"])
        self.assertEqual(res["live"], 1)
        (f,) = [x for x in res["findings"] if x["kind"] == "contradiction"]
        self.assertEqual((f["a"]["id"], f["b"]["id"], f["tools"]), ("L-20261029-005", "L-20261029-006", ["npm"]))
        self.assertEqual((f["a"]["where"], f["b"]["where"], f["acknowledged"]), ("approved", "approved", False))
        self.assertIn("cannot catch every disagreement", res["limits"])
        direct = self.h.m.learnings.audit_conflicts()
        self.assertEqual([(x["kind"], x["a"]["id"], x["b"]["id"]) for x in res["findings"]],
                         [(x["kind"], x["a"]["id"], x["b"]["id"]) for x in direct["findings"]])

    def test_a_choice_to_keep_both_makes_it_ok_without_hiding_it(self):
        for lid, other in (("L-20261029-005", "L-20261029-006"), ("L-20261029-006", "L-20261029-005")):
            path = self.home / "learnings" / (lid + ".json")
            rec = json.loads(path.read_text())
            rec["kept_both_with"] = [other]
            path.write_text(json.dumps(rec))
        res = self.h.conflicts()
        self.assertTrue(res["ok"])
        self.assertEqual(res["live"], 0)
        (f,) = [x for x in res["findings"] if x["kind"] == "contradiction"]
        self.assertTrue(f["acknowledged"])

    def test_a_waiting_lesson_that_clashes_is_not_a_live_problem(self):
        for n in (5, 6):                                    # settle the approved pair first
            path = self.home / "learnings" / ("L-20261029-00%d.json" % n)
            rec = json.loads(path.read_text()); rec["kept_both_with"] = ["L-20261029-00%d" % (11 - n)]
            path.write_text(json.dumps(rec))
        rec = json.loads((self.home / "inbox" / "L-20261029-008.json").read_text())
        rec.update(id="L-20261029-009", statement="Never use pnpm for installs because lockfile merges are painful.", stack=["node", "pnpm"])
        (self.home / "inbox" / "L-20261029-009.json").write_text(json.dumps(rec))
        res = self.h.conflicts()
        self.assertTrue(res["ok"])
        self.assertTrue(any(f["b"]["where"] == "waiting" and f["kind"] == "contradiction" for f in res["findings"]))

    def test_an_older_harness_gets_a_clear_message_not_a_crash(self):
        learnings = self.h.m.learnings
        saved = learnings.audit_conflicts
        del learnings.audit_conflicts
        try:
            with self.assertRaises(RuntimeError) as cm:
                self.h.conflicts()
        finally:
            learnings.audit_conflicts = saved
        self.assertIn("0.9.0", str(cm.exception))
        self.assertIn("./install.sh", str(cm.exception))


class CapacityRelevantAndTagsTests(BridgeBase):
    def test_capacity_is_the_harnesss_report_with_the_dropped_lessons_named(self):
        (self.home / "config.json").write_text(json.dumps({"schema_version": 1, "deny_list": [], "max_inject_items": 1}))
        rep = self.h.capacity()
        self.assertEqual((rep["item_cap"], rep["loading"]), (1, "always"))
        proj = [p for p in rep["projects"] if p["project_id"] == "p_abc123"][0]
        self.assertEqual(proj["loads"], 1)
        self.assertTrue(proj["cut"])
        for c in proj["cut"]:
            self.assertTrue(c["statement"])
            self.assertEqual(c["why"], "item-cap")
        self.assertEqual(snapshot(self.home), snapshot(self.home))

    def test_the_older_harness_gets_a_message_for_each_new_command(self):
        learnings = self.h.m.learnings
        for name, call in (("capacity_report", lambda: self.h.capacity()),
                           ("set_extra_tags", lambda: self.h.set_tags("p_abc123", ["git"], "add"))):
            saved = getattr(learnings, name)
            delattr(learnings, name)
            try:
                with self.assertRaises(RuntimeError) as cm:
                    call()
            finally:
                setattr(learnings, name, saved)
            self.assertIn("0.10.0", str(cm.exception), name)
            self.assertIn("./install.sh", str(cm.exception), name)

    def test_relevant_splits_always_on_from_matching_and_never_repeats(self):
        first = self.h.relevant("How do I run one workspace's tests with pnpm?", ["node", "pnpm"], "p_abc123")
        self.assertEqual([c["id"] for c in first["core"]], ["L-20261029-001", "L-20261029-007"])
        self.assertIn("[L-20261029-001]", first["core_digest"])
        self.assertIn("L-20261029-002", [a["id"] for a in first["added"]])
        self.assertTrue(first["text"].startswith("Harness: approved lessons that match this message."))
        again = self.h.relevant("How do I run one workspace's tests with pnpm?", ["node", "pnpm"], "p_abc123",
                                already=[a["id"] for a in first["added"]])
        self.assertEqual(again["added"], [])
        self.assertEqual(again["text"], "")
        none = self.h.relevant("What is the capital of France?", ["node", "pnpm"], "p_abc123")
        self.assertEqual((none["added"], none["text"]), ([], ""))

    def test_with_no_count_limit_the_capacity_says_so_and_the_always_on_lessons_all_load(self):
        rep = self.h.capacity()
        self.assertIsNone(rep["item_cap"])                          # harness 0.11.0: no limit unless you set one
        first = self.h.relevant("What is the capital of France?", ["node", "pnpm"], "p_abc123")
        self.assertEqual([c["id"] for c in first["core"]], ["L-20261029-001", "L-20261029-007"])

    def test_your_loading_mark_is_shown_and_only_a_real_mark(self):
        f = self.home / "learnings" / "L-20261029-001.json"
        rec = json.loads(f.read_text())
        self.assertIsNone([l for l in self.h.lessons() if l["id"] == rec["id"]][0]["loading"])
        for stored, shown in (("always", "always"), ("match", "match"), ("bogus", None)):
            f.write_text(json.dumps(dict(rec, loading=stored)))
            self.assertEqual([l for l in self.h.lessons() if l["id"] == rec["id"]][0]["loading"], shown)

    def test_relevant_changes_nothing(self):
        before = snapshot(self.home)
        self.h.relevant("run the failing tests", ["node"], None)
        self.assertEqual(snapshot(self.home), before)

    def test_your_tags_count_when_the_dashboard_asks_which_lessons_a_project_loads(self):
        before = [p for p in self.h.projects() if p["id"] == "p_abc123"][0]
        got = self.h.set_tags("p_abc123", ["git"], "add")
        self.assertEqual(got, {"project_id": "p_abc123", "extra_tags": ["git"]})
        after = [p for p in self.h.projects() if p["id"] == "p_abc123"][0]
        self.assertEqual(after["stack"], before["stack"] + ["git"])
        self.assertEqual(self.h.set_tags("p_abc123", ["git"], "remove")["extra_tags"], [])

    def test_a_tag_change_is_the_harnesss_to_refuse(self):
        before = snapshot(self.home)
        for pid, tags in (("p_zzzzzz", ["git"]), ("p_abc123", ["initech"]), ("p_abc123", ["Bad Tag!"])):
            with self.assertRaises(self.h.m.learnings.Refused, msg=(pid, tags)):
                self.h.set_tags(pid, tags, "add")
        self.assertEqual(snapshot(self.home), before)


if __name__ == "__main__":
    unittest.main()


class CliTests(unittest.TestCase):
    """The command-line face the Next.js dashboard actually calls."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="bridge-cli-")).resolve()
        self.home = self.tmp / "home"
        write_demo(self.home)

    def tearDown(self):
        import shutil
        shutil.rmtree(str(self.tmp), ignore_errors=True)

    def run_cli(self, *args, stdin=""):
        import subprocess
        import sys
        p = subprocess.run([sys.executable, "-B", str(ROOT / "bridge_cli.py")] + list(args) + ["--harness-home", str(self.home),
                           "--scripts", str(HARNESS_SCRIPTS)], input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        return p.returncode, json.loads(p.stdout), p.stderr

    def test_each_command_prints_one_json_document(self):
        for cmd, key in (("overview", "approved"), ("state", "name"), ("lessons", "lessons"), ("projects", "projects"),
                         ("activity", "injections"), ("skills", "skills")):
            rc, data, err = self.run_cli(cmd)
            self.assertEqual((rc, err), (0, ""), cmd)
            self.assertIn(key, data, cmd)

    def test_preview_validates_its_arguments(self):
        rc, data, _e = self.run_cli("preview", "--project", "p_abc123", "--stack", "node,pnpm", "--exclude", "L-20261029-001,junk,../x")
        self.assertEqual((rc, data["count"]), (0, 3))
        rc, data, _e = self.run_cli("preview", "--project", "../../etc")
        self.assertEqual((rc, "error" in data), (1, True))

    def test_check_prompt_reads_standard_input(self):
        rc, data, _e = self.run_cli("check-prompt", stdin="our client Initech wants this")
        self.assertEqual([w["kind"] for w in data["warnings"]], ["deny-list"])

    def test_a_missing_harness_is_data_for_overview_and_an_error_elsewhere(self):
        import subprocess
        import sys
        env = {k: v for k, v in __import__("os").environ.items() if k != "HARNESS_SCRIPTS"}
        env["CLAUDE_CONFIG_DIR"] = str(self.tmp / "none")
        base = [sys.executable, "-B", str(ROOT / "bridge_cli.py")]
        old = self.tmp / "old" / "scripts"
        old.mkdir(parents=True)
        (old / "learnings.py").write_text("")
        (old.parent / ".claude-plugin").mkdir()
        (old.parent / ".claude-plugin" / "plugin.json").write_text('{"version": "0.1.0"}')
        p = subprocess.run(base + ["overview", "--scripts", str(old)], stdout=subprocess.PIPE, text=True, env=env)
        self.assertFalse(json.loads(p.stdout)["ok"])
        q = subprocess.run(base + ["lessons", "--scripts", str(old)], stdout=subprocess.PIPE, text=True, env=env)
        self.assertEqual(q.returncode, 1)
        self.assertIn("error", json.loads(q.stdout))

    def test_the_cli_writes_nothing(self):
        before = snapshot(self.home)
        for cmd in ("overview", "lessons", "projects", "activity", "skills", "state"):
            self.run_cli(cmd)
        self.run_cli("preview", "--stack", "node")
        self.run_cli("check-prompt", stdin="Initech")
        self.assertEqual(snapshot(self.home), before)

    GOOD = "When a monorepo build is slow, enable the incremental build cache before changing anything else."

    def test_check_lesson_and_propose_read_the_lesson_from_standard_input(self):
        before = snapshot(self.home)
        rc, data, _e = self.run_cli("check-lesson", "--stack", "node", stdin=self.GOOD)
        self.assertEqual((rc, data["ok"]), (0, True))
        self.assertEqual(snapshot(self.home), before)
        rc, data, _e = self.run_cli("propose", "--stack", "node,pnpm", "--kind", "convention", stdin=self.GOOD)
        self.assertEqual(rc, 0)
        self.assertTrue((self.home / "inbox" / (data["id"] + ".json")).is_file())
        self.assertFalse((self.home / "learnings" / (data["id"] + ".json")).exists())

    def test_a_refusal_is_marked_so_the_ui_can_show_it_as_advice_not_a_fault(self):
        rc, data, _e = self.run_cli("propose", "--stack", "node", stdin="Fix the Initech build by clearing the cache first.")
        self.assertEqual((rc, data.get("refused")), (1, True))
        self.assertIn("not generic", data["error"])
        rc, data, _e = self.run_cli("propose", "--stack", "node", "--kind", "bogus", stdin=self.GOOD)
        self.assertEqual((rc, data.get("refused")), (1, True))
        rc, data, _e = self.run_cli("preview", "--project", "../../etc")                  # a real fault is not "refused"
        self.assertNotIn("refused", data)

    def test_include_only_accepts_lesson_ids(self):
        rc, data, _e = self.run_cli("preview", "--stack", "node", "--include", "L-20261029-008,junk,../x")
        self.assertEqual(rc, 0)
        self.assertEqual([w["id"] for w in data["waiting"] if w["included"]], ["L-20261029-008"])

    def test_approve_and_reject_through_the_cli(self):
        rc, data, _e = self.run_cli("approve", "--id", "L-20261029-008")
        self.assertEqual((rc, data["status"]), (0, "approved"))
        self.assertTrue((self.home / "learnings" / "L-20261029-008.json").is_file())
        rc, data, _e = self.run_cli("approve", "--id", "L-20261029-008")                     # no longer waiting
        self.assertEqual((rc, data.get("refused")), (1, True))
        for bad in ("../x", "L-1", "", "L-20261029-008 --keep-both"):
            rc, data, _e = self.run_cli("reject", "--id", bad)
            self.assertEqual(rc, 1, bad)
            self.assertNotIn("refused", data)                                                 # a bad id is a fault, not advice

    def test_edit_and_check_for_an_edit_through_the_cli(self):
        rc, data, _e = self.run_cli("edit", "--id", "L-20261029-008", "--stack", "node,git", "--kind", "convention",
                                    stdin="Run the formatter before every commit so continuous integration does not reject the diff.")
        self.assertEqual((rc, data["status"]), (0, "waiting"))
        self.assertTrue((self.home / "inbox" / "L-20261029-008.json").is_file())
        self.assertFalse((self.home / "learnings" / "L-20261029-008.json").exists())
        rc, data, _e = self.run_cli("edit", "--id", "L-20261029-001", "--stack", "node", stdin="Always put time in front of shell commands for pnpm.")
        self.assertEqual((rc, data.get("refused")), (1, True))                               # approved: cannot be edited
        rc, data, _e = self.run_cli("check-lesson", "--id", "L-20261029-008", "--stack", "node",
                                    stdin="Run the formatter before every commit so continuous integration does not reject the diff.")
        self.assertEqual((rc, data["ok"]), (0, True))
        for bad in ("../x", "L-1", ""):
            rc, data, _e = self.run_cli("edit", "--id", bad, "--stack", "node", stdin="Whatever wording is long enough here.")
            self.assertEqual(rc, 1, bad)
            self.assertNotIn("refused", data)

    def test_conflicts_through_the_cli_writes_nothing(self):
        before = snapshot(self.home)
        rc, data, err = self.run_cli("conflicts")
        self.assertEqual((rc, err), (0, ""))
        self.assertIn("findings", data)
        self.assertEqual(snapshot(self.home), before)

    def test_the_new_commands_through_the_cli_check_their_input(self):
        rc, data, _e = self.run_cli("relevant", "--stack", "node", "--already", "L-20261029-002,junk,../x", stdin="run the failing tests")
        self.assertEqual(rc, 0)
        self.assertIn("core", data)
        rc, data, _e = self.run_cli("relevant", "--project", "../../etc", stdin="x")
        self.assertEqual((rc, "refused" in data), (1, False))
        for args in (("--project", "p_abc123", "--action", "drop", "--tags", "git"), ("--project", "nope", "--action", "add", "--tags", "git")):
            rc, data, _e = self.run_cli("stack", *args)
            self.assertEqual((rc, "refused" in data), (1, False), args)
        rc, data, _e = self.run_cli("stack", "--project", "p_abc123", "--action", "add", "--tags", "git")
        self.assertEqual((rc, data["extra_tags"]), (0, ["git"]))
        rc, data, _e = self.run_cli("stack", "--project", "p_000000", "--action", "add", "--tags", "git")   # well formed, but not yours
        self.assertEqual((rc, data.get("refused")), (1, True))
        rc, data, _e = self.run_cli("capacity")
        self.assertEqual(rc, 0)
        self.assertIn("universal", data)
