"use client";

import { AlertTriangle, Check, Copy, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useApi } from "@/components/dashboard-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { groupFindings, percent } from "@/lib/conflicts";
import { copyText } from "@/lib/copy";
import type { ConflictFinding, ConflictReport } from "@/lib/types";

type State = { status: "checking" } | { status: "done"; report: ConflictReport } | { status: "error"; message: string };

function Cmd({ text }: { text: string }) {
  return (
    <button
      type="button"
      onClick={() => copyText(text)}
      title="Click to copy"
      aria-label={`Copy ${text}`}
      className="group inline-flex max-w-full items-center gap-1.5 rounded bg-muted px-1.5 py-0.5 text-left font-mono text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="break-all">{text}</span>
      <Copy aria-hidden className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  );
}

function Pair({ f, onOpen, label, fixes }: { f: ConflictFinding; onOpen: (id: string) => void; label: string; fixes?: ReactNode }) {
  return (
    <li className="space-y-1.5 rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      {[f.a, f.b].map((side) => (
        <div key={side.id} className="flex items-start gap-2 text-sm">
          <button type="button" onClick={() => onOpen(side.id)} title="Open this lesson" className="shrink-0 rounded font-mono text-xs text-muted-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {side.id}
          </button>
          <span className="min-w-0 flex-1">{side.statement}</span>
          {side.where === "waiting" && (
            <Badge variant="secondary" className="bg-warn text-warn-foreground">
              waiting
            </Badge>
          )}
        </div>
      ))}
      {fixes && <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-muted-foreground">{fixes}</div>}
    </li>
  );
}

function Section({ title, count, advice, children }: { title: string; count: number; advice?: string; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">
        {title} ({count})
      </h3>
      {advice && <p className="text-xs text-muted-foreground">{advice}</p>}
      <ul className="space-y-2">{children}</ul>
    </section>
  );
}

/**
 * "Do any of my lessons contradict each other?" The check is the harness's own (the same one `harness conflicts` and
 * `harness doctor` run); this only shows it. It runs on its own when the lessons change, and the button says at a
 * glance whether anything needs attention. Read-only: fixing a pair is done in the terminal, and the commands to do
 * it are one click away.
 */
export function ConflictsDialog({ refreshKey, onOpenLesson }: { refreshKey: string; onOpenLesson: (id: string) => void }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [again, setAgain] = useState(0);
  // A result belongs to the exact lessons (and press of "Check again") it was worked out for; anything else is stale.
  const key = `${refreshKey}#${again}`;
  const [result, setResult] = useState<{ key: string; state: Exclude<State, { status: "checking" }> } | null>(null);
  const state: State = result?.key === key ? result.state : { status: "checking" };

  // Check when the page opens, and again whenever the lessons change (approve, edit, add).
  useEffect(() => {
    let cancelled = false;
    api<ConflictReport>("/api/conflicts")
      .then((report) => !cancelled && setResult({ key, state: { status: "done", report } }))
      .catch((e: Error) => !cancelled && setResult({ key, state: { status: "error", message: e.message } }));
    return () => {
      cancelled = true;
    };
  }, [api, key]);

  const report = state.status === "done" ? state.report : null;
  const g = report ? groupFindings(report) : null;
  const needsLook = g ? g.waiting.length + g.duplicates.length > 0 : false;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" title="Check that no two lessons contradict each other">
          {state.status === "checking" ? <Loader2 className="animate-spin" /> : report && !report.ok ? <AlertTriangle /> : <Check />}
          Contradictions
          {report && (
            <Badge variant="secondary" className={report.ok ? "bg-good text-good-foreground" : "bg-destructive/15 text-destructive"}>
              {report.ok ? "none" : `${report.live} found`}
            </Badge>
          )}
          {state.status === "error" && <Badge variant="outline">unavailable</Badge>}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Do any lessons contradict each other?</DialogTitle>
          <DialogDescription>
            {report ? `Checked ${report.approved} approved and ${report.waiting} waiting lessons (${report.pairs} pairs). This is the harness’s own check, the same as \`harness conflicts\` and \`harness doctor\`.` : "Comparing every lesson with every other."}
          </DialogDescription>
        </DialogHeader>

        {state.status === "checking" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking…
          </p>
        )}
        {state.status === "error" && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm whitespace-pre-wrap text-destructive">
            {state.message}
          </p>
        )}

        {report && g && (
          <div className="space-y-5">
            <p
              role="status"
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium ${report.ok ? "border-good-foreground/30 bg-good text-good-foreground" : "border-destructive/40 bg-destructive/10 text-destructive"}`}
            >
              {report.ok ? <Check className="size-4 shrink-0" /> : <AlertTriangle className="size-4 shrink-0" />}
              {report.ok
                ? needsLook
                  ? "No approved lessons contradict each other. Some things below are worth a look."
                  : "No lessons contradict each other."
                : `${report.live} pair${report.live === 1 ? "" : "s"} of approved lessons contradict each other.`}
            </p>

            <Section
              title="Approved lessons that contradict each other"
              count={g.live.length}
              advice="Only one of each pair is loaded into a session: the one with more specific tags, then the more helpful, then the newer. Remove one, or keep both on purpose."
            >
              {g.live.map((f) => (
                <Pair
                  key={`${f.a.id}-${f.b.id}`}
                  f={f}
                  onOpen={(id) => {
                    setOpen(false);
                    onOpenLesson(id);
                  }}
                  label={`They disagree about ${f.tools.join(", ")}`}
                  fixes={
                    <>
                      Fix in a terminal: <Cmd text={`harness review remove ${f.a.id}`} /> or <Cmd text={`harness review remove ${f.b.id}`} /> or, to keep both, <Cmd text={`harness conflicts keep ${f.a.id} ${f.b.id}`} />
                    </>
                  }
                />
              ))}
            </Section>

            <Section title="Waiting lessons that contradict another" count={g.waiting.length} advice="Approving the waiting one is refused until you resolve it: reject it, edit it, remove the other, or approve it with --keep-both. You can do the first two from the Waiting tab.">
              {g.waiting.map((f) => (
                <Pair
                  key={`${f.a.id}-${f.b.id}`}
                  f={f}
                  onOpen={(id) => {
                    setOpen(false);
                    onOpenLesson(id);
                  }}
                  label={`They disagree about ${f.tools.join(", ")}`}
                />
              ))}
            </Section>

            <Section title="Contradictions you chose to keep" count={g.kept.length}>
              {g.kept.map((f) => (
                <Pair
                  key={`${f.a.id}-${f.b.id}`}
                  f={f}
                  onOpen={(id) => {
                    setOpen(false);
                    onOpenLesson(id);
                  }}
                  label={`Kept on purpose: they disagree about ${f.tools.join(", ")}`}
                />
              ))}
            </Section>

            <Section title="Near-duplicates" count={g.duplicates.length} advice="These say almost the same thing, so they use the token budget twice. Remove or reject one.">
              {g.duplicates.map((f) => (
                <Pair
                  key={`${f.a.id}-${f.b.id}`}
                  f={f}
                  onOpen={(id) => {
                    setOpen(false);
                    onOpenLesson(id);
                  }}
                  label={percent(f.similarity)}
                />
              ))}
            </Section>

            <Section title="Overlaps" count={g.overlaps.length} advice="Close, not the same. Worth a look: merge them, or make what differs clear.">
              {g.overlaps.map((f) => (
                <Pair
                  key={`${f.a.id}-${f.b.id}`}
                  f={f}
                  onOpen={(id) => {
                    setOpen(false);
                    onOpenLesson(id);
                  }}
                  label={percent(f.similarity)}
                />
              ))}
            </Section>

            <p className="text-xs text-muted-foreground">{report.limits}</p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setAgain((n) => n + 1)} disabled={state.status === "checking"}>
            <RefreshCw className={state.status === "checking" ? "animate-spin" : ""} /> Check again
          </Button>
          <Button onClick={() => setOpen(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
