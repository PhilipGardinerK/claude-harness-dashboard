"use client";

import { Copy } from "lucide-react";
import { Fragment } from "react";
import { LessonNotes } from "@/components/lesson-notes";
import { ReviewActions } from "@/components/review-actions";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { copyText } from "@/lib/copy";
import type { Decision, EditedLesson, Lesson } from "@/lib/types";

/**
 * One lesson in full, in a panel beside the list (so opening it never moves the list). A waiting lesson has
 * its actions here; an approved one says how to remove it.
 */
export function LessonSheet({
  lesson: l,
  decision,
  knownTags,
  onClose,
  onDecided,
  onEdited,
}: {
  lesson: Lesson | null;
  decision: string | null;
  knownTags: string[];
  onClose: () => void;
  onDecided: (d: Decision) => void;
  onEdited: (e: EditedLesson) => void;
}) {
  const facts: [string, React.ReactNode][] = l
    ? [
        ["Kind", l.kind ?? "—"],
        ...(l.loading ? ([["Loads", l.loading === "always" ? "always (you marked it)" : "only when a message matches (you marked it)"]] as [string, React.ReactNode][]) : []),
        ["Written by", l.source === "suggested" ? "drafted by the model, confirmed by you" : "you"],
        ["Came from a project that was", l.sensitivity_of_origin ?? "unknown"],
        ["Created", l.created ? <TimeAgo iso={l.created} /> : "—"],
        ...(l.status === "approved" ? ([["Approved", l.approved ? <TimeAgo iso={l.approved} /> : "—"]] as [string, React.ReactNode][]) : []),
        ...(l.edited ? ([["Edited", <TimeAgo key="e" iso={l.edited} />]] as [string, React.ReactNode][]) : []),
        ...(l.status === "approved"
          ? ([["Loaded in", l.sessions > 0 ? <>{l.sessions} session{l.sessions === 1 ? "" : "s"}; last <TimeAgo iso={l.last_loaded} /></> : "never yet"]] as [string, React.ReactNode][])
          : []),
        ["Origin project(s)", l.origin_projects.join(", ") || "—"],
      ]
    : [];

  return (
    <Sheet open={l !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        {l && (
          <>
            <SheetHeader className="border-b">
              <SheetTitle className="font-mono text-sm">{l.id}</SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-1.5">
                <Badge variant={l.status === "approved" ? "secondary" : "outline"} className={l.status === "approved" ? "bg-good text-good-foreground" : "bg-warn text-warn-foreground"}>
                  {l.status === "approved" ? "approved" : "waiting for review"}
                </Badge>
                {l.stack.length === 0 ? <span>no tags: offered in every project</span> : l.stack.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-5 p-4">
              <p className="text-base leading-relaxed">{l.statement}</p>

              <LessonNotes lesson={l} decision={decision} />

              {l.status === "waiting" ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Nothing uses this lesson until you approve it. Editing never approves.</p>
                  <ReviewActions lesson={l} knownTags={knownTags} onDecided={onDecided} onEdited={onEdited} />
                </div>
              ) : (
                <div className="space-y-1.5 text-sm">
                  <p className="text-xs text-muted-foreground">An approved lesson cannot be edited. To change or remove it, use a terminal:</p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-xs">harness review remove {l.id}</code>
                    <Button size="icon-sm" variant="outline" aria-label="Copy the remove command" onClick={() => copyText(`harness review remove ${l.id}`)}>
                      <Copy />
                    </Button>
                  </div>
                </div>
              )}

              <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 border-t pt-4 text-sm">
                {facts.map(([k, v]) => (
                  <Fragment key={k}>
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd>{v}</dd>
                  </Fragment>
                ))}
              </dl>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
