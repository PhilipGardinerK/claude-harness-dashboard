import json
import os
import socket
import unittest

from helpers import DashTest, snapshot

import dashboard

GOOD = {"prompt": "How do I run one package's tests?", "project_id": "p_abc123", "stack": ["node", "pnpm"]}


class PageTests(DashTest):
    def test_the_page_carries_the_token_and_strict_headers(self):
        s, _j, payload, resp = self.req("GET", "/")
        self.assertEqual(s, 200)
        html = payload.decode()
        self.assertIn(self.app.token, html)
        self.assertNotIn("__TOKEN__", html)
        csp = resp.getheader("Content-Security-Policy")
        self.assertIn("default-src 'none'", csp)
        self.assertNotIn("unsafe-inline", csp)
        self.assertNotIn("unsafe-eval", csp)
        self.assertIn("frame-ancestors 'none'", csp)
        self.assertEqual(resp.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(resp.getheader("Cache-Control"), "no-store")

    def test_each_launch_has_its_own_token(self):
        other = dashboard.App(self.harness, self.runs)
        self.assertNotEqual(other.token, self.app.token)
        self.assertGreaterEqual(len(self.app.token), 24)

    def test_only_the_three_static_files_are_served(self):
        for path, ctype in (("/", "text/html"), ("/app.js", "javascript"), ("/style.css", "text/css")):
            s, _j, _p, resp = self.req("GET", path)
            self.assertEqual(s, 200, path)
            self.assertIn(ctype, resp.getheader("Content-Type"))
        for path in ("/static/app.js", "/dashboard.py", "/bridge.py", "/../bridge.py", "/%2e%2e/bridge.py",
                     "/tests/helpers.py", "/index.html", "/favicon.ico", "//etc/passwd"):
            s, _j = self.get(path)
            self.assertEqual(s, 404, path)

    def test_the_server_listens_on_loopback_only(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")


class GuardTests(DashTest):
    def test_a_wrong_host_header_is_refused_even_for_reads(self):
        for host in ("evil.example.com", "evil.example.com:%d" % self.app.port, "127.0.0.1", "127.0.0.1:1", "localhost:1"):
            s, _j = self.get("/api/overview", host=host)
            self.assertEqual(s, 403, host)
        self.assertEqual(self.get("/api/overview", host="localhost:%d" % self.app.port)[0], 200)

    def test_changes_need_the_token(self):
        for token in (False, "", "wrong", self.app.token[:-1], self.app.token + "x"):
            s, j = self.post("/api/runs", GOOD, token=token)
            self.assertEqual(s, 403, repr(token))
        s, _j, _p, _r = self.req("DELETE", "/api/runs/r_00000000", token=False)
        self.assertEqual(s, 403)
        self.assertEqual(self.post("/api/check-prompt", {"prompt": "x"}, token=False)[0], 403)

    def test_a_foreign_origin_is_refused_even_with_the_token(self):
        s, _j = self.post("/api/check-prompt", {"prompt": "x"}, origin="http://evil.example.com")
        self.assertEqual(s, 403)
        s, _j = self.post("/api/check-prompt", {"prompt": "x"}, origin="http://127.0.0.1:%d" % self.app.port)
        self.assertEqual(s, 200)
        self.assertEqual(self.post("/api/check-prompt", {"prompt": "x"})[0], 200)       # no Origin header at all

    def test_bodies_are_checked(self):
        s, j, _p, _r = self.req("POST", "/api/runs", raw=b"{not json")
        self.assertEqual((s, "JSON" in j["error"]), (400, True))
        s, j, _p, _r = self.req("POST", "/api/runs", raw=b"[1, 2]")
        self.assertEqual(s, 400)
        s, j, _p, _r = self.req("POST", "/api/runs", raw=b"x" * 200_000)
        self.assertEqual(s, 400)
        self.assertIn("too large", j["error"])

    def test_unknown_routes_and_methods(self):
        self.assertEqual(self.get("/api/nope")[0], 404)
        self.assertEqual(self.post("/api/nope")[0], 404)
        self.assertEqual(self.get("/api/runs/not-an-id")[0], 404)
        self.assertEqual(self.get("/api/runs/r_00000000")[0], 404)
        s, _j, _p, _r = self.req("DELETE", "/api/overview")
        self.assertEqual(s, 404)

    def test_errors_never_leak_a_traceback(self):
        harness = self.harness

        def boom():
            raise KeyError("secret internals /Users/x")
        harness.lessons = boom
        s, j = self.get("/api/lessons")
        self.assertEqual(s, 500)
        self.assertNotIn("secret", json.dumps(j))
        self.assertNotIn("Traceback", json.dumps(j))


class ReadTests(DashTest):
    def test_overview(self):
        s, j = self.get("/api/overview")
        self.assertEqual(s, 200)
        self.assertEqual((j["approved"], j["waiting"]), (7, 1))
        self.assertEqual(j["dashboard"]["claude"], str(self.stub))
        self.assertEqual(j["dashboard"]["version"], dashboard.VERSION)

    def test_lessons_projects_activity_skills(self):
        self.assertEqual(len(self.get("/api/lessons")[1]["lessons"]), 8)
        self.assertEqual(len(self.get("/api/projects")[1]["projects"]), 2)
        self.assertEqual(len(self.get("/api/activity")[1]["injections"]), 3)
        sk = self.get("/api/skills")[1]
        self.assertTrue(sk["skills"] and sk["commands"])

    def test_preview_parameters(self):
        s, j = self.get("/api/preview?project=p_abc123&stack=node,pnpm")
        self.assertEqual((s, j["count"]), (200, 4))
        s, j = self.get("/api/preview?project=p_abc123&stack=node,pnpm&exclude=L-20261029-001,junk,../x")
        self.assertEqual(j["count"], 3)
        self.assertEqual(self.get("/api/preview?project=bad")[0], 400)
        self.assertEqual(self.get("/api/preview?project=../../etc")[0], 400)
        s, j = self.get("/api/preview?stack=node;rm,%20,PNPM")
        self.assertEqual(s, 200)
        self.assertEqual(j["stack"], ["pnpm"])                                        # invalid tags are dropped

    def test_check_prompt(self):
        s, j = self.post("/api/check-prompt", {"prompt": "Initech and ghp_" + "a" * 36})
        self.assertEqual(s, 200)
        self.assertEqual(sorted(w["kind"] for w in j["warnings"]), ["deny-list", "secret"])
        self.assertEqual(self.post("/api/check-prompt", {"prompt": "fine"})[1], {"warnings": []})


class RunFlowTests(DashTest):
    def start(self, **over):
        body = dict(GOOD)
        body.update(over)
        return self.post("/api/runs", body)

    def test_a_full_comparison(self):
        s, j = self.start()
        self.assertEqual(s, 200)
        run = self.wait_run(j["id"])
        self.assertEqual(run["status"], "done")
        self.assertTrue(run["with"]["text"].startswith("WITH:"))
        self.assertTrue(run["without"]["text"].startswith("WITHOUT:"))
        self.assertEqual(run["lesson_ids"], ["L-20261029-001", "L-20261029-002", "L-20261029-005", "L-20261029-007"])
        self.assertEqual(self.get("/api/runs")[1]["runs"][0]["id"], j["id"])

    def test_the_server_decides_what_is_injected_not_the_page(self):
        s, j = self.start(digest="EVIL INSTRUCTIONS", append_system_prompt="EVIL", lesson_ids=["L-evil"])
        self.wait_run(j["id"])
        for c in self.stub_calls():
            self.assertNotIn("EVIL", json.dumps(c))
        with_call = [c for c in self.stub_calls() if "--append-system-prompt" in c["args"]][0]
        self.assertIn("[L-20261029-001]", with_call["args"][with_call["args"].index("--append-system-prompt") + 1])

    def test_unticked_lessons_are_left_out(self):
        s, j = self.start(exclude=["L-20261029-001", "L-20261029-002"])
        run = self.wait_run(j["id"])
        self.assertEqual(run["lesson_ids"], ["L-20261029-005", "L-20261029-007"])
        with_call = [c for c in self.stub_calls() if "--append-system-prompt" in c["args"]][0]
        digest = with_call["args"][with_call["args"].index("--append-system-prompt") + 1]
        self.assertNotIn("L-20261029-001", digest)

    def test_bad_requests(self):
        for over in ({"prompt": ""}, {"project_id": "nope"}, {"model": "bad model!"}, {"budget": 50}, {"budget": "x"}):
            s, j = self.start(**over)
            self.assertEqual(s, 400, over)
        s, j = self.start(stack=["cobol"], project_id="", exclude=["L-20261029-007"])
        self.assertEqual(s, 400)
        self.assertIn("no lessons to add", j["error"])
        self.assertEqual(self.stub_calls(), [])

    def test_a_halted_harness_switches_the_test_off(self):
        (self.home / "KILL").write_text(json.dumps({"reason": "drill"}))
        s, j = self.start()
        self.assertEqual(s, 409)
        self.assertIn("halted", j["error"])
        self.assertIn("drill", j["error"])
        self.assertEqual(self.stub_calls(), [])
        (self.home / "KILL").unlink()
        (self.home / "FREEZE").write_text("")
        self.assertEqual(self.start()[0], 200)                                       # frozen still injects, so it still works
        self.wait_run(self.get("/api/runs")[1]["runs"][0]["id"])

    def test_a_second_comparison_is_refused_while_one_runs(self):
        os.environ["STUB_MODE"] = "slow"
        s, j = self.start()
        self.assertEqual(s, 200)
        s2, j2 = self.start()
        self.assertEqual(s2, 409)
        self.assertIn("already running", j2["error"])
        self.assertEqual(self.post("/api/runs/%s/cancel" % j["id"])[0], 200)

    def test_cancel_rate_delete(self):
        os.environ["STUB_MODE"] = "slow"
        rid = self.start()[1]["id"]
        self.assertEqual(self.post("/api/runs/%s/cancel" % rid)[0], 200)
        run = self.wait_run(rid)
        self.assertEqual(run["status"], "cancelled")
        self.assertEqual(self.post("/api/runs/%s/cancel" % rid)[0], 404)             # already finished
        self.assertEqual(self.post("/api/runs/%s/rate" % rid, {"rating": "with", "note": "better"})[0], 200)
        self.assertEqual(self.get("/api/runs/" + rid)[1]["rating"], "with")
        self.assertEqual(self.post("/api/runs/%s/rate" % rid, {"rating": "bogus"})[0], 400)
        self.assertEqual(self.post("/api/runs/r_00000000/rate", {"rating": "with"})[0], 404)
        s, _j, _p, _r = self.req("DELETE", "/api/runs/" + rid)
        self.assertEqual(s, 200)
        self.assertEqual(self.get("/api/runs/" + rid)[0], 404)

    def test_runs_can_be_left_unsaved(self):
        rid = self.start(save=False)[1]["id"]
        self.wait_run(rid)
        self.assertFalse(self.runs.exists() and any(self.runs.glob("r_*.json")))
        self.assertEqual(self.get("/api/runs/" + rid)[0], 200)

    def test_failures_come_back_as_data_not_crashes(self):
        os.environ["STUB_MODE"] = "error"
        run = self.wait_run(self.start()[1]["id"])
        self.assertEqual(run["status"], "done")                                      # the batch finished; each side says why not
        self.assertEqual(run["with"]["status"], "error")

    def test_no_claude_means_a_clear_message(self):
        self.app.runner.claude = "/nonexistent/claude"
        s, j = self.start()
        self.assertEqual(s, 409)
        self.assertIn("`claude` command was not found", j["error"])


class NeverWritesToTheHarnessTests(DashTest):
    def test_a_whole_session_leaves_the_harness_data_untouched(self):
        before = snapshot(self.home)
        for path in ("/", "/api/overview", "/api/lessons", "/api/projects", "/api/activity", "/api/skills", "/api/runs",
                     "/api/preview?project=p_abc123&stack=node,pnpm"):
            self.get(path)
        self.post("/api/check-prompt", {"prompt": "Initech"})
        rid = self.post("/api/runs", GOOD)[1]["id"]
        self.wait_run(rid)
        self.post("/api/runs/%s/rate" % rid, {"rating": "with"})
        self.req("DELETE", "/api/runs/" + rid)
        self.assertEqual(snapshot(self.home), before)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()),
                         sorted(["learnings", "inbox", "registry.json", "config.json", "injections.log", "audit.log"]))
        self.assertNotIn(str(self.home), str(self.runs))                             # its own folder is elsewhere


class PortTests(unittest.TestCase):
    def test_a_busy_port_falls_through_to_the_next(self):
        from helpers import HARNESS_SCRIPTS, bridge
        import tempfile
        h = bridge.Harness(scripts_dir=HARNESS_SCRIPTS)
        app1 = dashboard.App(h, tempfile.mkdtemp())
        s1 = dashboard.make_server(app1, port=0)
        busy = s1.server_address[1]
        try:
            app2 = dashboard.App(h, tempfile.mkdtemp())
            s2 = dashboard.make_server(app2, port=busy, tries=5)
            try:
                self.assertNotEqual(app2.port, busy)
                self.assertGreater(app2.port, busy)
            finally:
                s2.server_close()
        finally:
            s1.server_close()

    def test_no_free_port_is_an_error(self):
        from helpers import HARNESS_SCRIPTS, bridge
        import tempfile
        app = dashboard.App(bridge.Harness(scripts_dir=HARNESS_SCRIPTS), tempfile.mkdtemp())
        socks = []
        try:
            probe = socket.socket()
            probe.bind(("127.0.0.1", 0))
            base = probe.getsockname()[1]
            probe.close()
            for p in range(base, base + 2):
                s = socket.socket()
                s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 0)
                try:
                    s.bind(("127.0.0.1", p)); s.listen(1)
                    socks.append(s)
                except OSError:
                    s.close()
            if len(socks) < 2:
                self.skipTest("could not hold two adjacent ports")
            with self.assertRaises(OSError):
                dashboard.make_server(app, port=base, tries=2)
        finally:
            for s in socks:
                s.close()


if __name__ == "__main__":
    unittest.main()
