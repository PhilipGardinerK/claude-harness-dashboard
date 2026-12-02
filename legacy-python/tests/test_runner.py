import json
import os
import stat
import tempfile
import time
import unittest
from pathlib import Path

from helpers import make_stub

import runner

DIGEST = "Harness: approved lessons.\n- [L-1] Put time in front of pnpm commands."


class CommandTests(unittest.TestCase):
    def test_both_sides_are_text_only_unsaved_and_capped(self):
        for digest in (None, DIGEST):
            cmd = runner.build_cmd("/x/claude", digest, None, 0.5)
            self.assertEqual(cmd[:2], ["/x/claude", "-p"])
            self.assertEqual(cmd[cmd.index("--tools") + 1], "")                  # no tools at all
            self.assertIn("--no-session-persistence", cmd)
            self.assertEqual(cmd[cmd.index("--max-budget-usd") + 1], "0.50")
            self.assertEqual(cmd[cmd.index("--output-format") + 1], "json")

    def test_only_the_with_side_gets_the_lessons(self):
        self.assertNotIn("--append-system-prompt", runner.build_cmd("/x/claude", None))
        cmd = runner.build_cmd("/x/claude", DIGEST)
        self.assertEqual(cmd[cmd.index("--append-system-prompt") + 1], DIGEST)

    def test_model_is_optional(self):
        self.assertNotIn("--model", runner.build_cmd("/x/claude"))
        cmd = runner.build_cmd("/x/claude", None, "sonnet")
        self.assertEqual(cmd[cmd.index("--model") + 1], "sonnet")

    def test_the_prompt_is_never_on_the_command_line(self):
        self.assertNotIn("SECRET PROMPT", " ".join(runner.build_cmd("/x/claude", DIGEST)))


class EnvTests(unittest.TestCase):
    def test_the_harness_is_switched_off_and_nothing_else_of_its_is_inherited(self):
        saved = dict(os.environ)
        try:
            os.environ.update({"HARNESS_ENABLED": "1", "HARNESS_DEPTH": "2", "HARNESS_KILL": "0", "KEEP_ME": "yes"})
            env = runner.child_env()
        finally:
            os.environ.clear()
            os.environ.update(saved)
        self.assertEqual(env["HARNESS_KILL"], "1")
        self.assertNotIn("HARNESS_ENABLED", env)
        self.assertNotIn("HARNESS_DEPTH", env)
        self.assertEqual(env["KEEP_ME"], "yes")                                  # your own settings carry over


class ParseTests(unittest.TestCase):
    def test_a_normal_result(self):
        r = runner.parse_output(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": "hi",
                                            "total_cost_usd": 0.02, "num_turns": 1, "duration_api_ms": 5,
                                            "usage": {"input_tokens": 3, "output_tokens": 4}}))
        self.assertEqual((r["text"], r["cost_usd"], r["turns"], r["is_error"]), ("hi", 0.02, 1, False))
        self.assertEqual(r["tokens"], {"input": 3, "output": 4})

    def test_an_error_result(self):
        r = runner.parse_output(json.dumps({"type": "result", "subtype": "error_during_execution", "is_error": True, "result": "no credit"}))
        self.assertTrue(r["is_error"])
        self.assertEqual(r["detail"], "no credit")

    def test_a_stream_uses_the_last_result_object(self):
        r = runner.parse_output(json.dumps([{"type": "system"}, {"type": "result", "result": "answer", "is_error": False}]))
        self.assertEqual(r["text"], "answer")

    def test_not_json_is_kept_as_text(self):
        self.assertEqual(runner.parse_output("plain words")["text"], "plain words")
        self.assertEqual(runner.parse_output("")["text"], "")
        self.assertEqual(runner.parse_output(None)["text"], "")
        self.assertEqual(runner.parse_output("[1, 2]")["text"], "")
        self.assertEqual(runner.parse_output("42")["text"], "42")

    def test_odd_field_types_never_raise(self):
        r = runner.parse_output(json.dumps({"result": 5, "usage": "x", "total_cost_usd": "free"}))
        self.assertEqual(r["text"], "")


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.store = runner.RunStore(self.tmp / "runs")

    def run_rec(self, rid="r_0123abcd", saved=True, **kw):
        rec = {"id": rid, "created": runner.now_iso(), "status": "done", "saved": saved, "prompt": "p",
               "with": {"cost_usd": 0.01}, "without": {"cost_usd": 0.02}, "lesson_ids": ["L-1"], "_procs": {"x": object()}}
        rec.update(kw)
        return rec

    def test_a_saved_run_is_private_and_round_trips(self):
        self.store.save(self.run_rec())
        f = self.tmp / "runs" / "r_0123abcd.json"
        self.assertEqual(stat.S_IMODE(f.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(f.parent.stat().st_mode), 0o700)
        self.assertNotIn("_procs", f.read_text())                                # internals are never written
        fresh = runner.RunStore(self.tmp / "runs")
        self.assertEqual(fresh.get("r_0123abcd")["prompt"], "p")

    def test_an_unsaved_run_never_touches_the_disk(self):
        self.store.save(self.run_rec("r_aaaaaaaa", saved=False))
        self.assertFalse((self.tmp / "runs").exists())
        self.assertEqual(self.store.get("r_aaaaaaaa")["prompt"], "p")
        self.assertEqual([r["id"] for r in self.store.list()], ["r_aaaaaaaa"])
        self.assertFalse(runner.RunStore(self.tmp / "runs").list())

    def test_list_is_newest_first_with_a_summary(self):
        self.store.save(self.run_rec("r_00000001", created="2026-01-01T00:00:00Z", prompt="old " * 100))
        self.store.save(self.run_rec("r_00000002", created="2026-02-01T00:00:00Z"))
        rows = self.store.list()
        self.assertEqual([r["id"] for r in rows], ["r_00000002", "r_00000001"])
        self.assertLessEqual(len(rows[1]["prompt"]), 140)
        self.assertEqual(rows[0]["cost_usd"], 0.03)
        self.assertEqual(rows[0]["lessons"], 1)

    def test_ids_are_validated_so_paths_cannot_escape(self):
        (self.tmp / "secret.json").write_text('{"id": "x"}')
        for bad in ("../secret", "r_../../secret", "r_0123abcd/../x", "", None, "R_0123ABCD", "r_0123abc"):
            self.assertIsNone(self.store.get(bad))
            self.assertFalse(self.store.delete(bad))
        self.assertTrue((self.tmp / "secret.json").exists())

    def test_delete(self):
        self.store.save(self.run_rec())
        self.assertTrue(self.store.delete("r_0123abcd"))
        self.assertFalse((self.tmp / "runs" / "r_0123abcd.json").exists())
        self.assertIsNone(self.store.get("r_0123abcd"))
        self.assertFalse(self.store.delete("r_0123abcd"))

    def test_damaged_files_are_skipped(self):
        (self.tmp / "runs").mkdir()
        (self.tmp / "runs" / "r_deadbeef.json").write_text("{broken")
        (self.tmp / "runs" / "r_cafecafe.json").write_text("[1]")
        self.assertEqual(self.store.list(), [])


class RunnerBase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.stub = make_stub(self.tmp)
        self.log = self.tmp / "calls.log"
        os.environ["STUB_LOG"] = str(self.log)
        os.environ.pop("STUB_MODE", None)
        self.store = runner.RunStore(self.tmp / "runs")
        self.r = runner.Runner(self.store, claude=str(self.stub), timeout=10)

    def tearDown(self):
        os.environ.pop("STUB_LOG", None)
        os.environ.pop("STUB_MODE", None)
        if self.r.active and self.r.active.get("status") == "running":
            self.r.cancel(self.r.active["id"])
            time.sleep(0.3)

    def go(self, prompt="How do I run tests?", **kw):
        rid = self.r.start(prompt, kw.pop("digest", DIGEST), lesson_ids=["L-1"], stack=["node"], **kw)
        end = time.time() + 15
        while time.time() < end:
            run = self.r.view(rid)
            if run["status"] != "running":
                return run
            time.sleep(0.05)
        self.fail("did not finish")

    def calls(self):
        return [json.loads(l) for l in self.log.read_text().splitlines()] if self.log.exists() else []


class RunTests(RunnerBase):
    def test_both_sides_run_and_differ_only_by_the_lessons(self):
        run = self.go()
        self.assertEqual(run["status"], "done")
        self.assertEqual((run["with"]["status"], run["without"]["status"]), ("done", "done"))
        self.assertTrue(run["with"]["text"].startswith("WITH:"))
        self.assertTrue(run["without"]["text"].startswith("WITHOUT:"))
        with_call = [c for c in self.calls() if "--append-system-prompt" in c["args"]][0]
        without_call = [c for c in self.calls() if "--append-system-prompt" not in c["args"]][0]
        self.assertEqual(with_call["args"][with_call["args"].index("--append-system-prompt") + 1], DIGEST)
        strip = lambda args: [x for i, x in enumerate(args) if x != "--append-system-prompt" and (i == 0 or args[i - 1] != "--append-system-prompt")]
        self.assertEqual(strip(with_call["args"]), strip(without_call["args"]))      # nothing else differs
        self.assertEqual(with_call["prompt"], without_call["prompt"])
        self.assertEqual(with_call["prompt"], "How do I run tests?")

    def test_the_real_harness_is_off_for_both_and_the_folder_is_a_throwaway(self):
        os.environ["HARNESS_ENABLED"] = "1"
        try:
            run = self.go()
        finally:
            os.environ.pop("HARNESS_ENABLED", None)
        for c in self.calls():
            self.assertEqual(c["harness_kill"], "1")
            self.assertEqual(c["harness_other"], [])
            self.assertTrue(Path(c["cwd"]).name.startswith("harness-dash-"))
            self.assertFalse(Path(c["cwd"]).exists())                            # removed afterwards
        self.assertNotEqual(self.calls()[0]["cwd"], self.calls()[1]["cwd"])

    def test_numbers_are_captured_and_costs_add_up(self):
        run = self.go()
        self.assertEqual(run["with"]["cost_usd"], 0.0123)
        self.assertEqual(run["without"]["tokens"], {"input": 40, "output": 30})
        self.assertEqual(run["with"]["turns"], 1)
        self.assertIsNotNone(run["with"]["duration_s"])
        self.assertEqual(runner.summary(self.store.get(run["id"]))["cost_usd"], 0.0224)

    def test_it_runs_both_at_the_same_time(self):
        os.environ["STUB_MODE"] = "slow"
        began = time.time()
        rid = self.r.start("p", DIGEST)
        time.sleep(1.0)
        self.assertEqual(len(self.calls()), 2)                                   # both already started
        self.r.cancel(rid)
        self.assertLess(time.time() - began, 10)

    def test_saved_runs_persist_and_unsaved_do_not(self):
        saved = self.go(save=True)
        unsaved = self.go(save=False)
        self.assertTrue((self.tmp / "runs" / (saved["id"] + ".json")).exists())
        self.assertFalse((self.tmp / "runs" / (unsaved["id"] + ".json")).exists())

    def test_a_failing_claude_is_reported_not_hidden(self):
        os.environ["STUB_MODE"] = "error"
        run = self.go()
        for side in ("with", "without"):
            self.assertEqual(run[side]["status"], "error")
            self.assertIn("boom", run[side]["error"])
            self.assertEqual(run[side]["returncode"], 1)

    def test_an_api_error_inside_a_zero_exit_is_still_an_error(self):
        os.environ["STUB_MODE"] = "apierror"
        run = self.go()
        self.assertEqual(run["with"]["status"], "error")
        self.assertIn("credit balance", run["with"]["error"])

    def test_garbage_output_is_kept_as_the_answer(self):
        os.environ["STUB_MODE"] = "garbage"
        run = self.go()
        self.assertEqual(run["with"]["status"], "done")
        self.assertIn("not json", run["with"]["text"])

    def test_a_timeout_kills_the_run(self):
        os.environ["STUB_MODE"] = "slow"
        self.r.timeout = 1
        began = time.time()
        run = self.go()
        self.assertEqual(run["with"]["status"], "timeout")
        self.assertIn("1 seconds", run["with"]["error"])
        self.assertLess(time.time() - began, 12)

    def test_cancel(self):
        os.environ["STUB_MODE"] = "slow"
        rid = self.r.start("p", DIGEST)
        time.sleep(0.8)
        self.assertTrue(self.r.cancel(rid))
        end = time.time() + 10
        while self.r.view(rid)["status"] == "running" and time.time() < end:
            time.sleep(0.05)
        run = self.r.view(rid)
        self.assertEqual(run["status"], "cancelled")
        self.assertEqual(run["with"]["status"], "cancelled")
        self.assertFalse(self.r.cancel(rid))                                     # nothing left to cancel
        self.assertFalse(self.r.cancel("r_00000000"))

    def test_only_one_comparison_at_a_time(self):
        os.environ["STUB_MODE"] = "slow"
        rid = self.r.start("p", DIGEST)
        with self.assertRaises(RuntimeError):
            self.r.start("another", DIGEST)
        self.r.cancel(rid)

    def test_a_missing_executable_is_reported_per_side(self):
        r = runner.Runner(self.store, claude=str(self.tmp / "nope"), timeout=5)
        with self.assertRaises(RuntimeError):
            r.start("p", DIGEST)


class ValidationTests(RunnerBase):
    def bad(self, **kw):
        args = dict(prompt="p", digest=DIGEST)
        args.update(kw)
        with self.assertRaises(ValueError):
            self.r.start(args.pop("prompt"), args.pop("digest"), **args)

    def test_inputs_are_checked(self):
        self.bad(prompt="")
        self.bad(prompt="   ")
        self.bad(prompt="x" * (runner.MAX_PROMPT + 1))
        self.bad(digest="")
        self.bad(model="bad model; rm -rf /")
        self.bad(model="x" * 80)
        self.bad(budget=0)
        self.bad(budget=99)
        self.bad(budget="free")

    def test_good_model_names(self):
        for m in ("sonnet", "claude-sonnet-5-5", "opus[1m]", "claude-3.5:beta"):
            self.assertTrue(runner.MODEL_OK.match(m), m)

    def test_nothing_started_means_nothing_ran(self):
        self.bad(prompt="")
        self.assertEqual(self.calls(), [])

    def test_rating(self):
        run = self.go()
        for good in ("with", "without", "same", None):
            self.assertTrue(self.r.rate(run["id"], good, "note"))
        with self.assertRaises(ValueError):
            self.r.rate(run["id"], "maybe")
        self.assertFalse(self.r.rate("r_00000000", "with"))
        self.r.rate(run["id"], "with", "x" * 5000)
        self.assertEqual(len(self.store.get(run["id"])["note"]), 1000)


if __name__ == "__main__":
    unittest.main()
