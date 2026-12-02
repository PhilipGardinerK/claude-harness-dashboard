"use client";

import { Loader2, Play, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConversationView } from "@/components/compare/conversation-view";
import { LessonPicker } from "@/components/compare/lesson-picker";
import { RunView } from "@/components/compare/run-view";
import { SetupSection } from "@/components/compare/setup-section";
import { TurnsEditor } from "@/components/compare/turns-editor";
import { useApi } from "@/components/dashboard-provider";
import { TimeAgo } from "@/components/time-ago";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { signedPct } from "@/lib/conversation-stats";
import { runBlocker } from "@/lib/run-blocker";
import type { Conversation, ConversationSummary, Preview, Project, PromptWarning, Rating, Run, RunSummary } from "@/lib/types";
import { MIN_TURNS } from "@/lib/validate";

const STARTERS = [
  "I have a pnpm workspace with several packages. How do I run only one package's tests, and what should I check before committing?",
  "Set up a GitHub Actions job that installs dependencies and runs the tests for a Node project. Show the YAML.",
  "My Python tests pass locally but fail in CI. List the first five things you would check.",
  "Write a short checklist for reviewing a pull request that changes database migrations.",
];

type Mode = "single" | "conversation";
type Props = {
  projects: Project[];
  initialRuns: RunSummary[];
  initialConvs?: ConversationSummary[];
  initialMode?: Mode;
  halted: boolean;
  haltedReason: string;
  claude: string | null;
  initialTry?: string[];
};

export function CompareWorkbench({ projects, initialRuns, initialConvs = [], initialMode = "single", halted, haltedReason, claude, initialTry = [] }: Props) {
  const api = useApi();
  const first = projects.find((p) => p.would_load > 0) ?? projects[0];

  const [prompt, setPrompt] = useState("");
  const [projectId, setProjectId] = useState(first?.id ?? "none");
  const [stackText, setStackText] = useState(first?.stack.join(", ") ?? "");
  const [exclude, setExclude] = useState<string[]>([]);
  const [trial, setTrial] = useState<string[]>(initialTry); // waiting lessons to try before they are approved
  const [model, setModel] = useState("");
  const [budget, setBudget] = useState("0.50");
  const [save, setSave] = useState(true);
  const [tryRelevant, setTryRelevant] = useState(false); // a third run with relevant loading (a prototype)
  const [preview, setPreview] = useState<Preview | null>(null);
  const [warnings, setWarnings] = useState<PromptWarning[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>(initialRuns);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [lessonsOpen, setLessonsOpen] = useState(initialTry.length > 0); // opened for you when you arrive to try a lesson
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<string[]>(["", ""]);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [convs, setConvs] = useState<ConversationSummary[]>(initialConvs);
  const [starting, setStarting] = useState(false);
  const [starterKey, setStarterKey] = useState(0);

  const runRunning = run?.status === "running";
  const convRunning = conv?.status === "running";
  const running = mode === "single" ? runRunning : convRunning;
  const filledTurns = turns.filter((t) => t.trim()).length;
  const promptText = mode === "single" ? prompt : turns.join("\n");
  const excludeKey = exclude.join(",");
  const trialKey = trial.join(",");

  // What the harness would inject for this project or stack.
  useEffect(() => {
    let cancelled = false;
    const qs = `stack=${encodeURIComponent(stackText.replace(/\s+/g, ""))}&project=${projectId === "none" ? "" : projectId}&exclude=${encodeURIComponent(excludeKey)}&include=${encodeURIComponent(trialKey)}`;
    api<Preview>(`/api/preview?${qs}`)
      .then((p) => !cancelled && setPreview(p))
      .catch((e: Error) => {
        if (!cancelled) {
          setPreview(null);
          toast.error(e.message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, projectId, stackText, excludeKey, trialKey]);

  // Advice, not a block: is something in the prompt that should not be pasted anywhere?
  useEffect(() => {
    if (!promptText.trim()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api<{ warnings: PromptWarning[] }>("/api/check-prompt", { method: "POST", body: { prompt: promptText } })
        .then((r) => !cancelled && setWarnings(r.warnings))
        .catch(() => !cancelled && setWarnings([]));
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, promptText]);

  const refreshRuns = useCallback(async () => setRuns((await api<{ runs: RunSummary[] }>("/api/runs")).runs), [api]);
  const refreshConvs = useCallback(async () => setConvs((await api<{ conversations: ConversationSummary[] }>("/api/conversations")).conversations), [api]);

  // Coming back to the page: show the latest run rather than an empty box.
  useEffect(() => {
    if (initialRuns.length === 0) return;
    api<Run>(`/api/runs/${initialRuns[0].id}`)
      .then(setRun)
      .catch(() => undefined);
  }, [api, initialRuns]);
  useEffect(() => {
    if (initialConvs.length === 0) return;
    api<Conversation>(`/api/conversations/${initialConvs[0].id}`)
      .then(setConv)
      .catch(() => undefined);
  }, [api, initialConvs]);

  // While a comparison runs, ask for its progress.
  const runId = run?.id;
  useEffect(() => {
    if (!runRunning || !runId) return;
    const timer = setInterval(() => {
      api<Run>(`/api/runs/${runId}`)
        .then((r) => {
          setRun(r);
          if (r.status !== "running") void refreshRuns();
        })
        .catch((e: Error) => toast.error(e.message));
    }, 1500);
    return () => clearInterval(timer);
  }, [api, runRunning, runId, refreshRuns]);

  // While a conversation runs, ask for its progress (the answers arrive message by message).
  const convId = conv?.id;
  useEffect(() => {
    if (!convRunning || !convId) return;
    const timer = setInterval(() => {
      api<Conversation>(`/api/conversations/${convId}`)
        .then((c) => {
          setConv(c);
          if (c.status !== "running") void refreshConvs();
        })
        .catch((e: Error) => toast.error(e.message));
    }, 1500);
    return () => clearInterval(timer);
  }, [api, convRunning, convId, refreshConvs]);

  // On a narrow screen the results sit below the setup, so bring them into view when a run starts.
  const showResults = () => {
    if (window.matchMedia("(max-width: 1023px)").matches) results.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const start = async () => {
    setStarting(true);
    try {
      if (mode === "conversation") {
        const { id } = await api<{ id: string }>("/api/conversations", {
          method: "POST",
          body: {
            prompts: turns,
            project_id: projectId === "none" ? "" : projectId,
            stack: stackText.split(",").map((s) => s.trim()).filter(Boolean),
            exclude,
            include: trial,
            relevant: tryRelevant,
            model,
            budget: Number(budget),
            save,
          },
        });
        setConv(await api<Conversation>(`/api/conversations/${id}`));
        showResults();
        return;
      }
      const { id } = await api<{ id: string }>("/api/runs", {
        method: "POST",
        body: {
          prompt,
          project_id: projectId === "none" ? "" : projectId,
          stack: stackText.split(",").map((s) => s.trim()).filter(Boolean),
          exclude,
          include: trial,
          model,
          budget: Number(budget),
          save,
        },
      });
      setRun(await api<Run>(`/api/runs/${id}`));
      showResults();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const cancel = async () => {
    const target = mode === "conversation" ? conv : run;
    if (!target) return;
    try {
      await api(`/api/${mode === "conversation" ? "conversations" : "runs"}/${target.id}/cancel`, { method: "POST", body: {} });
      toast("Cancelling…");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const openConv = async (id: string) => {
    try {
      setConv(await api<Conversation>(`/api/conversations/${id}`));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const removeConv = async () => {
    if (!conv) return;
    try {
      await api(`/api/conversations/${conv.id}`, { method: "DELETE" });
      setConv(null);
      await refreshConvs();
      toast.success("Deleted");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const open = async (id: string) => {
    try {
      setRun(await api<Run>(`/api/runs/${id}`));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const rate = async (rating: Rating, note: string) => {
    if (!run) return;
    try {
      await api(`/api/runs/${run.id}/rate`, { method: "POST", body: { rating, note } });
      setRun({ ...run, rating, note });
      await refreshRuns();
      toast.success("Saved your verdict");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const remove = async () => {
    if (!run) return;
    try {
      await api(`/api/runs/${run.id}`, { method: "DELETE" });
      setRun(null);
      await refreshRuns();
      toast.success("Deleted");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const warningAlerts = promptText.trim()
    ? warnings.map((w) => (
                <Alert key={`${w.kind}-${w.match}`}>
                  <AlertDescription>
                    Your prompt contains {w.kind === "deny-list" ? "a deny-listed name" : `what looks like ${w.kind === "secret" ? "a secret" : `an ${w.kind}`}`} (“{w.match}”). The prompt goes to the
                    model and is saved with the run unless you turn off “Save this run”. Consider removing it.
                  </AlertDescription>
                </Alert>
              ))
    : null;

  const blocker = runBlocker({
    halted,
    claude,
    running,
    starting,
    prompt: mode === "single" ? prompt : filledTurns >= MIN_TURNS ? "ready" : "",
    preview,
    conversation: mode === "conversation",
  });
  const canRun = blocker === null && !running && !starting;

  const lessonCount = preview?.count ?? null;
  const trialCount = preview?.waiting.filter((w) => w.included).length ?? 0;
  const lessonSummary =
    preview === null ? "Loading…" : lessonCount === 0 ? "No lessons would load" : `${lessonCount} lesson${lessonCount === 1 ? "" : "s"} · about ${preview.tokens_estimate} tokens${trialCount ? ` · ${trialCount} on trial` : ""}`;
  const callCount = (mode === "conversation" ? Math.max(filledTurns, 1) : 1) * (mode === "conversation" && tryRelevant ? 3 : 2);
  const capText = `$${(Number(budget) || 0).toFixed(2)} ${mode === "conversation" ? "per side" : "per run"}`;
  const progress = conv && convRunning && mode === "conversation" ? `with ${conv.with.turns.length}/${conv.prompts.length} · without ${conv.without.turns.length}/${conv.prompts.length}` : null;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(340px,400px)_minmax(0,1fr)]">
      {/* The setup stays on screen while the page scrolls, with Run pinned at its foot. */}
      <section aria-label="Set up the test" className="flex flex-col rounded-xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10 lg:sticky lg:top-4 lg:max-h-[calc(100vh-9rem)]">
        <div className="border-b p-3">
          <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
            <TabsList className="w-full">
              <TabsTrigger value="single">One prompt</TabsTrigger>
              <TabsTrigger value="conversation">A conversation</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div data-setup-scroll className="space-y-3 p-4 lg:flex-1 lg:overflow-y-auto">
          {mode === "conversation" ? (
            <div className="space-y-2">
              <TurnsEditor turns={turns} onChange={setTurns} disabled={convRunning} />
              {warningAlerts}
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="prompt">Prompt</Label>
              <Textarea id="prompt" className="min-h-28" maxLength={20000} placeholder="Ask Claude something a lesson might change the answer to…" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              <Select
                key={starterKey}
                onValueChange={(v) => {
                  setPrompt(STARTERS[Number(v)]);
                  setStarterKey((k) => k + 1);
                }}
              >
                <SelectTrigger className="w-full" aria-label="Insert an example prompt">
                  <SelectValue placeholder="Insert an example prompt…" />
                </SelectTrigger>
                <SelectContent>
                  {STARTERS.map((st, i) => (
                    <SelectItem key={st} value={String(i)}>
                      {st.length > 62 ? `${st.slice(0, 62)}…` : st}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {warningAlerts}
            </div>
          )}

          <SetupSection
            title="Lessons added to “with harness”"
            summary={lessonSummary}
            detail={`${projectId === "none" ? "no project" : projectId} · ${stackText || "no stack"}`}
            warn={preview !== null && lessonCount === 0}
            open={lessonsOpen}
            onOpenChange={setLessonsOpen}
          >
            <p className="text-xs text-muted-foreground">Pick a project, or type stack tags. Untick a lesson to test without it. Lessons still waiting for review can be ticked to try them first.</p>
            <Select
              value={projectId}
              onValueChange={(id) => {
                setProjectId(id);
                setExclude([]);
                const p = projects.find((x) => x.id === id);
                if (p) setStackText(p.stack.join(", "));
              }}
            >
              <SelectTrigger className="w-full" aria-label="Project">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No project (use the stack tags below)</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.id} · {p.stack.join(", ") || "no stack"} · {p.would_load} would load
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label="Stack tags"
              placeholder="node, pnpm"
              value={stackText}
              onChange={(e) => {
                setStackText(e.target.value);
                setExclude([]);
              }}
            />
            <LessonPicker
              preview={preview}
              onToggle={(id, include) => setExclude((cur) => (include ? cur.filter((x) => x !== id) : [...cur, id]))}
              onToggleTrial={(id, include) => setTrial((cur) => (include ? [...new Set([...cur, id])] : cur.filter((x) => x !== id)))}
            />
            {preview?.digest && (
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm" className="px-1">
                    Exactly what gets added (about {preview.tokens_estimate} tokens)
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <pre className="mt-1 max-h-56 overflow-auto rounded-md border bg-muted/40 p-2.5 text-xs whitespace-pre-wrap">{preview.digest}</pre>
                </CollapsibleContent>
              </Collapsible>
            )}
          </SetupSection>

          <SetupSection
            title="Options"
            summary={`${model || "default model"} · cap ${capText} · ${save ? "saved" : "not saved"}${mode === "conversation" && tryRelevant ? " · + relevant run" : ""}`}
            open={optionsOpen}
            onOpenChange={setOptionsOpen}
          >
            <div className="grid grid-cols-[1fr_8rem] gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="model">Model (optional)</Label>
                <Input id="model" placeholder="default model" value={model} onChange={(e) => setModel(e.target.value.trim())} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="budget">{mode === "conversation" ? "Cap per side ($)" : "Cap per run ($)"}</Label>
                <Input id="budget" type="number" min="0.01" max="5" step="0.05" value={budget} onChange={(e) => setBudget(e.target.value)} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="save" checked={save} onCheckedChange={setSave} />
              <Label htmlFor="save" className="font-normal">
                Save this run so I can look back at it
              </Label>
            </div>
            {mode === "conversation" && (
              <div className="space-y-1 border-t pt-2">
                <div className="flex items-center gap-2">
                  <Switch id="relevant" checked={tryRelevant} onCheckedChange={setTryRelevant} />
                  <Label htmlFor="relevant" className="font-normal">
                    Also try relevant loading (a third run)
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground">
                  A prototype: it starts with only your preference and convention lessons and adds the others only to a message that matches them. It costs a third as much again, and chooses its own lessons, so ticking or unticking lessons above does not apply to it.
                </p>
              </div>
            )}
          </SetupSection>

          <Collapsible open={notesOpen} onOpenChange={setNotesOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="px-1 text-muted-foreground">
                {notesOpen ? "Hide" : "How this test works and what it costs"}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <p className="mt-1 rounded-md border-l-4 border-primary bg-muted/50 px-3 py-2 text-xs leading-relaxed">
                {mode === "conversation"
                  ? `Each side is one session: a message is sent only after the previous one is answered, so this is ${callCount} model calls, and the cost grows with every message because earlier ones are re-read. The cap applies to each side’s whole conversation. `
                  : "Runs the prompt twice, at the same time, so this is two model calls. "}
                Both sides are text-only (no tools, no files), in an empty folder, with your normal Claude settings. “With harness” adds the lessons above to the system prompt; the real harness hooks
                are switched off for both, so nothing is written to your harness data. Do not put client material in {mode === "conversation" ? "a message" : "a test prompt"}.
              </p>
            </CollapsibleContent>
          </Collapsible>
        </div>

        {/* Always in reach: pinned to the foot of the panel (and to the foot of the screen on a narrow one). */}
        <div className="sticky bottom-0 z-10 space-y-2 rounded-b-xl border-t bg-card p-3">
          {blocker && (
            <p role="status" className="rounded-md border border-warn-foreground/30 bg-warn px-3 py-1.5 text-xs text-warn-foreground">
              {blocker}
              {halted && haltedReason ? ` (${haltedReason})` : ""}
            </p>
          )}
          <div className="flex items-center gap-2">
            <Button className="flex-1" onClick={start} disabled={!canRun}>
              {running || starting ? <Loader2 className="animate-spin" /> : <Play />} {running ? "Running…" : mode === "conversation" ? "Run conversation" : "Run both"}
            </Button>
            {running && (
              <Button variant="outline" onClick={cancel}>
                <Square /> Cancel
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{progress ?? `${callCount} model calls · cap ${capText}`}</p>
        </div>
      </section>

      <div ref={results} className="min-w-0 scroll-mt-4 space-y-4">
        {mode === "conversation" ? (
          <>
            {conv ? (
              <ConversationView key={conv.id} conv={conv} onDelete={removeConv} />
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>Results appear here</CardTitle>
                  <CardDescription>Run a conversation to see what each message cost with and without the harness, as a running total you can show to others.</CardDescription>
                </CardHeader>
              </Card>
            )}
            <Card>
              <CardHeader>
                <CardTitle>Saved conversations</CardTitle>
              </CardHeader>
              <CardContent>
                {convs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing saved yet.</p>
                ) : (
                  <ul className="divide-y">
                    {convs.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 py-2">
                        <TimeAgo iso={c.created} className="w-24 shrink-0 text-xs text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate text-sm">
                          {c.title} <span className="text-muted-foreground">({c.turns} messages)</span>
                        </span>
                        {c.delta_pct !== null && (
                          <Badge variant="secondary" className={c.delta_pct <= 0 ? "bg-good text-good-foreground" : "bg-warn text-warn-foreground"}>
                            {signedPct(c.delta_pct)} cost
                          </Badge>
                        )}
                        <Button size="sm" variant="outline" onClick={() => openConv(c.id)}>
                          Open
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </>
        ) : (
          <>
            {run ? (
              <RunView key={run.id} run={run} onRate={rate} onDelete={remove} />
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>Results appear here</CardTitle>
                  <CardDescription>Run a prompt to see the answer with and without the harness, side by side, with the differences highlighted.</CardDescription>
                </CardHeader>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Saved runs</CardTitle>
              </CardHeader>
              <CardContent>
                {runs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing saved yet.</p>
                ) : (
                  <ul className="divide-y">
                    {runs.map((r) => (
                      <li key={r.id} className="flex items-center gap-3 py-2">
                        <TimeAgo iso={r.created} className="w-24 shrink-0 text-xs text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate text-sm">{r.prompt}</span>
                        {r.rating && (
                          <Badge variant={r.rating === "with" ? "secondary" : "outline"} className={r.rating === "with" ? "bg-good text-good-foreground" : ""}>
                            {r.rating === "with" ? "with harness better" : r.rating === "without" ? "without better" : "same"}
                          </Badge>
                        )}
                        <Button size="sm" variant="outline" onClick={() => open(r.id)}>
                          Open
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
