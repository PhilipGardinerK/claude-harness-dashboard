"use client";

import { Loader2, Save, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { ApiError, useApi } from "@/components/dashboard-provider";
import { CheckStatus, LessonFields, splitTags, useLessonCheck } from "@/components/lesson-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { EditedLesson, Lesson } from "@/lib/types";
import { KINDS, MAX_TAGS, type Kind } from "@/lib/validate";

type Props = { lesson: Lesson; knownTags: string[]; onClose: () => void; onSaved: (l: EditedLesson) => void };

/**
 * Reword, retag or re-kind a lesson that is still waiting. Mount it to open it (so it always starts from the
 * lesson as it is now). It goes to the harness's own edit: the same checks as a new lesson, and the lesson
 * stays waiting, because editing never approves.
 */
export function EditLessonDialog({ lesson, knownTags, onClose, onSaved }: Props) {
  const api = useApi();
  const [text, setText] = useState(lesson.statement);
  const [kind, setKind] = useState<Kind>(KINDS.includes(lesson.kind as Kind) ? (lesson.kind as Kind) : "technique");
  const [tagsText, setTagsText] = useState(lesson.stack.join(", "));
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<{ key: string; message: string } | null>(null);

  const tags = splitTags(tagsText);
  const { key, check, checking } = useLessonCheck({ active: true, text, tagsText, kind, excludeId: lesson.id });
  const problem = refusal?.key === key ? refusal.message : "";
  const unchanged = text.replace(/\s+/g, " ").trim() === lesson.statement && kind === lesson.kind && tags.join(",") === lesson.stack.join(",");
  const canSave = !!check && check.ok && !checking && !saving && !unchanged && tags.length <= MAX_TAGS;

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await api<EditedLesson>(`/api/lessons/${lesson.id}/edit`, { method: "POST", body: { text, stack: tags, kind } }));
    } catch (e) {
      setRefusal({ key, message: e instanceof ApiError && e.refused ? e.message : `Could not save it: ${(e as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Edit this lesson</DialogTitle>
          <DialogDescription>
            <span className="font-mono">{lesson.id}</span> is still waiting for review. <strong>Saving does not approve it</strong>, and the wording is checked again.
          </DialogDescription>
        </DialogHeader>
        <Alert>
          <ShieldAlert />
          <AlertDescription>Keep only the tool, the rule, the symptom and the fix: no client, product, system or people names, URLs, internal paths, secrets or personal data.</AlertDescription>
        </Alert>

        <LessonFields idPrefix="edit" text={text} onText={setText} kind={kind} onKind={setKind} tagsText={tagsText} onTags={setTagsText} knownTags={knownTags} />
        {unchanged ? <p role="status" className="text-sm text-muted-foreground">Nothing changed yet.</p> : <CheckStatus text={text} checking={checking} check={check} problem={problem} />}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!canSave}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
