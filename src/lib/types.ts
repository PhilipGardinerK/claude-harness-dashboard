// Shapes returned by the Python bridge (bridge/bridge_cli.py) and by our own API routes.

export type StateName = "normal" | "frozen" | "halted";
export type HarnessState = { name: StateName; scope: string; reason: string };

export type Overview =
  | {
      ok: true;
      harness_version: string;
      scripts: string;
      note: string;
      data_dir: string;
      state: HarnessState;
      approved: number;
      waiting: number;
      rejected: number;
      projects: number;
      deny_terms: number | null;
      sessions_with_lessons: number;
      last_loaded: { ts: string | null; ids: string[] } | null;
    }
  | { ok: false; error: string };

export type Lesson = {
  id: string;
  status: "approved" | "waiting";
  statement: string;
  kind: string | null;
  stack: string[];
  source: string;
  sensitivity_of_origin: string | null;
  origin_projects: string[];
  created: string | null;
  approved: string | null;
  edited: string | null;
  conflicts_with: string[];
  similar_to: string[];
  sessions: number;
  last_loaded: string | null;
  flags: string[];
  off_in: string[];
  /** Your mark from the terminal (harness lessons always|match): null is the harness's own choice. */
  loading: "always" | "match" | null;
};

export type Project = {
  id: string;
  sensitivity: string | null;
  stack: string[];
  lessons_off: number;
  would_load: number;
  covered_by_hashes: boolean;
};

export type PreviewLesson = {
  id: string;
  statement: string;
  stack: string[];
  decision: string;
  included: boolean;
  excluded_by_you: boolean;
};

/** A lesson still waiting for review. It can be tried in a test, but the real harness never loads it. */
export type WaitingLesson = { id: string; statement: string; stack: string[]; kind: string | null; included: boolean };

export type Preview = {
  stack: string[];
  project_id: string | null;
  digest: string;
  lessons: PreviewLesson[];
  waiting: WaitingLesson[];
  count: number;
  tokens_estimate: number;
};

export type Injection = { ts: string; project?: string; session?: string; ids: string[]; skipped?: Record<string, number> };
export type AuditEntry = { ts: string; event: string; [key: string]: string | number | boolean };
export type Activity = { injections: Injection[]; audit: AuditEntry[] };

export type SkillInfo = { name: string; command: string; description: string; when: string; argument: string };
export type CommandInfo = { name: string; command: string; summary: string; examples: string[] };
export type SkillsInfo = { skills: SkillInfo[]; commands: CommandInfo[] };

export type PromptWarning = { kind: string; match: string };

/** What the harness's own checks say about a lesson that has not been saved yet. */
export type LessonCheck = { ok: true; statement: string; tags: string[]; notes: string[] } | { ok: false; message: string };
export type EditedLesson = { id: string; status: "waiting"; statement: string; stack: string[]; kind: string; notes: string[] };
export type Decision = { id: string; status: "approved" | "rejected"; statement?: string; stack?: string[] };
export type ProposedLesson = { id: string; statement: string; stack: string[]; kind: string; notes: string[] };

export type SideStatus = "pending" | "running" | "done" | "error" | "timeout" | "cancelled";
export type RunSide = {
  status: SideStatus;
  text: string;
  error: string;
  duration_s: number | null;
  cost_usd: number | null;
  turns: number | null;
  tokens: { input: number | null; output: number | null } | null;
  returncode: number | null;
};
export type Rating = "with" | "without" | "same";
export type Run = {
  id: string;
  created: string;
  status: "running" | "done" | "cancelled";
  saved: boolean;
  prompt: string;
  model: string;
  budget_usd: number;
  digest: string;
  lesson_ids: string[];
  /** Lessons that were still waiting for review but were added to this test on purpose. Absent on older runs. */
  trial_ids?: string[];
  stack: string[];
  project_id: string | null;
  with: RunSide;
  without: RunSide;
  rating: Rating | null;
  note: string;
};
export type RunSummary = {
  id: string;
  created: string;
  status: string;
  prompt: string;
  rating: Rating | null;
  lessons: number;
  saved: boolean;
  cost_usd: number | null;
};

/** One message and its answer in a conversation test. Costs are for this turn alone. */
export type TurnStat = {
  text: string;
  duration_s: number | null;
  cost_usd: number | null;
  cumulative_cost_usd: number | null;
  output_tokens: number | null;
  input_tokens: number | null;
  cache_write_tokens: number | null;
  cache_read_tokens: number | null;
};
export type ConvSide = { status: SideStatus; turns: TurnStat[]; error: string; returncode: number | null };
export type Conversation = {
  id: string;
  created: string;
  status: "running" | "done" | "cancelled";
  saved: boolean;
  prompts: string[];
  model: string;
  budget_usd: number;
  digest: string;
  lesson_ids: string[];
  trial_ids: string[];
  stack: string[];
  project_id: string | null;
  with: ConvSide;
  without: ConvSide;
  /** A third run, when asked for: lessons chosen per message (relevant loading, a prototype). Absent otherwise. */
  relevant?: ConvSide;
  relevant_trace?: { core_ids: string[]; added: string[][] };
};
export type ConversationSummary = {
  id: string;
  created: string;
  status: string;
  title: string;
  turns: number;
  saved: boolean;
  with_cost_usd: number | null;
  without_cost_usd: number | null;
  delta_pct: number | null;
};

/** One lesson in a contradiction report. */
export type ConflictSide = { id: string; statement: string; stack: string[]; where: "approved" | "waiting" };
export type ConflictFinding = {
  kind: "contradiction" | "duplicate" | "overlap";
  a: ConflictSide;
  b: ConflictSide;
  /** What a contradiction is about (the tools the two lessons disagree over). */
  tools: string[];
  similarity: number;
  /** A contradiction you chose to keep (`--keep-both`, or `harness conflicts keep`). */
  acknowledged: boolean;
};
/** The harness's own whole-store check: every stored lesson against every other. */
export type ConflictReport = {
  approved: number;
  waiting: number;
  pairs: number;
  findings: ConflictFinding[];
  /** Pairs of approved lessons that contradict and nobody chose to keep: the ones that cost something. */
  live: number;
  ok: boolean;
  limits: string;
};

/** How the limit on how many lessons load treats one set of lessons (a project's, or the untagged ones). */
export type CapacityView = {
  approved: number;
  /** Approved lessons whose tags do not match, so they were never candidates here. */
  mismatch: number;
  loads: number;
  tokens: number;
  budget: number;
  /** The most lessons that load, or null when no count limit is set (the token budget is then the only limit). */
  item_cap: number | null;
  /** Lessons kept out by each reason (off-here, deny-list, conflict, budget, item-cap). */
  held: Record<string, number>;
  /** The ones the limits dropped: they applied here and did not fit. */
  cut: { id: string; why: string; statement: string }[];
  at_limit: boolean;
};
export type CapacityProject = CapacityView & { project_id: string; stack: string[]; extra_tags: string[] };
export type CapacityReport = {
  approved: number;
  item_cap: number | null;
  budget: number;
  universal: CapacityView;
  projects: CapacityProject[];
  /** Approved lessons whose tags no project has, so they can never load anywhere. */
  never_load: { id: string; stack: string[]; statement: string }[];
  loading: "always" | "relevant";
};
