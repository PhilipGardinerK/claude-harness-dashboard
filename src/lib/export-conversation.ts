import { chartGeometry, compareConversation, headline, relevantHeadline, signedMoney, signedPct, spreadLabels, SERIES, type Compare } from "@/lib/conversation-stats";
import type { Conversation } from "@/lib/types";

export const CAVEATS = [
  "This is one conversation, run once on each side. Answers and costs vary from run to run, so treat it as an example, not proof.",
  "The lessons are added to the system prompt for this test. The real harness adds them as context at the start of a session instead, so real costs can differ a little.",
  "The lessons cost something too: they are written to the cache on the first message and read back on every message after it. They only save money if the shorter answers and fewer follow-ups outweigh that, which usually takes a longer conversation.",
  "Both sides are text-only (no tools, no files), so lessons about reading files or running commands cannot show their benefit here.",
];

/** Said only when the third run was done: what that run is, and what it is not. */
export const RELEVANT_CAVEAT =
  "Relevant loading is a prototype. It starts with only your preference and convention lessons, then adds the lessons each message matches (by keywords, no model call). Here those lessons are put in front of the message, where the real harness would add them as hook context. Keyword matching misses lessons that share no words with a message, so a cheaper result may also be a less helpful one: read the answers, not just the cost.";

const money = (v: number | null) => (v === null ? "n/a" : `$${v.toFixed(4)}`);
const int = (v: number | null) => (v === null ? "n/a" : v.toLocaleString("en-US"));

function turnRows(c: Conversation, cmp: Compare) {
  return Array.from({ length: cmp.turns }, (_, i) => ({ n: i + 1, w: c.with.turns[i], wo: c.without.turns[i], delta: cmp.per_turn_delta[i] }));
}

/** Longest run of backticks in the text, so the fence around it is always longer. */
const fence = (text: string) => "`".repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((m) => m.length + 1)));
const fenced = (text: string) => `${fence(text)}\n${text}\n${fence(text)}`;

export function conversationToMarkdown(c: Conversation): string {
  const cmp = compareConversation(c);
  const h = headline(cmp);
  const out: string[] = ["# Harness conversation test", ""];
  out.push(`${c.prompts.length} messages · ${c.lesson_ids.length} lessons added to “with harness”${c.model ? ` · model ${c.model}` : ""} · ${c.created}`, "");
  if (h) out.push(`## ${h.title}`, "", `${h.detail} ${h.breakEven}`.trim(), "");
  if (cmp.turns > 0) {
    const rc = cmp.relevant;
    out.push(`| Message | Cost without | Cost with | Difference | Output tokens without | Output tokens with |${rc ? " Cost relevant | Lessons added |" : ""}`, `|---:|---:|---:|---:|---:|---:|${rc ? "---:|---:|" : ""}`);
    for (const r of turnRows(c, cmp)) {
      const extra = rc ? ` ${r.n <= rc.turns ? money(c.relevant!.turns[r.n - 1].cost_usd) : "n/a"} | ${r.n <= rc.turns ? (c.relevant_trace?.added?.[r.n - 1] ?? []).join(", ") || "none" : "n/a"} |` : "";
      out.push(`| ${r.n} | ${money(r.wo.cost_usd)} | ${money(r.w.cost_usd)} | ${signedMoney(r.delta)} | ${int(r.wo.output_tokens)} | ${int(r.w.output_tokens)} |${extra}`);
    }
    out.push(`| **Total** | **${money(cmp.without.cost_usd)}** | **${money(cmp.with.cost_usd)}** | **${signedMoney(cmp.cost_delta_usd)}** (${signedPct(cmp.cost_delta_pct)}) | ${int(cmp.without.output_tokens)} | ${int(cmp.with.output_tokens)} (${signedPct(cmp.output_delta_pct)}) |${rc ? ` **${money(rc.totals.cost_usd)}** | |` : ""}`, "");
    const rh = relevantHeadline(cmp);
    if (rh) out.push(`## ${rh.title}`, "", rh.detail, "", `Always-on lessons at the start: ${(c.relevant_trace?.core_ids ?? []).join(", ") || "none"}.`, "");
  }
  if (c.trial_ids.length) out.push(`**Tried before approval (not live in the real harness):** ${c.trial_ids.join(", ")}`, "");
  out.push("## The conversation", "");
  c.prompts.forEach((p, i) => {
    out.push(`### Message ${i + 1}`, "", "**You**", "", fenced(p), "");
    out.push("**With harness**", "", fenced(c.with.turns[i]?.text ?? "(no answer)"), "");
    out.push("**Without harness**", "", fenced(c.without.turns[i]?.text ?? "(no answer)"), "");
    if (c.relevant) {
      const added = c.relevant_trace?.added?.[i] ?? [];
      out.push(`**Relevant loading** (lessons added to this message: ${added.join(", ") || "none"})`, "", fenced(c.relevant.turns[i]?.text ?? "(no answer)"), "");
    }
  });
  if (c.with.error) out.push(`_With harness stopped: ${c.with.error}_`, "");
  if (c.without.error) out.push(`_Without harness stopped: ${c.without.error}_`, "");
  if (c.relevant?.error) out.push(`_Relevant loading stopped: ${c.relevant.error}_`, "");
  out.push("## Read this first", "", ...[...CAVEATS, ...(c.relevant ? [RELEVANT_CAVEAT] : [])].map((x) => `- ${x}`), "");
  return out.join("\n");
}

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const f1 = (n: number) => n.toFixed(1);

function chartSvg(cmp: Compare): string {
  const g = chartGeometry(cmp);
  if (!g) return "";
  const { plot } = g;
  const line = (pts: { x: number; y: number }[]) => pts.map((p) => `${f1(p.x)},${f1(p.y)}`).join(" ");
  const last = (pts: typeof g.withPts) => pts[pts.length - 1];
  const lw = last(g.withPts);
  const lo = last(g.withoutPts);
  const lr = g.relevantPts ? last(g.relevantPts) : null;
  // every line is named at its end; where ends are close the labels are spread apart and joined by a leader line
  const ends = [{ p: lo, cls: "without", name: SERIES.without }, { p: lw, cls: "with", name: SERIES.with }, ...(lr ? [{ p: lr, cls: "relevant", name: SERIES.relevant }] : [])];
  const labelY = spreadLabels(ends.map((e) => e.p.y + 4), 15, plot.y0 + 4, plot.y1);
  const grid = g.yTicks.map((t) => `<line x1="${plot.x0}" x2="${plot.x1}" y1="${f1(t.y)}" y2="${f1(t.y)}" class="grid"/><text x="${plot.x0 - 8}" y="${f1(t.y + 4)}" text-anchor="end" class="axis">${esc(t.label)}</text>`).join("");
  const xs = g.withPts.map((p) => `<text x="${f1(p.x)}" y="${plot.y1 + 20}" text-anchor="middle" class="axis">${p.turn === 0 ? "start" : p.turn}</text>`).join("");
  const endMarks = ends
    .map(({ p, cls, name }, k) => {
      const leader = Math.abs(labelY[k] - (p.y + 4)) > 2 ? `<line x1="${f1(p.x + 5)}" y1="${f1(p.y)}" x2="${f1(p.x + 11)}" y2="${f1(labelY[k] - 4)}" class="grid"/>` : "";
      return `${leader}<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="4" class="dot ${cls}"/><text x="${f1(p.x + 13)}" y="${f1(labelY[k])}" class="axis">${esc(name)}</text>`;
    })
    .join("");
  const summary = `Running cost after each message. With harness ends at ${money(cmp.with.cost_usd)}, without at ${money(cmp.without.cost_usd)}${cmp.relevant ? `, relevant loading at ${money(cmp.relevant.totals.cost_usd)}` : ""}.`;
  return `<svg viewBox="0 0 ${g.width} ${g.height}" role="img" aria-label="${esc(summary)}">${grid}${xs}
<text x="${(plot.x0 + plot.x1) / 2}" y="${g.height - 4}" text-anchor="middle" class="axis">Message</text>
<polyline points="${line(g.withoutPts)}" class="line without"/><polyline points="${line(g.withPts)}" class="line with"/>${g.relevantPts ? `<polyline points="${line(g.relevantPts)}" class="line relevant"/>` : ""}
${endMarks}</svg>`;
}

const STYLE = `
:root{color-scheme:light dark;--bg:#fcfcfb;--card:#fff;--ink:#0b0b0b;--ink2:#52514e;--line:#e4e3df;--with:#2a78d6;--without:#eb6834;--relevant:#1baf7a;--good:#0a6b43;--warn:#8a5a00}
@media (prefers-color-scheme:dark){:root{--bg:#121211;--card:#1a1a19;--ink:#f0efec;--ink2:#c3c2b7;--line:#33332f;--with:#3987e5;--without:#d95926;--relevant:#199e70;--good:#5bd69b;--warn:#f0b64a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:980px;margin:0 auto;padding:28px 20px 60px}h1{font-size:15px;font-weight:600;color:var(--ink2);margin:0 0 6px}
.hero{font-size:34px;font-weight:700;line-height:1.15;margin:0}.good{color:var(--good)}.warn{color:var(--warn)}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px 20px;margin:18px 0}.muted{color:var(--ink2)}
.stats{display:flex;flex-wrap:wrap;gap:12px 36px;margin-top:14px}.stat b{display:block;font-size:20px}.stat span{font-size:13px;color:var(--ink2)}
svg{width:100%;height:auto;display:block}.grid{stroke:var(--line);stroke-width:1}.axis{fill:var(--ink2);font-size:12px}
.line{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.line.with,.dot.with{stroke:var(--with)}.line.without,.dot.without{stroke:var(--without)}.line.relevant,.dot.relevant{stroke:var(--relevant)}
.dot{stroke-width:2}.dot.with{fill:var(--with)}.dot.without{fill:var(--without)}.dot.relevant{fill:var(--relevant)}.dot{paint-order:stroke}
.legend{display:flex;gap:18px;font-size:13px;color:var(--ink2);margin-bottom:6px}.key{display:inline-block;width:18px;height:0;border-top:2px solid;vertical-align:middle;margin-right:6px}
table{width:100%;border-collapse:collapse;font-size:13.5px;font-variant-numeric:tabular-nums}th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:right}th:first-child,td:first-child{text-align:left}
th{color:var(--ink2);font-weight:500}details{border-top:1px solid var(--line);padding:8px 0}summary{cursor:pointer;font-weight:500}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media(max-width:700px){.cols{grid-template-columns:1fr}}
pre{white-space:pre-wrap;word-wrap:break-word;font:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px;margin:4px 0}
h2{font-size:16px;margin:0 0 10px}h3{font-size:13px;margin:10px 0 2px;color:var(--ink2);font-weight:600}ul{margin:6px 0 0;padding-left:20px}
`;

/** One self-contained page: no scripts, no external requests. Everything from the conversation is escaped. */
export function conversationToHtml(c: Conversation): string {
  const cmp = compareConversation(c);
  const h = headline(cmp);
  const rh = relevantHeadline(cmp);
  const rc = cmp.relevant;
  const rows = turnRows(c, cmp)
    .map(
      (r) =>
        `<tr><td>${r.n}</td><td>${money(r.wo.cost_usd)}</td><td>${money(r.w.cost_usd)}</td><td>${esc(signedMoney(r.delta))}</td><td>${int(r.wo.output_tokens)}</td><td>${int(r.w.output_tokens)}</td><td>${int(r.wo.cache_write_tokens)}</td><td>${int(r.w.cache_write_tokens)}</td><td>${int(r.wo.cache_read_tokens)}</td><td>${int(r.w.cache_read_tokens)}</td>${rc ? `<td>${r.n <= rc.turns ? money(c.relevant!.turns[r.n - 1].cost_usd) : "n/a"}</td><td>${r.n <= rc.turns ? esc((c.relevant_trace?.added?.[r.n - 1] ?? []).join(", ") || "none") : "n/a"}</td>` : ""}</tr>`,
    )
    .join("");
  const transcript = c.prompts
    .map(
      (p, i) => `<details${i === 0 ? " open" : ""}><summary>Message ${i + 1}: ${esc(p.length > 90 ? `${p.slice(0, 90)}…` : p)}</summary>
<h3>You</h3><pre>${esc(p)}</pre>
<div class="cols"><div><h3>With harness</h3><pre>${esc(c.with.turns[i]?.text ?? "(no answer)")}</pre></div><div><h3>Without harness</h3><pre>${esc(c.without.turns[i]?.text ?? "(no answer)")}</pre></div></div>${c.relevant ? `<h3>Relevant loading (lessons added to this message: ${esc((c.relevant_trace?.added?.[i] ?? []).join(", ") || "none")})</h3><pre>${esc(c.relevant.turns[i]?.text ?? "(no answer)")}</pre>` : ""}</details>`,
    )
    .join("\n");
  const stopped = [c.with.error && `With harness stopped: ${c.with.error}`, c.without.error && `Without harness stopped: ${c.without.error}`, c.relevant?.error && `Relevant loading stopped: ${c.relevant.error}`].filter(Boolean) as string[];

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Harness conversation test</title><style>${STYLE}</style></head><body><main>
<h1>Harness conversation test · ${c.prompts.length} messages · ${c.lesson_ids.length} lessons${c.model ? ` · ${esc(c.model)}` : ""}</h1>
${
  h
    ? `<p class="hero ${h.tone === "neutral" ? "" : h.tone}">${esc(h.title)}</p><p class="muted">${esc(`${h.detail} ${h.breakEven}`.trim())}</p>
<div class="stats"><div class="stat"><b>${money(cmp.with.cost_usd)}</b><span>cost with harness</span></div><div class="stat"><b>${money(cmp.without.cost_usd)}</b><span>cost without</span></div>
<div class="stat"><b>${esc(signedPct(cmp.output_delta_pct))}</b><span>output tokens (${int(cmp.with.output_tokens)} vs ${int(cmp.without.output_tokens)})</span></div></div>`
    : `<p class="hero">No finished messages to compare.</p>`
}
${rh ? `<p class="muted"><b>${esc(rh.title)}</b>. ${esc(rh.detail)}</p>` : ""}
${stopped.map((s) => `<p class="warn">${esc(s)}</p>`).join("")}
<div class="card"><h2>Running cost</h2><div class="legend"><span><i class="key" style="border-color:var(--with)"></i>${SERIES.with}</span><span><i class="key" style="border-color:var(--without)"></i>${SERIES.without}</span>${rc ? `<span><i class="key" style="border-color:var(--relevant)"></i>${SERIES.relevant}</span>` : ""}</div>${chartSvg(cmp)}</div>
${
  cmp.turns > 0
    ? `<div class="card"><h2>Each message</h2><table><thead><tr><th>Message</th><th>Cost without</th><th>Cost with</th><th>Difference</th><th>Output without</th><th>Output with</th><th>Cache write without</th><th>Cache write with</th><th>Cache read without</th><th>Cache read with</th>${rc ? "<th>Cost relevant</th><th>Lessons added</th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div>`
    : ""
}
<div class="card"><h2>The conversation</h2>${transcript}</div>
<div class="card"><h2>Read this first</h2><ul>${[...CAVEATS, ...(c.relevant ? [RELEVANT_CAVEAT] : [])].map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
<p class="muted">Created ${esc(c.created)}.</p>
</main></body></html>`;
}
