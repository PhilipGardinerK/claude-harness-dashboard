import { execFile } from "node:child_process";
import { getConfig } from "@/lib/config";

export class BridgeError extends Error {
  constructor(
    message: string,
    /** The harness said no on purpose (not generic, a duplicate, halted...): advice for the user, not a fault. */
    public refused = false,
  ) {
    super(message);
  }
}

type Options = { args?: string[]; stdin?: string };

/**
 * Ask the harness a question. The answers come from the harness's own Python code through a thin script,
 * so the dashboard shows what the harness actually does instead of keeping a second copy of its rules.
 * Arguments go in an array (never a shell). Every command only reads, except four that each act on one
 * lesson through the harness's own function: "propose" (queue it for review), "edit" (reword a waiting one),
 * "approve" and "reject" (decide a waiting one). None of them can remove a lesson, edit an approved one, or
 * approve a contradiction.
 */
export function runBridge<T>(command: string, options: Options = {}): Promise<T> {
  const cfg = getConfig();
  const argv = ["-B", cfg.bridgeScript, command];
  if (cfg.harnessScripts) argv.push("--scripts", cfg.harnessScripts);
  if (cfg.harnessHome) argv.push("--harness-home", cfg.harnessHome);
  argv.push(...(options.args ?? []));

  return new Promise<T>((resolve, reject) => {
    const child = execFile(
      cfg.python,
      argv,
      { timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } },
      (error, stdout, stderr) => {
        let data: unknown;
        try {
          data = JSON.parse(stdout);
        } catch {
          data = undefined;
        }
        const reported = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : "";
        const refused = !!data && typeof data === "object" && (data as { refused?: unknown }).refused === true;
        if (command !== "overview" && reported) return reject(new BridgeError(reported, refused));
        if (error && data === undefined) {
          const why = error.code === "ENOENT" ? `could not run ${cfg.python}` : (stderr || error.message).trim().slice(0, 500);
          return reject(new BridgeError(`the harness bridge failed: ${why}`));
        }
        resolve(data as T);
      },
    );
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(options.stdin ?? "");
  });
}
