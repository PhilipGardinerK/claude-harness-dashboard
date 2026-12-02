import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");

/** A demo harness store, written by the same Python helper the bridge tests use (one source of truth). */
export function makeDemoHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dash-home-"));
  const py = `import sys; sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "bridge", "tests"))}); import helpers; helpers.write_demo(sys.argv[1])`;
  execFileSync("python3", ["-B", "-c", py, dir], { env: process.env });
  return dir;
}

const STUB_FILE = path.join(import.meta.dirname, "stub-claude.cjs");

export function makeStub(dir: string): string {
  const p = path.join(dir, "claude");
  fs.copyFileSync(STUB_FILE, p);
  fs.chmodSync(p, 0o755);
  return p;
}

/** {path: "size:mtime"} for every file under a folder: used to prove something wrote nothing. */
export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const st = fs.statSync(p);
        out[p] = `${st.size}:${st.mtimeMs}`;
      }
    }
  };
  walk(dir);
  return out;
}

export type TestEnv = { home: string; runs: string; tmp: string; stub: string; log: string; cleanup: () => void };

/** Point the dashboard at a demo store, a stub claude and a scratch runs folder for one test file. */
export function setupEnv(): TestEnv {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dash-test-"));
  const home = makeDemoHome();
  const runs = path.join(tmp, "runs");
  const stub = makeStub(tmp);
  const log = path.join(tmp, "stub.log");
  Object.assign(process.env, { HARNESS_HOME: home, DASHBOARD_RUNS_DIR: runs, DASHBOARD_CLAUDE: stub, STUB_LOG: log, DASHBOARD_TIMEOUT_S: "20" });
  delete process.env.STUB_MODE;
  return {
    home, runs, tmp, stub, log,
    cleanup: () => {
      for (const k of ["HARNESS_HOME", "DASHBOARD_RUNS_DIR", "DASHBOARD_CLAUDE", "STUB_LOG", "STUB_MODE", "DASHBOARD_TIMEOUT_S"]) delete process.env[k];
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    },
  };
}

export function stubCalls(log: string): { args: string[]; prompt: string; cwd: string; harness_kill: string | null; harness_other: string[]; arm: string | null; turn?: number }[] {
  return fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
