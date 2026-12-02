export function money(v: number | null | undefined): string {
  return typeof v === "number" ? `$${v.toFixed(4)}` : "n/a";
}

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const s = Math.max(0, (now - t) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

const DECISIONS: Record<string, string> = {
  loaded: "loaded",
  stack: "tags do not match this stack",
  "deny-list": "held back: deny-listed term",
  "off-here": "switched off for this project",
  budget: "over the token budget",
  "item-cap": "over the item cap",
};

/** Why the harness did or did not load a lesson, in words. */
export function decisionText(code: string | undefined): string {
  if (!code) return "";
  if (code.startsWith("conflict:")) return `skipped: contradicts ${code.split(":")[1]}`;
  return DECISIONS[code] ?? code;
}
