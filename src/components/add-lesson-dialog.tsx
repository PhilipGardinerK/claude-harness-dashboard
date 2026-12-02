"use client";

import { Check, Copy, FlaskConical, Loader2, Plus, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ApiError, useApi } from "@/components/dashboard-provider";
import { CheckStatus, LessonFields, splitTags, useLessonCheck } from "@/components/lesson-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ProposedLesson } from "@/lib/types";
import { MAX_TAGS, type Kind } from "@/lib/validate";

type Props = { knownTags: string[]; onAdded: (lesson: ProposedLesson) => void };

/**
 * Add a lesson. It goes to the harness's own propose: the same checks as `harness learn`, and the lesson
 * lands in "waiting for review". Nothing here can approve it.
 */
export function AddLessonDialog({ knownTags, onAdded }: Props) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("technique");
  const [tagsText, setTagsText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [refusal, setRefusal] = useState<{ key: string; message: string } | null>(null);
  const [added, setAdded] = useState<ProposedLesson | null>(null);

  const tags = splitTags(tagsText);
  const { key, check, checking, reset: resetCheck } = useLessonCheck({ active: open && !added, text, tagsText, kind });
  const problem = refusal?.key === key ? refusal.message : "";

  const reset = () => {
    setText("");
    setTagsText("");
    setKind("technique");
    resetCheck();
    setRefusal(null);
    setAdded(null);
  };

  const submit = async () => {
    setSubmitting(true);
    try {
      const lesson = await api<ProposedLesson>("/api/lessons/propose", { method: "POST", body: { text, stack: tags, kind } });
      setAdded(lesson);
      onAdded(lesson);
    } catch (e) {
      // The harness saying no is advice to read, not a failure to apologise for.
      setRefusal({ key, message: e instanceof ApiError && e.refused ? e.message : `Could not add it: ${(e as Error).message}` });
    } finally {
      setSubmitting(false);
    }
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied");
    } catch {
      toast.error("Could not copy; select the text instead");
    }
  };

  const canSubmit = !!check && check.ok && !checking && !submitting && tags.length <= MAX_TAGS;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus /> Add a lesson
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {added ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Check className="size-5 text-good-foreground" /> Added, waiting for review
              </DialogTitle>
              <DialogDescription>
                <span className="font-mono">{added.id}</span> is in the review queue. <strong>Nothing uses it yet</strong>: the harness only offers lessons you have approved.
              </DialogDescription>
            </DialogHeader>
            <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">{added.statement}</p>
            {added.notes.length > 0 && (
              <Alert>
                <AlertDescription>
                  {added.notes.map((n) => (
                    <span key={n} className="block">
                      {n}
                    </span>
                  ))}
                  <span className="mt-1 block">Look at this when you review it.</span>
                </AlertDescription>
              </Alert>
            )}
            <div className="space-y-1.5 text-sm">
              <p>Approve it with the Approve button next to it in the Waiting list, or from a terminal:</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-xs">harness review approve {added.id}</code>
                <Button size="sm" variant="outline" onClick={() => copy(`harness review approve ${added.id}`)} aria-label="Copy the approve command">
                  <Copy />
                </Button>
              </div>
              <p className="text-muted-foreground">
                Approving checks it again. To throw it away instead, run <code className="font-mono">harness review reject {added.id}</code>.
              </p>
            </div>
            <DialogFooter className="sm:justify-between">
              <Button variant="outline" onClick={reset}>
                Add another
              </Button>
              <div className="flex gap-2">
                <Button variant="outline" asChild>
                  <Link href={`/compare?try=${added.id}`}>
                    <FlaskConical /> Try it in a test
                  </Link>
                </Button>
                <Button onClick={() => setOpen(false)}>Done</Button>
              </div>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Add a lesson</DialogTitle>
              <DialogDescription>
                A lesson is generic advice the harness may offer in <strong>your other projects, including other clients’</strong>. It goes to the review queue and does nothing until you approve it.
              </DialogDescription>
            </DialogHeader>

            <Alert>
              <ShieldAlert />
              <AlertDescription>
                Write only the tool, the rule, the symptom and the fix. Leave out client, product, system and people names, URLs, hostnames, internal paths, ticket numbers, secrets and any personal
                data.
              </AlertDescription>
            </Alert>

            <LessonFields idPrefix="lesson" text={text} onText={setText} kind={kind} onKind={setKind} tagsText={tagsText} onTags={setTagsText} knownTags={knownTags} />
            <CheckStatus text={text} checking={checking} check={check} problem={problem} />

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button onClick={submit} disabled={!canSubmit}>
                {submitting ? <Loader2 className="animate-spin" /> : <Plus />} Add to review queue
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
