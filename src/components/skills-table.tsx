"use client";

import { Copy, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { copyText } from "@/lib/copy";
import { DASHBOARD_EQUIVALENTS, equivalentText } from "@/lib/dashboard-equivalents";
import { filterSkills } from "@/lib/skills-filter";
import type { SkillsInfo } from "@/lib/types";

/** A command you can click to copy. `oneLine` keeps a long one to a single line; the whole command is still what is copied. */
function CopyCode({ text, oneLine = false }: { text: string; oneLine?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => copyText(text)}
      title={`${text}\n\nClick to copy`}
      aria-label={`Copy ${text}`}
      className="group inline-flex max-w-full items-center gap-1.5 rounded bg-muted px-1.5 py-0.5 text-left font-mono text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className={oneLine ? "truncate" : "break-words"}>{text}</span>
      <Copy aria-hidden className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  );
}

/** Where in this dashboard the same thing can be done or seen, if anywhere. Inline, so it adds no height to a row. */
function InDashboard({ command }: { command: string }) {
  const e = DASHBOARD_EQUIVALENTS[command];
  if (!e) return null;
  return (
    <>
      {" "}
      <Link href={e.href} className="text-xs whitespace-nowrap text-muted-foreground underline underline-offset-2 hover:text-foreground">
        Dashboard: {e.label}
      </Link>
    </>
  );
}

function Empty({ query }: { query: string }) {
  return <p className="p-10 text-center text-sm text-muted-foreground">Nothing matches “{query}”.</p>;
}

/** The harness's skills (inside Claude Code) and commands (in a terminal), as two compact searchable tables. */
export function SkillsTable({ data }: { data: SkillsInfo }) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("skills");
  const shown = useMemo(() => filterSkills(data, query, equivalentText), [data, query]);

  return (
    <Tabs value={tab} onValueChange={setTab} className="h-[calc(100vh-9.5rem)] min-h-[26rem] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="skills">Inside Claude Code ({shown.skills.length})</TabsTrigger>
          <TabsTrigger value="commands">In a terminal ({shown.commands.length})</TabsTrigger>
        </TabsList>
        <p className="hidden min-w-0 flex-1 truncate text-sm text-muted-foreground xl:block">
          {tab === "skills" ? "Type these in a Claude Code session. Only you can run them." : "Run these in a terminal, with the harness on your PATH."} Click a command to copy it.
        </p>
        <div className="relative w-full sm:w-72">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search skills and commands" placeholder="Search skills and commands" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>
      <p className="text-sm text-muted-foreground xl:hidden">
        {tab === "skills" ? "Type these in a Claude Code session. Only you can run them." : "Run these in a terminal, with the harness on your PATH."} Click a command to copy it.
      </p>

      <TabsContent value="skills" className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
        {shown.skills.length === 0 ? (
          <Empty query={query} />
        ) : (
          <table className="w-full caption-bottom text-sm">
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                <TableRow>
                  <TableHead className="w-64">Command</TableHead>
                  <TableHead>What it does</TableHead>
                  <TableHead className="hidden w-80 lg:table-cell">Use it when</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.skills.map((k) => (
                  <TableRow key={k.name}>
                    <TableCell className="py-1 align-top whitespace-normal">
                      <CopyCode text={k.command} />
                      {k.argument && <div className="mt-1 font-mono text-xs break-words text-muted-foreground">{k.argument}</div>}
                    </TableCell>
                    <TableCell className="py-1 align-top whitespace-normal">
                      {k.description}
                      <InDashboard command={k.command} />
                      {k.when && <p className="mt-1 text-xs text-muted-foreground lg:hidden">Use it when: {k.when}</p>}
                    </TableCell>
                    <TableCell className="hidden py-1 align-top text-xs whitespace-normal text-muted-foreground lg:table-cell">{k.when}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </table>
        )}
      </TabsContent>

      <TabsContent value="commands" className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
        {shown.commands.length === 0 ? (
          <Empty query={query} />
        ) : (
          <table className="w-full caption-bottom text-sm">
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                <TableRow>
                  <TableHead className="w-48">Command</TableHead>
                  <TableHead>What it does</TableHead>
                  <TableHead className="hidden w-[26rem] md:table-cell">Examples</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.commands.map((k) => (
                  <TableRow key={k.name}>
                    <TableCell className="py-1 align-top whitespace-normal">
                      <CopyCode text={k.command} />
                    </TableCell>
                    <TableCell className="py-1 align-top whitespace-normal">
                      {k.summary}
                      <InDashboard command={k.command} />
                      {k.examples.length > 0 && (
                        <div className="mt-1.5 flex flex-col items-start gap-1 md:hidden">
                          {k.examples.slice(0, 2).map((e) => (
                            <CopyCode key={e} text={e} />
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="hidden max-w-0 py-1 align-top whitespace-normal md:table-cell">
                      <div className="flex flex-wrap items-start gap-1">
                        {k.examples.slice(0, 2).map((e) => (
                          <CopyCode key={e} text={e} oneLine />
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </table>
        )}
      </TabsContent>
    </Tabs>
  );
}
