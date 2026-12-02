// Runs the Python bridge tests with HARNESS_SCRIPTS taken from .env.local (they need a harness checkout).
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const env = { ...process.env };
if (fs.existsSync(".env.local")) {
  for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#") && m[2] && !(m[1] in env)) env[m[1]] = m[2];
  }
}
const r = spawnSync(env.DASHBOARD_PYTHON || "python3", ["-B", "-m", "unittest", "discover", "-s", "bridge/tests", "-t", "bridge/tests"], { stdio: "inherit", env });
process.exit(r.status ?? 1);
