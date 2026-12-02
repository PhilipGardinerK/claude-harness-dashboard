import os from "node:os";
import path from "node:path";

/** Settings come from the environment (a .env.local file works; see .env.example). Read on each use. */
export function getConfig() {
  const expand = (p: string) => (p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p);
  const timeout = Number(process.env.DASHBOARD_TIMEOUT_S);
  return {
    /** Folder with the harness's Python scripts (needs harness 0.8.0 or newer). Empty = search the usual places. */
    harnessScripts: expand(process.env.HARNESS_SCRIPTS ?? ""),
    /** Read harness data from here instead of ~/.harness (read-only; for demos and tests). */
    harnessHome: expand(process.env.HARNESS_HOME ?? ""),
    python: process.env.DASHBOARD_PYTHON || "python3",
    /** Path to the claude command. Empty = find it on PATH. */
    claude: expand(process.env.DASHBOARD_CLAUDE ?? ""),
    runsDir: expand(process.env.DASHBOARD_RUNS_DIR || "~/.harness-dashboard/runs"),
    /** Saved conversation tests. Default: next to the saved runs. */
    conversationsDir: expand(process.env.DASHBOARD_CONVERSATIONS_DIR || "") || path.join(path.dirname(expand(process.env.DASHBOARD_RUNS_DIR || "~/.harness-dashboard/runs")), "conversations"),
    timeoutMs: (Number.isFinite(timeout) && timeout > 0 ? timeout : 180) * 1000,
    bridgeScript: process.env.DASHBOARD_BRIDGE || path.join(process.cwd(), "bridge", "bridge_cli.py"),
  };
}
