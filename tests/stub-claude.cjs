#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- a plain CommonJS script, run as the `claude` command in tests */
// A stand-in for the `claude` command, used by the tests. It answers instantly, writes nothing, and records how
// it was called (STUB_LOG). STUB_MODE picks a failure: slow, error, garbage, apierror (single prompt), and for
// conversations also slow2 (stops answering at message 2) and apierror2 (the spending cap at message 2).
const fs = require("fs");
const args = process.argv.slice(2);
const mode = process.env.STUB_MODE || "";
const withLessons = args.includes("--append-system-prompt");
const arm = process.env.DASHBOARD_ARM || (withLessons ? "with" : "without");   // the dashboard says which run this is
const log = (extra) => {
  if (!process.env.STUB_LOG) return;
  fs.appendFileSync(process.env.STUB_LOG, JSON.stringify(Object.assign({
    args, cwd: process.cwd(), harness_kill: process.env.HARNESS_KILL || null, arm: process.env.DASHBOARD_ARM || null,
    harness_other: Object.keys(process.env).filter((k) => k.startsWith("HARNESS_") && k !== "HARNESS_KILL").sort(),
  }, extra)) + "\n");
};

if (args.includes("--input-format")) {
  // A conversation: stream-json in, stream-json out, one "result" line per message. The cost is reported
  // cumulatively, as the real command does.
  let buf = "";
  let turn = 0;
  let cumulative = 0;
  const price = (u) => u.input_tokens * 3e-6 + u.cache_creation_input_tokens * 3.75e-6 + u.cache_read_input_tokens * 0.3e-6 + u.output_tokens * 15e-6;
  const emit = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
  const answer = (text) => {
    turn += 1;
    log({ prompt: text, turn });
    if (mode === "error") { process.stderr.write("boom: something failed"); process.exit(1); }
    if (mode === "slow" || (mode === "slow2" && turn === 2)) return; // never answers
    if (mode === "apierror2" && turn === 2) {
      emit({ type: "result", subtype: "error_max_budget_usd", is_error: true, result: "spending cap reached" });
      return;
    }
    if (mode === "garbage") { process.stdout.write("this is not json at all\n"); return; }
    emit({ type: "system", subtype: "init", session_id: "s" });
    emit({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "partial" }] } });
    const usage = {
      input_tokens: 2,
      output_tokens: arm === "relevant" ? 70 + turn * 4 : withLessons ? 60 + turn * 4 : 90 + turn * 8,
      cache_creation_input_tokens: turn === 1 ? (arm === "relevant" ? 700 : withLessons ? 1500 : 300) : 120,
      cache_read_input_tokens: turn === 1 ? 600 : 1800 + turn * 300,
    };
    cumulative += price(usage);
    const line = JSON.stringify({
      type: "result", subtype: "success", is_error: false,
      result: (arm === "relevant" ? "RELEVANT" : withLessons ? "WITH" : "WITHOUT") + " answer " + turn + ": " + String(text).slice(0, 24),
      total_cost_usd: cumulative, num_turns: 1, usage,
    }) + "\n";
    const half = Math.floor(line.length / 2); // arrives in two pieces, as a real pipe may deliver it
    process.stdout.write(line.slice(0, half));
    setTimeout(() => process.stdout.write(line.slice(half)), 5);
  };
  process.stdin.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.type === "user") answer(m.message && m.message.content);
    }
  });
  process.stdin.on("end", () => setTimeout(() => process.exit(0), 20));
  return;
}

let prompt = "";
process.stdin.on("data", (d) => (prompt += d));
process.stdin.on("end", () => {
  log({ prompt });
  if (mode === "slow") { setTimeout(() => {}, 30000); return; }
  if (mode === "error") { process.stderr.write("boom: something failed"); process.exit(1); }
  if (mode === "garbage") { console.log("this is not json at all"); return; }
  if (mode === "apierror") { console.log(JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, result: "credit balance too low" })); return; }
  console.log(JSON.stringify({
    type: "result", subtype: "success", is_error: false,
    result: (withLessons ? "WITH: time pnpm --filter app test " : "WITHOUT: pnpm --filter app test ") + "ok",
    total_cost_usd: withLessons ? 0.0123 : 0.0101, num_turns: 1, usage: { input_tokens: withLessons ? 120 : 40, output_tokens: 30 },
  }));
});
