import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TimeAgo } from "@/components/time-ago";
import { runBridge } from "@/lib/bridge";
import type { Activity } from "@/lib/types";

export default async function ActivityPage() {
  const { injections, audit } = await runBridge<Activity>("activity");
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Sessions that loaded lessons</CardTitle>
          <CardDescription>Newest first. Read from your harness data: IDs and counts only, never text you typed.</CardDescription>
        </CardHeader>
        <CardContent>
          {injections.length === 0 ? (
            <p className="text-sm text-muted-foreground">No session has loaded lessons yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Project</TableHead>
                  <TableHead>Session</TableHead>
                  <TableHead>Lessons loaded</TableHead>
                  <TableHead>Held back</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {injections.map((e, i) => (
                  <TableRow key={`${e.ts}-${i}`}>
                    <TableCell className="text-sm"><TimeAgo iso={e.ts} /></TableCell>
                    <TableCell className="font-mono text-xs">{e.project || "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{e.session || "—"}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {e.ids.map((id) => (
                          <Badge key={id} variant="outline" className="font-mono">{id}</Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {e.skipped ? Object.entries(e.skipped).map(([k, v]) => `${v} ${k}`).join(", ") : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Audit log</CardTitle>
          <CardDescription>What the harness recorded about its own actions. Content-free by design.</CardDescription>
        </CardHeader>
        <CardContent>
          {audit.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing in the audit log yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {audit.map((e, i) => (
                  <TableRow key={`${e.ts}-${i}`}>
                    <TableCell className="text-sm"><TimeAgo iso={e.ts} /></TableCell>
                    <TableCell className="font-mono text-xs">{e.event}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {Object.entries(e).filter(([k]) => k !== "ts" && k !== "event").map(([k, v]) => `${k}=${v}`).join("   ")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
