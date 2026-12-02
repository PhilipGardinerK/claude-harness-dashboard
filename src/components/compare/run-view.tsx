"use client";

import { Copy, Download, Loader2, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { DiffText } from "@/components/compare/diff-text";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { diffMarks, tokenize } from "@/lib/diff";
import { runToMarkdown } from "@/lib/export-markdown";
import { money } from "@/lib/format";
import type { Rating, Run, RunSide } from "@/lib/types";

function StatusBadge({ status }: { status: RunSide["status"] }) {
  if (status === "done") return <Badge className="bg-good text-good-foreground" variant="secondary">done</Badge>;
  if (status === "running" || status === "pending") {
    return (
      <Badge variant="outline">
        <Loader2 className="animate-spin" /> running
      </Badge>
    );
  }
  return <Badge variant="destructive">{status}</Badge>;
}

function SidePanel({ title, rec, tokens, marks, tone, highlight }: { title: string; rec: RunSide; tokens: ReturnType<typeof tokenize>; marks: boolean[] | null; tone: "add" | "del"; highlight: boolean }) {
  const waiting = rec.status === "running" || rec.status === "pending";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {title} <StatusBadge status={rec.status} />
        </CardTitle>
        <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
          {rec.duration_s != null && <span>⏱ {rec.duration_s} s</span>}
          <span>{money(rec.cost_usd)}</span>
          {rec.turns != null && <span>{rec.turns} turn(s)</span>}
          {rec.tokens && (
            <span>
              {rec.tokens.input ?? 0} in / {rec.tokens.output ?? 0} out tokens
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {rec.error && (
          <Alert variant="destructive">
            <AlertDescription>{rec.error}</AlertDescription>
          </Alert>
        )}
        {waiting ? <p className="text-sm text-muted-foreground">Waiting for the answer…</p> : <DiffText tokens={tokens} marks={highlight ? marks : null} tone={tone} />}
        {rec.text && (
          <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(rec.text).then(() => toast.success("Copied"), () => toast.error("Could not copy"))}>
            <Copy /> Copy
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function RunView({ run, onRate, onDelete }: { run: Run; onRate: (rating: Rating, note: string) => void; onDelete: () => void }) {
  const [highlight, setHighlight] = useState(true);
  const [note, setNote] = useState(run.note ?? "");
  const tw = useMemo(() => tokenize(run.with.text), [run.with.text]);
  const to = useMemo(() => tokenize(run.without.text), [run.without.text]);
  const marks = useMemo(() => (run.status === "running" ? null : diffMarks(tw, to)), [run.status, tw, to]);
  const finished = run.status !== "running";

  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([runToMarkdown(run)], { type: "text/markdown" }));
    a.download = `harness-test-${run.id}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="space-y-4">
      <Card size="sm">
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle>Result</CardTitle>
            <div className="flex items-center gap-2">
              <Switch id="highlight" checked={highlight} onCheckedChange={setHighlight} />
              <Label htmlFor="highlight">Highlight differences</Label>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Prompt: {run.prompt}</p>
          {(run.trial_ids ?? []).length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-sm">
              Tried before approval (the real harness does not load these yet):
              {(run.trial_ids ?? []).map((id) => (
                <Badge key={id} variant="secondary" className="bg-warn font-mono text-warn-foreground">{id}</Badge>
              ))}
            </div>
          )}
          {run.lesson_ids.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-sm">
              Lessons added to “with harness”:
              {run.lesson_ids.map((id) => (
                <Badge key={id} variant="outline" className="font-mono">{id}</Badge>
              ))}
            </div>
          )}
        </CardHeader>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <SidePanel title="With harness" rec={run.with} tokens={tw} marks={marks && marks[0]} tone="add" highlight={highlight} />
        <SidePanel title="Without harness" rec={run.without} tokens={to} marks={marks && marks[1]} tone="del" highlight={highlight} />
      </div>

      {finished && (
        <Card>
          <CardHeader>
            <CardTitle>Which was better?</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {([["with", "With harness"], ["same", "About the same"], ["without", "Without harness"]] as [Rating, string][]).map(([v, label]) => (
                <Button key={v} variant={run.rating === v ? "default" : "outline"} onClick={() => onRate(v, note)}>
                  {label}
                </Button>
              ))}
              <Input className="min-w-56 flex-1" placeholder="Optional note (what was different? was it right?)" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <p className="rounded-md border-l-4 border-primary bg-muted/50 px-3 py-2 text-sm">
              One run each is an anecdote, not evidence: answers vary from run to run. Run the same prompt a few times before concluding the lessons help.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={download}>
                <Download /> Download as Markdown
              </Button>
              {run.saved ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="outline" className="text-destructive">
                      <Trash2 /> Delete this run
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this saved run?</AlertDialogTitle>
                      <AlertDialogDescription>It removes the prompt and both answers from your disk. This cannot be undone.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep it</AlertDialogCancel>
                      <AlertDialogAction onClick={onDelete}>Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : (
                <span className="text-sm text-muted-foreground">not saved to disk</span>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
