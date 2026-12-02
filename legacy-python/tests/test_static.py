import re
import shutil
import subprocess
import unittest

from helpers import ROOT

STATIC = ROOT / "static"


class StaticTests(unittest.TestCase):
    def read(self, name):
        return (STATIC / name).read_text(encoding="utf-8")

    def test_the_files_exist(self):
        for name in ("index.html", "app.js", "style.css"):
            self.assertTrue((STATIC / name).is_file(), name)

    def test_the_page_has_no_inline_script_or_style_and_a_token_slot(self):
        html = self.read("index.html")
        self.assertIn('content="__TOKEN__"', html)
        self.assertEqual(re.findall(r"<script(?![^>]*\bsrc=)", html), [])         # only external scripts
        self.assertNotRegex(html, r"\sstyle\s*=")
        self.assertNotRegex(html, r"\son[a-z]+\s*=")                              # no onclick= handlers
        for tab in ("overview", "lessons", "compare", "activity", "skills"):
            self.assertIn('data-tab="%s"' % tab, html)

    def test_nothing_is_loaded_from_outside(self):
        for name in ("index.html", "style.css"):
            text = self.read(name)
            self.assertNotRegex(text, r"https?://", name)
            self.assertNotIn("@import", text)
        self.assertNotRegex(self.read("style.css"), r"url\(")
        js = self.read("app.js")
        calls = re.findall(r"api\(\s*([^,)]+)", js)
        self.assertTrue(calls)
        for call in calls:
            self.assertNotRegex(call, r"https?:", call)
        self.assertEqual(re.findall(r"fetch\(([^)]*)\)", js), ["path, init"])         # the one fetch goes through api()
        self.assertNotRegex(js, r"https?://")

    def test_dynamic_text_is_never_inserted_as_html(self):
        js = self.read("app.js")
        for banned in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function", "setAttribute(\"style\"",
                       "setTimeout(\"", "setInterval(\""):
            self.assertNotIn(banned, js, banned)

    def test_the_token_goes_in_a_header_never_a_url(self):
        js = self.read("app.js")
        self.assertIn('"X-Dashboard-Token"', js)
        self.assertNotRegex(js, r"[?&]token=")

    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_the_script_parses(self):
        r = subprocess.run(["node", "--check", str(STATIC / "app.js")], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)


if __name__ == "__main__":
    unittest.main()
