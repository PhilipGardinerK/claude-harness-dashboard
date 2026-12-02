"use client";

import { Check, Loader2, Pencil, X } from "lucide-react";
import { useState } from "react";
import { ApiError, useApi } from "@/components/dashboard-provider";
import { EditLessonDialog } from "@/components/edit-lesson-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Decision, EditedLesson, Lesson } from "@/lib/types";

type Mode = "approve" | "reject";

/**
 * Edit, approve or reject ONE waiting lesson. Nothing happens until the person confirms, after seeing the full
 * wording. All go through the harness's own functions, so its checks apply: it can refuse (a contradiction,
 * something specific found on a second look, a halted or frozen harness) and then nothing changes. Editing
 * never approves.
 */
export function ReviewActions({
  lesson,
  knownTags,
  onDecided,
  onEdited,
  compact = false,
}: {
  lesson: Lesson;
  knownTags: string[];
  onDecided: (d: Decision) => void;
  onEdited: (l: EditedLesson) => void;
  /** For a table row: Approve as text, Edit and Reject as icons. */
  compact?: boolean;
}) {
  const api = useApi();
  const [mode, setMode] = useState<Mode | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");

  if (lesson.status !== "waiting") return null;

  const close = () => {
    setMode(null);
    setRefusal("");
  };

  const decide = async (what: Mode) => {
    setBusy(true);
    setRefusal("");
    try {
      const d = await api<Decision>(`/api/lessons/${lesson.id}/${what}`, { method: "POST", body: {} });
      setMode(null);
      onDecided(d);
    } catch (e) {
      setRefusal(e instanceof ApiError && e.refused ? e.message : `Could not ${what} it: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation(); // do not also expand the row

  return (
    <div onClick={stop} onKeyDown={stop} className="flex gap-1.5">
      <Button size="sm" variant="outline" onClick={() => setMode("approve")} aria-label={compact ? `Approve ${lesson.id}` : undefined}>
        <Check /> Approve
      </Button>
      {compact ? (
        <>
          <Button size="icon-sm" variant="ghost" title="Edit" aria-label={`Edit ${lesson.id}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Reject" aria-label={`Reject ${lesson.id}`} onClick={() => setMode("reject")}>
            <X />
          </Button>
        </>
      ) : (
        <>
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("reject")}>
            <X /> Reject
          </Button>
        </>
      )}
      {editing && (
        <EditLessonDialog
          lesson={lesson}
          knownTags={knownTags}
          onClose={() => setEditing(false)}
          onSaved={(l) => {
            setEditing(false);
            onEdited(l);
          }}
        />
      )}

      <Dialog open={mode !== null} onOpenChange={(o) => !o && !busy && close()}>
        <DialogContent className="sm:max-w-lg" onClick={stop}>
          <DialogHeader>
            <DialogTitle>{mode === "approve" ? "Approve this lesson?" : "Reject this lesson?"}</DialogTitle>
            <DialogDescription>
              <span className="font-mono">{lesson.id}</span> · {lesson.kind ?? "lesson"}
              {lesson.source === "suggested" ? " · drafted by the model" : ""}
            </DialogDescription>
          </DialogHeader>

          <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">{lesson.statement}</p>
          <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            Tags:
            {lesson.stack.length === 0 ? <span>none (offered in every project)</span> : lesson.stack.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
          </div>

          {mode === "approve" ? (
            <>
              <Alert>
                <AlertDescription>
                  Once approved, the harness may offer this in <strong>your other projects, including other clients’</strong>. Read it once more: it should not name or identify a client,
                  product, system or person.
                </AlertDescription>
              </Alert>
              {lesson.conflicts_with.length > 0 && (
                <p className="rounded-md border border-warn-foreground/30 bg-warn px-3 py-2 text-sm text-warn-foreground">
                  This may contradict {lesson.conflicts_with.join(", ")}. The harness will not approve it while it does; decide which to keep with `harness review` in a terminal.
                </p>
              )}
              {lesson.similar_to.length > 0 && <p className="text-sm text-muted-foreground">Overlaps with {lesson.similar_to.join(", ")}.</p>}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">It leaves the review queue and will not be proposed again in the same words. Nothing else changes.</p>
          )}

          {refusal && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm whitespace-pre-wrap text-destructive">{refusal}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={busy}>
              Cancel
            </Button>
            {mode === "approve" ? (
              <Button onClick={() => decide("approve")} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Check />} Approve lesson
              </Button>
            ) : (
              <Button variant="destructive" onClick={() => decide("reject")} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <X />} Reject lesson
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
