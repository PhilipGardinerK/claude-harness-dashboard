"use client";

import { Download, Loader2, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { CostChart } from "@/components/compare/cost-chart";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { compareConversation, headline, relevantHeadline, signedMoney, signedPct } from "@/lib/conversation-stats";
import { CAVEATS, RELEVANT_CAVEAT } from "@/lib/export-conversation";
import { money } from "@/lib/format";
import type { Conversation } from "@/lib/types";

const int = (v: number | null) => (v === null ? "n/a" : v.toLocaleString("en-US"));

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/**
 * A conversation test. The answer to "was it worth it?" is all in the first card: the headline, the numbers
 * and the running-cost chart. The detail (each message, the words, the caveats) is a click away in tabs.
 */
export function ConversationView({ conv, onDelete }: { conv: Conversation; onDelete: () => void }) {
  const cmp = compareConversation(conv);
  const h = headline(cmp);
  const running = conv.status === "running";
  const total = conv.prompts.length;
  const Icon = h?.tone === "good" ? TrendingDown : TrendingUp;
  const rh = relevantHeadline(cmp);
  const sideErrors = (["with", "without", "relevant"] as const).filter((s) => conv[s]?.error);
  const sideName = { with: "With harness", without: "Without harness", relevant: "Relevant loading" } as const;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Result</CardTitle>
            {running ? (
              <Badge variant="secondary" className="gap-1.5">
                <Loader2 className="size-3 animate-spin" /> running: {conv.with.turns.length} of {total} with, {conv.without.turns.length} of {total} without
                {conv.relevant ? `, ${conv.relevant.turns.length} of ${total} relevant` : ""}
              </Badge>
            ) : (
              <Badge variant="outline">{conv.status === "cancelled" ? "cancelled" : cmp.complete ? "finished" : "stopped early"}</Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {h ? (
            <>
              <div>
                <p className={`flex items-center gap-2 text-3xl leading-tight font-semibold ${h.tone === "good" ? "text-good-foreground" : h.tone === "warn" ? "text-warn-foreground" : ""}`}>
                  {h.tone !== "neutral" && <Icon aria-hidden className="size-7 shrink-0" />}
                  {h.title}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {h.detail} {h.breakEven}
                </p>
              </div>
              {rh && (
                <div className="rounded-lg border border-dashed p-3">
                  <p className="text-sm font-medium">{rh.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {rh.detail} It starts with {conv.relevant_trace?.core_ids.length ?? 0} always-on lesson{(conv.relevant_trace?.core_ids.length ?? 0) === 1 ? "" : "s"} and adds the rest only where a message matches. A prototype: read the answers too.
                  </p>
                </div>
              )}
              <div className={`grid gap-3 sm:grid-cols-2 ${cmp.relevant ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
                <Stat label="Cost with harness" value={money(cmp.with.cost_usd)} note={`without: ${money(cmp.without.cost_usd)}`} />
                <Stat label="Output tokens" value={signedPct(cmp.output_delta_pct)} note={`${int(cmp.with.output_tokens)} with vs ${int(cmp.without.output_tokens)} without`} />
                <Stat label="First message" value={signedMoney(cmp.first_turn_delta_usd)} note="extra (+) or saved (−) on message 1" />
                <Stat label="Cheaper from" value={cmp.cheaper_from_turn === null ? "not reached" : `message ${cmp.cheaper_from_turn}`} note="running cost at or below without" />
                {cmp.relevant && <Stat label="Relevant loading" value={money(cmp.relevant.totals.cost_usd)} note={`${signedPct(cmp.relevant.vs_without_pct)} vs without, ${signedPct(cmp.relevant.vs_with_pct)} vs with`} />}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{running ? "Waiting for the first answers…" : "No finished messages to compare."}</p>
          )}

          {sideErrors.map((s) => (
            <Alert key={s} variant="destructive">
              <AlertDescription>
                <b>{sideName[s]}:</b> {conv[s]?.error}
              </AlertDescription>
            </Alert>
          ))}

          <div>
            <p className="mb-1 text-sm font-medium">Running cost</p>
            <CostChart cmp={cmp} />
          </div>

          {(conv.lesson_ids.length > 0 || conv.trial_ids.length > 0) && (
            <div className="flex flex-wrap items-center gap-1 text-sm">
              Lessons added to “with harness”:
              {conv.lesson_ids.map((id) => (
                <Badge key={id} variant="outline" className="font-mono">
                  {id}
                </Badge>
              ))}
              {conv.trial_ids.map((id) => (
                <Badge key={id} variant="secondary" className="bg-warn font-mono text-warn-foreground" title="Waiting for review: tried here only">
                  {id} (trial)
                </Badge>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline" disabled={running || cmp.turns === 0}>
              <a href={`/api/conversations/${conv.id}/export?format=html`} download>
                <Download /> Download as a page
              </a>
            </Button>
            <Button asChild size="sm" variant="outline" disabled={running || cmp.turns === 0}>
              <a href={`/api/conversations/${conv.id}/export?format=md`} download>
                <Download /> Download as Markdown
              </a>
            </Button>
            <Button size="sm" variant="ghost" onClick={onDelete} disabled={running}>
              <Trash2 /> Delete
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <Tabs defaultValue="messages" className="gap-3">
          <CardHeader>
            <TabsList>
              <TabsTrigger value="messages">Each message</TabsTrigger>
              <TabsTrigger value="conversation">The conversation</TabsTrigger>
              <TabsTrigger value="notes">Read this first</TabsTrigger>
            </TabsList>
          </CardHeader>
          <CardContent>
            <TabsContent value="messages" className="overflow-x-auto">
              {cmp.turns === 0 ? (
                <p className="text-sm text-muted-foreground">No finished messages yet.</p>
              ) : (
                <>
                  <table className="w-full text-sm tabular-nums">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1 pr-3 font-normal">Message</th>
                        <th className="px-3 py-1 text-right font-normal">Cost without</th>
                        <th className="px-3 py-1 text-right font-normal">Cost with</th>
                        <th className="px-3 py-1 text-right font-normal">Difference</th>
                        <th className="px-3 py-1 text-right font-normal">Output tokens (without → with)</th>
                        <th className="px-3 py-1 text-right font-normal">Cache written (without → with)</th>
                        <th className="py-1 pl-3 text-right font-normal">Cache read (without → with)</th>
                        {cmp.relevant && <th className="px-3 py-1 text-right font-normal">Cost relevant</th>}
                        {cmp.relevant && <th className="py-1 pl-3 text-right font-normal">Lessons added</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: cmp.turns }, (_, i) => {
                        const w = conv.with.turns[i];
                        const wo = conv.without.turns[i];
                        return (
                          <tr key={i} className="border-t">
                            <td className="py-1.5 pr-3">{i + 1}</td>
                            <td className="px-3 py-1.5 text-right">{money(wo.cost_usd)}</td>
                            <td className="px-3 py-1.5 text-right">{money(w.cost_usd)}</td>
                            <td className="px-3 py-1.5 text-right">{signedMoney(cmp.per_turn_delta[i])}</td>
                            <td className="px-3 py-1.5 text-right">
                              {int(wo.output_tokens)} → {int(w.output_tokens)}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              {int(wo.cache_write_tokens)} → {int(w.cache_write_tokens)}
                            </td>
                            <td className="py-1.5 pl-3 text-right">
                              {int(wo.cache_read_tokens)} → {int(w.cache_read_tokens)}
                            </td>
                            {cmp.relevant && <td className="px-3 py-1.5 text-right">{i < cmp.relevant.turns ? money(conv.relevant!.turns[i].cost_usd) : "n/a"}</td>}
                            {cmp.relevant && <td className="py-1.5 pl-3 text-right">{i < cmp.relevant.turns ? cmp.relevant.added_per_turn[i] : "n/a"}</td>}
                          </tr>
                        );
                      })}
                      <tr className="border-t font-medium">
                        <td className="py-1.5 pr-3">Total</td>
                        <td className="px-3 py-1.5 text-right">{money(cmp.without.cost_usd)}</td>
                        <td className="px-3 py-1.5 text-right">{money(cmp.with.cost_usd)}</td>
                        <td className="px-3 py-1.5 text-right">{signedMoney(cmp.cost_delta_usd)}</td>
                        <td className="px-3 py-1.5 text-right">
                          {int(cmp.without.output_tokens)} → {int(cmp.with.output_tokens)}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {int(cmp.without.cache_write_tokens)} → {int(cmp.with.cache_write_tokens)}
                        </td>
                        <td className="py-1.5 pl-3 text-right">
                          {int(cmp.without.cache_read_tokens)} → {int(cmp.with.cache_read_tokens)}
                        </td>
                        {cmp.relevant && <td className="px-3 py-1.5 text-right">{money(cmp.relevant.totals.cost_usd)}</td>}
                        {cmp.relevant && <td className="py-1.5 pl-3 text-right">{cmp.relevant.added_per_turn.reduce((a, b) => a + b, 0)}</td>}
                      </tr>
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-muted-foreground">Cache written is billed at a higher rate than input, and cache read at a much lower one. Message 1 usually shows the largest difference.</p>
                </>
              )}
            </TabsContent>

            <TabsContent value="conversation" className="divide-y">
              {conv.prompts.map((p, i) => (
                <Collapsible key={i} defaultOpen={i === 0} className="py-2">
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" className="h-auto w-full justify-start px-1 py-1.5 text-left font-normal whitespace-normal">
                      <span className="font-medium">Message {i + 1}:</span> <span className="truncate">{p}</span>
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-2 pt-2">
                    <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm whitespace-pre-wrap">{p}</p>
                    <div className={`grid gap-3 ${conv.relevant ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                      {(conv.relevant ? (["with", "without", "relevant"] as const) : (["with", "without"] as const)).map((s) => (
                        <div key={s}>
                          <p className="mb-1 text-xs font-medium text-muted-foreground">
                            {sideName[s]}
                            {s === "relevant" && ` (lessons added: ${(conv.relevant_trace?.added?.[i] ?? []).join(", ") || "none"})`}
                          </p>
                          <div className="max-h-80 overflow-auto rounded-md border p-3 text-sm whitespace-pre-wrap">
                            {conv[s]?.turns[i]?.text ?? <span className="text-muted-foreground">no answer yet</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              ))}
            </TabsContent>

            <TabsContent value="notes">
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {[...CAVEATS, ...(conv.relevant ? [RELEVANT_CAVEAT] : [])].map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </TabsContent>
          </CardContent>
        </Tabs>
      </Card>
    </div>
  );
}
