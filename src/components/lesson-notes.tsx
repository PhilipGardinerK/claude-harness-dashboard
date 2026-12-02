import { Badge } from "@/components/ui/badge";
import { decisionText } from "@/lib/format";
import type { Lesson } from "@/lib/types";

/** The flags on a lesson, as badges: what the harness noticed about it, and (if a project is chosen) whether it loads there. */
export function LessonNotes({ lesson: l, decision, showStatus }: { lesson: Lesson; decision?: string | null; showStatus?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      {decision && (
        <Badge variant="secondary" className={decision === "loaded" ? "bg-good text-good-foreground" : "bg-warn text-warn-foreground"}>
          {decisionText(decision)}
        </Badge>
      )}
      {showStatus && l.status === "waiting" && (
        <Badge variant="secondary" className="bg-warn text-warn-foreground">
          waiting
        </Badge>
      )}
      {l.source === "suggested" && <Badge variant="outline">model-drafted</Badge>}
      {l.flags.map((f) => (
        <Badge key={f} variant="secondary" className="bg-warn text-warn-foreground">
          {f}
        </Badge>
      ))}
      {l.conflicts_with.length > 0 && (
        <Badge variant="destructive" className="max-w-56 truncate" title={`May contradict ${l.conflicts_with.join(", ")}`}>
          may contradict {l.conflicts_with.join(", ")}
        </Badge>
      )}
      {l.similar_to.length > 0 && (
        <Badge variant="outline" className="max-w-56 truncate" title={`Overlaps ${l.similar_to.join(", ")}`}>
          overlaps {l.similar_to.join(", ")}
        </Badge>
      )}
      {l.loading && (
        <Badge variant="outline" title={l.loading === "always" ? "You marked it: loads at the start of every session, even in relevant mode" : "You marked it: loads only when a message matches it, in relevant mode"}>
          {l.loading === "always" ? "always loads" : "loads on match"}
        </Badge>
      )}
      {l.off_in.length > 0 && <Badge variant="outline">off in {l.off_in.length} project(s)</Badge>}
    </div>
  );
}
