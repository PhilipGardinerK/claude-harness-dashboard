"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { decisionText } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Preview } from "@/lib/types";

/** Which approved lessons the harness would load here, with a tick to leave any of them out of the test. */
export function LessonPicker({
  preview,
  onToggle,
  onToggleTrial,
}: {
  preview: Preview | null;
  onToggle: (id: string, include: boolean) => void;
  onToggleTrial: (id: string, include: boolean) => void;
}) {
  if (!preview) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-3">
      {preview.lessons.length === 0 ? <p className="text-sm text-muted-foreground">No approved lessons yet.</p> : <Approved preview={preview} onToggle={onToggle} />}
      {preview.waiting.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium">Waiting for review: try before you approve</p>
          <p className="text-xs text-muted-foreground">Only for this test. The real harness does not load a lesson until you approve it.</p>
          <ul className="divide-y rounded-md border border-warn-foreground/30 bg-warn/40">
            {preview.waiting.map((w) => (
              <li key={w.id} className="flex items-start gap-2.5 p-2.5">
                <Checkbox id={`try-${w.id}`} className="mt-0.5" checked={w.included} onCheckedChange={(c) => onToggleTrial(w.id, c === true)} />
                <Label htmlFor={`try-${w.id}`} className="block min-w-0 flex-1 cursor-pointer font-normal">
                  <span className="block text-sm leading-snug">{w.statement}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {w.id} · {w.included ? "will be added as a trial" : "not added"}
                  </span>
                </Label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Approved({ preview, onToggle }: { preview: Preview; onToggle: (id: string, include: boolean) => void }) {
  return (
    <ul className="divide-y rounded-md border">
      {preview.lessons.map((l) => {
        const pickable = l.decision === "loaded";
        return (
          <li key={l.id} className={cn("flex items-start gap-2.5 p-2.5", !pickable && "opacity-55")}>
            <Checkbox id={`pick-${l.id}`} className="mt-0.5" checked={l.included} disabled={!pickable} onCheckedChange={(c) => onToggle(l.id, c === true)} />
            <Label htmlFor={`pick-${l.id}`} className="block min-w-0 flex-1 cursor-pointer font-normal">
              <span className="block text-sm leading-snug">{l.statement}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {l.id} · {l.included ? "will be added" : pickable ? "left out by you" : decisionText(l.decision)}
              </span>
            </Label>
          </li>
        );
      })}
    </ul>
  );
}
