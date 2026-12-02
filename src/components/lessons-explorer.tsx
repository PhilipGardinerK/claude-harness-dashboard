"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AddLessonDialog } from "@/components/add-lesson-dialog";
import { CapacityDialog } from "@/components/capacity-dialog";
import { ConflictsDialog } from "@/components/conflicts-dialog";
import { useApi } from "@/components/dashboard-provider";
import { LessonNotes } from "@/components/lesson-notes";
import { LessonSheet } from "@/components/lesson-sheet";
import { ReviewActions } from "@/components/review-actions";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { matchesWords } from "@/lib/search";
import type { Decision, EditedLesson, Lesson, Preview, Project } from "@/lib/types";

type Filter = "approved" | "waiting" | "all";
const MAX_TAGS_SHOWN = 3;

/**
 * The lessons, as a fixed workspace: the toolbar and the column headings stay where they are and only the rows
 * scroll, so there is never a long page to scroll back up. Rows are one or two lines; the full lesson, its
 * facts and (for a waiting one) its actions open in a panel beside the list.
 */
export function LessonsExplorer({ lessons, projects }: { lessons: Lesson[]; projects: Project[] }) {
  const api = useApi();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("approved");
  const [projectId, setProjectId] = useState("none");
  const [here, setHere] = useState<Record<string, string> | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const project = projects.find((p) => p.id === projectId);
    if (!project) return;
    let cancelled = false;
    api<Preview>(`/api/preview?project=${project.id}&stack=${encodeURIComponent(project.stack.join(","))}`)
      .then((prev) => {
        if (!cancelled) setHere(Object.fromEntries(prev.lessons.map((r) => [r.id, r.decision])));
      })
      .catch((e: Error) => toast.error(e.message));
    return () => {
      cancelled = true;
    };
  }, [projectId, projects, api]);
  const hereFor = projectId === "none" ? null : here;
  const knownTags = useMemo(() => [...new Set([...lessons.flatMap((l) => l.stack), ...projects.flatMap((p) => p.stack)])].sort(), [lessons, projects]);

  // changes whenever a lesson is added, approved, rejected or edited, so the contradiction check is repeated
  const lessonsKey = useMemo(() => lessons.map((l) => `${l.id}:${l.status}:${l.edited ?? ""}:${l.statement.length}`).join("|"), [lessons]);

  const counts = useMemo(() => {
    const waiting = lessons.filter((l) => l.status === "waiting").length;
    return { approved: lessons.length - waiting, waiting, all: lessons.length };
  }, [lessons]);

  const shown = useMemo(() => {
    const list = lessons.filter((l) => (filter === "all" || l.status === filter) && matchesWords(`${l.statement} ${l.stack.join(" ")} ${l.id} ${l.kind ?? ""}`, q));
    // under "All", the ones waiting for a decision come first
    return filter === "all" ? [...list.filter((l) => l.status === "waiting"), ...list.filter((l) => l.status !== "waiting")] : list;
  }, [lessons, q, filter]);

  const canDecide = shown.some((l) => l.status === "waiting");
  const selected = lessons.find((l) => l.id === selectedId) ?? null; // gone from the list (rejected, say): the panel closes

  const decided = (d: Decision) => {
    router.refresh(); // the lessons were fetched on the server: fetch them again
    toast.success(d.status === "approved" ? `Approved ${d.id}. The harness can now offer it.` : `Rejected ${d.id}.`);
  };
  const edited = (e: EditedLesson) => {
    router.refresh();
    toast.success(`Saved ${e.id}. It is still waiting for your review.`);
  };

  return (
    <div className="flex h-[calc(100vh-9.5rem)] min-h-[26rem] flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Input className="min-w-48 flex-1" aria-label="Search lessons" placeholder="Search lessons, tags or IDs" value={q} onChange={(e) => setQ(e.target.value)} />
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="approved">Approved ({counts.approved})</TabsTrigger>
            <TabsTrigger value="waiting">Waiting ({counts.waiting})</TabsTrigger>
            <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select value={projectId} onValueChange={setProjectId}>
          <SelectTrigger className="w-64" aria-label="See lessons as a project sees them" title="Choose a project to see, for each lesson, whether it loads there and why not">
            <SelectValue placeholder="Seen from: no project" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Seen from: no project</SelectItem>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.id} · {p.stack.join(", ") || "no stack"} · {p.would_load} would load
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-sm whitespace-nowrap text-muted-foreground">{q.trim() ? `${shown.length} match${shown.length === 1 ? "" : "es"}` : `${shown.length} shown`}</span>
        <CapacityDialog refreshKey={lessonsKey} />
        <ConflictsDialog refreshKey={lessonsKey} onOpenLesson={setSelectedId} />
        <AddLessonDialog
          knownTags={knownTags}
          onAdded={(l) => {
            setFilter("waiting");
            setQ("");
            router.refresh(); // the page fetched the lessons on the server: fetch them again
            toast.success(`Added ${l.id}: waiting for your review`);
          }}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
        {shown.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">{q.trim() ? `No lessons match “${q.trim()}”.` : filter === "waiting" ? "Nothing is waiting for review." : "No lessons yet."}</p>
        ) : (
          <table className="w-full caption-bottom text-sm">
            <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
              <TableRow>
                <TableHead className="hidden w-32 md:table-cell">ID</TableHead>
                <TableHead>Lesson</TableHead>
                <TableHead className="hidden w-44 lg:table-cell">Tags</TableHead>
                <TableHead className="hidden w-14 text-right md:table-cell" title="Sessions that loaded it">
                  Used
                </TableHead>
                <TableHead className="w-60">{hereFor ? "In this project" : "Notes"}</TableHead>
                {canDecide && <TableHead className="w-44">Decide</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((l) => {
                const decision = hereFor && l.status === "approved" ? hereFor[l.id] : null;
                return (
                  <TableRow key={l.id} data-state={selectedId === l.id ? "selected" : undefined} className="cursor-pointer" onClick={() => setSelectedId(l.id)}>
                    <TableCell className="hidden py-1 font-mono text-xs whitespace-nowrap text-muted-foreground md:table-cell">{l.id}</TableCell>
                    <TableCell className="py-1 whitespace-normal">
                      <button
                        type="button"
                        className="block w-full rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(l.id);
                        }}
                      >
                        <span className="line-clamp-2 text-[13px] leading-snug">{l.statement}</span>
                      </button>
                      <span className="font-mono text-[11px] text-muted-foreground md:hidden">{l.id}</span>
                    </TableCell>
                    <TableCell className="hidden py-1 lg:table-cell">
                      <div className="flex gap-1 overflow-hidden whitespace-nowrap">
                        {l.stack.slice(0, MAX_TAGS_SHOWN).map((t) => (
                          <Badge key={t} variant="outline">
                            {t}
                          </Badge>
                        ))}
                        {l.stack.length > MAX_TAGS_SHOWN && (
                          <Badge variant="outline" title={l.stack.slice(MAX_TAGS_SHOWN).join(", ")}>
                            +{l.stack.length - MAX_TAGS_SHOWN}
                          </Badge>
                        )}
                        {l.stack.length === 0 && <span className="text-xs text-muted-foreground">every project</span>}
                      </div>
                    </TableCell>
                    <TableCell className="hidden py-1 text-right tabular-nums md:table-cell">
                      {l.status === "approved" && l.sessions > 0 ? <span title={`Loaded in ${l.sessions} session${l.sessions === 1 ? "" : "s"}`}>{l.sessions}</span> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="py-1">
                      <LessonNotes lesson={l} decision={decision} showStatus={filter === "all"} />
                    </TableCell>
                    {canDecide && (
                      <TableCell className="py-1">
                        <ReviewActions lesson={l} knownTags={knownTags} onDecided={decided} onEdited={edited} compact />
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </table>
        )}
      </div>

      <LessonSheet
        lesson={selected}
        decision={selected && hereFor && selected.status === "approved" ? (hereFor[selected.id] ?? null) : null}
        knownTags={knownTags}
        onClose={() => setSelectedId(null)}
        onDecided={decided}
        onEdited={edited}
      />
    </div>
  );
}
