#!/usr/bin/env node
// Start the Harness Dashboard: install if needed, build if the source changed, pick a free port, open the browser.
//   ./dashboard                 production server on http://127.0.0.1:8765 (next port if busy)
//   ./dashboard --port 9000     another port
//   ./dashboard --no-open       do not open a browser window
//   ./dashboard --dev           development server with hot reload
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(ROOT);
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
if (flag("--help") || flag("-h")) {
  console.log("Usage: ./dashboard [--port N] [--no-open] [--dev]\n\nStarts the Harness Dashboard on 127.0.0.1 (this machine only). Ctrl-C stops it.\nSettings (harness location, claude path, ...) are read from .env.local; see .env.example.");
  process.exit(0);
}
if (Number(process.versions.node.split(".")[0]) < 20) {
  console.error(`The dashboard needs Node 20 or newer (this is ${process.versions.node}).`);
  process.exit(1);
}

const run = (cmd, argv) => spawnSync(cmd, argv, { stdio: "inherit", cwd: ROOT }).status === 0;
const newest = (dir) => {
  let t = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
};

if (!fs.existsSync(path.join(ROOT, "node_modules", "next"))) {
  console.log("First run: installing dependencies (this takes a minute)…");
  if (!run("npm", ["install"])) process.exit(1);
}
const dev = flag("--dev");
if (!dev) {
  const stamp = path.join(ROOT, ".next", "BUILD_ID");
  const built = fs.existsSync(stamp) ? fs.statSync(stamp).mtimeMs : 0;
  const changed = Math.max(newest(path.join(ROOT, "src")), ...["package.json", "next.config.ts", "tsconfig.json"].map((f) => fs.statSync(path.join(ROOT, f)).mtimeMs));
  if (changed > built) {
    console.log("Building the dashboard…");
    if (!run("npm", ["run", "build"])) process.exit(1);
  }
}

const free = (port) =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });
let port = Number(value("--port", process.env.PORT || 8765));
for (let i = 0; i < 20 && !(await free(port)); i++) port++;
const url = `http://127.0.0.1:${port}/`;

// Tell the user up front if the harness cannot be found (the page explains it too).
const env = { ...process.env };
if (fs.existsSync(".env.local")) {
  for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#") && m[2] && !(m[1] in env)) env[m[1]] = m[2];
  }
}
const probe = spawnSync(env.DASHBOARD_PYTHON || "python3", ["-B", "bridge/bridge_cli.py", "overview", ...(env.HARNESS_SCRIPTS ? ["--scripts", env.HARNESS_SCRIPTS] : []), ...(env.HARNESS_HOME ? ["--harness-home", env.HARNESS_HOME] : [])], { encoding: "utf8" });
try {
  const ov = JSON.parse(probe.stdout);
  console.log(ov.ok ? `Harness ${ov.harness_version}, reading ${ov.data_dir} (read-only)${ov.note ? "; " + ov.note : ""}` : `WARNING: ${ov.error}\n  Set HARNESS_SCRIPTS in .env.local (see .env.example).`);
} catch {
  console.log("WARNING: could not ask the harness for its status (is python3 installed?).");
}

const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, dev ? "dev" : "start", "-H", "127.0.0.1", "-p", String(port)], { stdio: ["ignore", "inherit", "inherit"], cwd: ROOT });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(signal ? 0 : (code ?? 0)));

for (let i = 0; i < 120; i++) {
  await new Promise((r) => setTimeout(r, 250));
  try {
    if ((await fetch(url)).status === 200) break;
  } catch {
    /* not up yet */
  }
}
console.log(`\nHarness Dashboard is running at ${url}\nPress Ctrl-C to stop.`);
if (!flag("--no-open")) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  spawn(opener, process.platform === "win32" ? ["/c", "start", url] : [url], { stdio: "ignore", detached: true }).unref();
}
