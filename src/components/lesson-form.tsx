"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useApi } from "@/components/dashboard-provider";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { LessonCheck } from "@/lib/types";
import { KINDS, MAX_LESSON, MAX_TAGS, type Kind } from "@/lib/validate";

const KIND_HELP: Record<Kind, string> = {
  technique: "A way of doing something.",
  convention: "How things are usually done.",
  "error-fix": "A symptom and what fixes it.",
  preference: "A taste, not a rule.",
};

/** The harness refuses anything shorter, so do not ask it until the wording is longer. */
export const MIN_CHECK = 12;

export const splitTags = (text: string) => text.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);

/**
 * Ask the harness whether it would accept this wording, a moment after typing stops. Saves nothing. A result
 * belongs to the exact input it was made for: change the input and it is stale, so "checking" is derived
 * rather than set from an effect. `excludeId` checks it as an edit of that waiting lesson.
 */
export function useLessonCheck(o: { active: boolean; text: string; tagsText: string; kind: Kind; excludeId?: string }) {
  const api = useApi();
  const [result, setResult] = useState<{ key: string; check: LessonCheck } | null>(null);
  const key = JSON.stringify([o.text, o.tagsText, o.kind, o.excludeId ?? ""]);
  const check = result?.key === key ? result.check : null;
  const eligible = o.active && o.text.trim().length >= MIN_CHECK;

  useEffect(() => {
    if (!eligible) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api<LessonCheck>("/api/lessons/check", { method: "POST", body: { text: o.text, stack: splitTags(o.tagsText), kind: o.kind, id: o.excludeId } })
        .then((r) => !cancelled && setResult({ key, check: r }))
        .catch((e: Error) => !cancelled && setResult({ key, check: { ok: false, message: e.message } }));
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, eligible, key, o.text, o.tagsText, o.kind, o.excludeId]);

  return { key, check, checking: eligible && check === null, eligible, reset: () => setResult(null) };
}

type FieldsProps = {
  idPrefix: string;
  text: string;
  onText: (v: string) => void;
  kind: Kind;
  onKind: (v: Kind) => void;
  tagsText: string;
  onTags: (v: string) => void;
  knownTags: string[];
};

/** The wording, kind and tags of a lesson. */
export function LessonFields({ idPrefix, text, onText, kind, onKind, tagsText, onTags, knownTags }: FieldsProps) {
  const tags = splitTags(tagsText);
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-text`}>The lesson</Label>
        <Textarea
          id={`${idPrefix}-text`}
          className="min-h-24"
          maxLength={MAX_LESSON}
          placeholder="When a pnpm workspace test run is slow, use pnpm --filter to run one package’s tests."
          value={text}
          onChange={(e) => onText(e.target.value)}
        />
        <p className="text-right text-xs text-muted-foreground">
          {text.length}/{MAX_LESSON}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-kind`}>Kind</Label>
          <Select value={kind} onValueChange={(v) => onKind(v as Kind)}>
            <SelectTrigger id={`${idPrefix}-kind`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {k}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{KIND_HELP[kind]}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-tags`}>Stack tags (at most {MAX_TAGS})</Label>
          <Input id={`${idPrefix}-tags`} placeholder="node, pnpm" value={tagsText} onChange={(e) => onTags(e.target.value)} />
        </div>
      </div>
      {knownTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Tags in use:
          {knownTags.slice(0, 12).map((t) => (
            <button
              key={t}
              type="button"
              disabled={tags.includes(t)}
              onClick={() => onTags(tags.concat(t).join(", "))}
              className="rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-40"
            >
              <Badge variant="outline">{t}</Badge>
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">Tags decide where it is offered. With none, it is offered in every project, so only leave them off for advice that is truly general.</p>
    </>
  );
}

/** What the harness said about the wording, and anything it refused when the button was pressed. */
export function CheckStatus({ text, checking, check, problem }: { text: string; checking: boolean; check: LessonCheck | null; problem: string }) {
  return (
    <div role="status" aria-live="polite" className="min-h-6 text-sm">
      {text.trim().length < MIN_CHECK ? (
        <span className="text-muted-foreground">The harness checks it as you type.</span>
      ) : checking ? (
        <span className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Checking with the harness…
        </span>
      ) : check?.ok ? (
        <div className="space-y-2">
          <p className="font-medium text-good-foreground">Passes the harness’s checks.</p>
          {check.statement !== text.trim() && <p className="text-muted-foreground">It will be saved as: {check.statement}</p>}
          {check.notes.map((n) => (
            <p key={n} className="rounded-md border border-warn-foreground/30 bg-warn px-3 py-2 text-warn-foreground">
              {n}
            </p>
          ))}
          <p className="text-xs text-muted-foreground">These checks catch obvious names and secrets, not everything. Read it once more as if a stranger at another company would see it.</p>
        </div>
      ) : check ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 whitespace-pre-wrap text-destructive">{check.message}</p>
      ) : null}
      {problem && <p className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 whitespace-pre-wrap text-destructive">{problem}</p>}
    </div>
  );
}
