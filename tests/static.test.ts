import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./helpers";

const SRC = path.join(ROOT, "src");
const files: string[] = [];
(function walk(d: string) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|css)$/.test(e.name)) files.push(p);
  }
})(SRC);
const read = (f: string) => fs.readFileSync(f, "utf8");
const code = files.filter((f) => /\.(ts|tsx)$/.test(f));
const ours = code.filter((f) => !f.includes(`${path.sep}components${path.sep}ui${path.sep}`)); // generated shadcn files excluded

describe("source hygiene", () => {
  it("never inserts text as HTML or evaluates strings (lesson text and model output are untrusted)", () => {
    for (const f of code) {
      const text = read(f);
      for (const banned of ["dangerouslySetInnerHTML", "innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function"]) {
        expect(text.includes(banned), `${path.relative(ROOT, f)} uses ${banned}`).toBe(false);
      }
    }
  });
  it("loads nothing from outside, and calls only its own API", () => {
    for (const f of files) {
      const text = read(f).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(/https?:\/\/(?!127\.0\.0\.1|localhost)/.test(text.replace(/["']https?:\/\/127\.0\.0\.1[^"']*["']/g, "")), path.relative(ROOT, f)).toBe(false);
    }
    expect(read(path.join(SRC, "app", "globals.css"))).not.toMatch(/@import\s+url|url\(\s*["']?https?:/);
    expect(read(path.join(SRC, "app", "layout.tsx"))).not.toContain("next/font/google"); // would fetch fonts at build time
  });
  it("sends the token in a header, never in a URL", () => {
    expect(read(path.join(SRC, "components", "dashboard-provider.tsx"))).toContain('"X-Dashboard-Token"');
    for (const f of ours) expect(read(f), path.relative(ROOT, f)).not.toMatch(/[?&]token=/);
  });
  it("makes every API route run its work behind the guard", () => {
    const routes = code.filter((f) => f.endsWith(`${path.sep}route.ts`));
    expect(routes.length).toBeGreaterThanOrEqual(11);
    for (const f of routes) {
      const text = read(f);
      expect(text, path.relative(ROOT, f)).toContain("handle(");
      expect(text, path.relative(ROOT, f)).toContain('dynamic = "force-dynamic"');
    }
  });
  it("makes every route that changes state ask for the token", () => {
    for (const f of code.filter((f) => f.endsWith(`${path.sep}route.ts`))) {
      const text = read(f);
      for (const m of ["POST", "DELETE"]) {
        if (new RegExp(`export async function ${m}\\(`).test(text)) {
          const body = text.slice(text.indexOf(`export async function ${m}(`));
          expect(body.slice(0, 400), `${path.relative(ROOT, f)} ${m}`).toContain("write: true");
        }
      }
    }
  });
  it("lets only five things change the harness, each from one route, and nothing that removes or overrides", () => {
    const route = (...p: string[]) => path.join("src", "app", "api", "lessons", ...p, "route.ts");
    const callers = (cmd: string) => code.filter((f) => new RegExp(`runBridge\\(\\s*["']${cmd}["']`).test(read(f))).map((f) => path.relative(ROOT, f));
    expect(callers("propose")).toEqual([route("propose")]);
    expect(callers("edit")).toEqual([route("[id]", "edit")]);
    expect(callers("approve")).toEqual([route("[id]", "approve")]);
    expect(callers("stack")).toEqual([path.join("src", "app", "api", "projects", "[id]", "tags", "route.ts")]);
    expect(callers("reject")).toEqual([route("[id]", "reject")]);
    // nothing can remove, bulk-propose or forget, and nothing can approve a contradiction anyway
    const bridgeFiles = [path.join(ROOT, "bridge", "bridge.py"), path.join(ROOT, "bridge", "bridge_cli.py")];
    for (const f of [...code, ...bridgeFiles]) {
      expect(read(f), path.relative(ROOT, f)).not.toMatch(/learnings\.(remove|propose_many|forget)\b|keep_both/);
    }
    const bridgePy = read(bridgeFiles[0]);
    for (const fn of ["propose", "edit", "approve", "reject", "set_extra_tags"]) expect(bridgePy.match(new RegExp(`learnings\\.${fn}\\(`, "g")), fn).toHaveLength(1);
    expect(bridgePy).not.toMatch(/write_json_atomic|write_text|open\([^)]*["']w/);
  });
  it("keeps the bridge itself free of direct file writes: it only ever calls the harness", () => {
    for (const f of [path.join(SRC, "lib", "bridge.ts"), path.join(ROOT, "bridge", "bridge_cli.py")]) {
      expect(read(f), f).not.toMatch(/writeFile|appendFile|unlink|rmSync|\bopen\([^)]*["']w|\.write_text|os\.remove|shutil\.rmtree/);
    }
  });
});
