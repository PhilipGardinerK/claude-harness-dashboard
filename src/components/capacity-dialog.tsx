"use client";

import { AlertTriangle, Check, Gauge, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ApiError, useApi } from "@/components/dashboard-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { capacityStatus, heldText, itemShare, tokenShare } from "@/lib/capacity";
import type { CapacityProject, CapacityReport, CapacityView } from "@/lib/types";

type State = { status: "checking" } | { status: "done"; report: CapacityReport } | { status: "error"; message: string };

function Meter({ label, value, share, warn }: { label: string; value: string; share: number; warn: boolean }) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">{value}</span>
      </div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${warn ? "bg-warn-foreground" : "bg-primary"}`} style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
    </div>
  );
}

function View({ v, title, note, children }: { v: CapacityView; title: string; note?: string; children?: ReactNode }) {
  const kept = Object.entries(v.held).filter(([k]) => k !== "item-cap" && k !== "budget");
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <span className="text-sm tabular-nums">
          <b>{v.loads}</b> of {v.approved - v.mismatch} that apply load
        </span>
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {v.item_cap ? (
          <Meter label={`Lessons (limit ${v.item_cap})`} value={`${v.loads} / ${v.item_cap}`} share={itemShare(v)} warn={v.loads >= v.item_cap} />
        ) : (
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span>Lessons (no count limit)</span>
              <span className="tabular-nums">{v.loads}</span>
            </div>
            <p className="text-xs text-muted-foreground">Only the token budget limits how many load.</p>
          </div>
        )}
        <Meter label={`Tokens (budget ${v.budget.toLocaleString("en-US")})`} value={`~${v.tokens.toLocaleString("en-US")}`} share={tokenShare(v)} warn={v.tokens >= v.budget * 0.9} />
      </div>
      {v.cut.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-destructive">{v.cut.length} approved lesson{v.cut.length === 1 ? "" : "s"} cut: they apply here but do not fit, so they never load</p>
          <ul className="space-y-1 text-sm">
            {v.cut.map((c) => (
              <li key={c.id} className="flex gap-2">
                <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.id}</span>
                <span className="min-w-0 flex-1">{c.statement}</span>
                <Badge variant="outline" className="shrink-0">
                  {heldText(c.why)}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
      {v.cut.length === 0 && v.at_limit && <p className="text-xs text-warn-foreground">At the limit: the next lesson you approve will push one out.</p>}
      {(kept.length > 0 || v.mismatch > 0) && (
        <p className="text-xs text-muted-foreground">
          Also kept out: {[...kept.map(([k, n]) => `${n} ${heldText(k)}`), v.mismatch > 0 ? `${v.mismatch} by their tags` : ""].filter(Boolean).join("; ")}.
        </p>
      )}
      {children}
    </section>
  );
}

function TagEditor({ p, onChanged }: { p: CapacityProject; onChanged: () => void }) {
  const api = useApi();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const own = p.stack.filter((t) => !p.extra_tags.includes(t));

  const change = async (action: "add" | "remove", tags: string[]) => {
    setBusy(true);
    setProblem("");
    try {
      await api(`/api/projects/${p.project_id}/tags`, { method: "POST", body: { action, tags } });
      if (action === "add") setText("");
      toast.success(action === "add" ? `Added ${tags.join(", ")} to ${p.project_id}` : `Removed ${tags.join(", ")} from ${p.project_id}`);
      onChanged();
    } catch (e) {
      setProblem(e instanceof ApiError && e.refused ? e.message : `Could not change the tags: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const tags = text.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);

  return (
    <div className="space-y-2 border-t pt-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted-foreground">Tags:</span>
        {own.map((t) => (
          <Badge key={t} variant="outline" title="From the project itself">
            {t}
          </Badge>
        ))}
        {p.extra_tags.map((t) => (
          <Badge key={t} variant="secondary" className="gap-1 pr-1" title="Added by you for this project">
            {t}
            <button type="button" disabled={busy} aria-label={`Remove ${t} from ${p.project_id}`} onClick={() => change("remove", [t])} className="rounded-sm hover:bg-foreground/10">
              <X className="size-3" />
            </button>
          </Badge>
        ))}
        {p.stack.length === 0 && <span className="text-muted-foreground">none</span>}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (tags.length) void change("add", tags);
        }}
      >
        <Input aria-label={`Add tags to ${p.project_id}`} placeholder="Add a tag, such as git or testing" value={text} onChange={(e) => setText(e.target.value)} className="h-8" />
        <Button type="submit" size="sm" variant="outline" disabled={busy || tags.length === 0}>
          <Plus /> Add
        </Button>
      </form>
      {problem && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs whitespace-pre-wrap text-destructive">{problem}</p>}
    </div>
  );
}

/**
 * How many of your lessons actually load, and what the limit drops. The report is the harness's own (the same as
 * `harness doctor` runs); the only thing changed from here is YOUR tags for a project, kept in your personal registry
 * and checked by the harness, so that a lesson tagged with a topic (git, testing) can load where you want it.
 */
export function CapacityDialog({ refreshKey }: { refreshKey: string }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [again, setAgain] = useState(0);
  const key = `${refreshKey}#${again}`;
  const [result, setResult] = useState<{ key: string; state: Exclude<State, { status: "checking" }> } | null>(null);
  const state: State = result?.key === key ? result.state : { status: "checking" };

  useEffect(() => {
    let cancelled = false;
    api<CapacityReport>("/api/capacity")
      .then((report) => !cancelled && setResult({ key, state: { status: "done", report } }))
      .catch((e: Error) => !cancelled && setResult({ key, state: { status: "error", message: e.message } }));
    return () => {
      cancelled = true;
    };
  }, [api, key]);

  const report = state.status === "done" ? state.report : null;
  const verdict = report ? capacityStatus(report) : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" title="How many of your lessons actually load, and what the limit drops">
          {state.status === "checking" ? <Loader2 className="animate-spin" /> : verdict && verdict.status !== "ok" ? <AlertTriangle /> : <Gauge />}
          Capacity
          {verdict && (
            <Badge variant="secondary" className={verdict.status === "cut" ? "bg-destructive/15 text-destructive" : verdict.status === "full" ? "bg-warn text-warn-foreground" : "bg-good text-good-foreground"}>
              {verdict.status === "cut" ? `${verdict.cut} cut` : verdict.status === "full" ? "full" : "ok"}
            </Badge>
          )}
          {state.status === "error" && <Badge variant="outline">unavailable</Badge>}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>How many lessons load?</DialogTitle>
          <DialogDescription>
            {report
              ? `${report.item_cap ? `At most ${report.item_cap} lessons and ${report.budget.toLocaleString("en-US")} tokens` : `There is no limit on how many lessons load; the token budget (${report.budget.toLocaleString("en-US")}) is the only limit.`}${report.item_cap ? " are loaded into a session." : ""} Loading mode: ${report.loading}. The limits are settings (token_budget, and optionally max_inject_items) in ~/.harness/config.json.`
              : "Working out what loads."}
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

        {report && verdict && (
          <div className="space-y-4">
            <p
              role="status"
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium ${verdict.status === "ok" ? "border-good-foreground/30 bg-good text-good-foreground" : verdict.status === "full" ? "border-warn-foreground/30 bg-warn text-warn-foreground" : "border-destructive/40 bg-destructive/10 text-destructive"}`}
            >
              {verdict.status === "ok" ? <Check className="size-4 shrink-0" /> : <AlertTriangle className="size-4 shrink-0" />}
              {verdict.status === "ok"
                ? "Every approved lesson that applies loads."
                : verdict.status === "full"
                  ? "You are at the limit: the next lesson you approve will push one out."
                  : `The limit is dropping approved lessons: up to ${verdict.cut} in one place never load.`}
            </p>

            <View
              v={report.universal}
              title="Lessons with no tags (they load in every project)"
              note={report.projects.length === 0 ? "No project is set up with the harness yet, so this is the whole picture." : "These alone can fill the limit in every project, before any tagged lesson is counted."}
            />

            {report.projects.map((p) => (
              <View key={p.project_id} v={p} title={`Project ${p.project_id}`}>
                <TagEditor p={p} onChanged={() => setAgain((n) => n + 1)} />
              </View>
            ))}

            {report.never_load.length > 0 && (
              <section className="space-y-1.5 rounded-lg border border-warn-foreground/30 p-3">
                <h3 className="text-sm font-medium">{report.never_load.length} approved lesson{report.never_load.length === 1 ? "" : "s"} can never load</h3>
                <p className="text-xs text-muted-foreground">Their tags match no project. Add the tag to a project above, or retag or remove the lesson.</p>
                <ul className="space-y-1 text-sm">
                  {report.never_load.map((n) => (
                    <li key={n.id} className="flex gap-2">
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">{n.id}</span>
                      <span className="min-w-0 flex-1">{n.statement}</span>
                      {n.stack.map((t) => (
                        <Badge key={t} variant="outline">
                          {t}
                        </Badge>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <p className="text-xs text-muted-foreground">
              To get more room: remove or merge lessons you do not need (the Contradictions report and `harness lessons --stale` help), give topic lessons tags and add those tags only to the projects that need them, or raise the settings. More lessons
              means more tokens in every session.
            </p>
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
