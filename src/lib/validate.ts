export const LESSON_ID = /^L-\d{8}-\d{3}$/;
export const PROJECT_ID = /^p_[0-9a-f]{6}$/;
export const RUN_ID = /^r_[0-9a-f]{8}$/;
export const CONV_ID = /^c_[0-9a-f]{8}$/;
export const TAG = /^[a-z0-9][a-z0-9.+#-]{0,23}$/;
export const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/;
export const MAX_PROMPT = 20_000;
export const KINDS = ["technique", "convention", "error-fix", "preference"] as const;
export type Kind = (typeof KINDS)[number];
/** The harness keeps at most this much of a lesson (abstract.MAX_LEN) and at most this many tags. */
export const MAX_LESSON = 400;
export const MAX_TAGS = 6;
export const DEFAULT_BUDGET = 0.5;
export const MIN_TURNS = 2;
export const MAX_TURNS = 8;
export const MAX_TURN_CHARS = 4000;

/** An error with the HTTP status to send. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function parseTags(input: unknown): string[] {
  const parts = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : [];
  const out: string[] = [];
  for (const p of parts) {
    const t = String(p).trim().toLowerCase();
    if (TAG.test(t) && !out.includes(t)) out.push(t);
  }
  return out;
}

export function parseLessonIds(input: unknown): string[] {
  const parts = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : [];
  return parts.map(String).filter((x) => LESSON_ID.test(x));
}

/** A lesson id taken from a URL. */
export function parseLessonId(input: unknown): string {
  if (typeof input !== "string" || !LESSON_ID.test(input)) throw new HttpError(400, "that is not a lesson id");
  return input;
}

export function parseProjectId(input: unknown): string {
  const id = typeof input === "string" ? input : "";
  if (id && !PROJECT_ID.test(id)) throw new HttpError(400, "bad project id");
  return id;
}

/** Tags the page wants to set: a typo is an error the person sees, not a tag that is quietly dropped. */
export function parseStrictTags(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : [];
  const out: string[] = [];
  for (const r of raw) {
    const t = String(r).trim().toLowerCase();
    if (!t) continue;
    if (!TAG.test(t)) throw new HttpError(400, `“${t.slice(0, 30)}” is not a valid tag: use short lowercase tool names like node, pnpm or python`);
    if (!out.includes(t)) out.push(t);
  }
  if (out.length > MAX_TAGS) throw new HttpError(400, `use at most ${MAX_TAGS} tags at a time`);
  return out;
}

/**
 * A lesson the page wants to add. Strict on purpose: a typo in a tag is an error the person sees, not a tag
 * that is quietly dropped (parseTags, used for searching, is forgiving).
 */
export function parseLessonInput(body: Record<string, unknown>): { text: string; stack: string[]; kind: Kind } {
  const text = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim() : "";
  if (!text) throw new HttpError(400, "write the lesson first");
  if (text.length > MAX_LESSON) throw new HttpError(400, `a lesson is at most ${MAX_LESSON} characters; this one is ${text.length}`);

  const stack = parseStrictTags(body.stack);

  const kind = body.kind === undefined ? "technique" : body.kind;
  if (!KINDS.includes(kind as Kind)) throw new HttpError(400, `the kind must be one of: ${KINDS.join(", ")}`);
  return { text, stack, kind: kind as Kind };
}

/** The messages of a conversation test. Blank ones are dropped; the rest must be a sensible number of sensible lengths. */
export function parseTurns(input: unknown): string[] {
  if (!Array.isArray(input)) throw new HttpError(400, "give the conversation as a list of messages");
  const turns: string[] = [];
  for (const t of input) {
    if (typeof t !== "string") throw new HttpError(400, "every message must be text");
    if (t.trim()) turns.push(t.trim());
  }
  if (turns.length < MIN_TURNS) throw new HttpError(400, `a conversation needs at least ${MIN_TURNS} messages (use One prompt for a single question)`);
  if (turns.length > MAX_TURNS) throw new HttpError(400, `a conversation test is at most ${MAX_TURNS} messages`);
  if (turns.some((t) => t.length > MAX_TURN_CHARS)) throw new HttpError(400, `a message is at most ${MAX_TURN_CHARS} characters`);
  if (turns.reduce((n, t) => n + t.length, 0) > MAX_PROMPT) throw new HttpError(400, `the whole conversation is at most ${MAX_PROMPT} characters`);
  return turns;
}
