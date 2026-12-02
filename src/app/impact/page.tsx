import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { computeImpact, MIN_RATED, summarizeImpact, type Verdict } from "@/lib/impact";
import { getRunner } from "@/lib/runs/runner";

export const dynamic = "force-dynamic";

const LABEL: Record<Verdict, string> = { helps: "Helps", hurts: "Hurts", neutral: "Neutral", unproven: "Not enough ratings" };
const VARIANT: Record<Verdict, "default" | "destructive" | "secondary" | "outline"> = {
  helps: "default",
  hurts: "destructive",
  neutral: "secondary",
  unproven: "outline",
};

const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const signed = (n: number | null, unit: string, places: number) =>
  n === null ? "–" : `${n > 0 ? "+" : ""}${n.toFixed(places)}${unit}`;

export default async function ImpactPage() {
  const rows = computeImpact(await getRunner().store.all());
  const totals = summarizeImpact(rows);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Lesson impact</CardTitle>
          <CardDescription>
            Built from your saved with / without tests. A lesson needs at least {MIN_RATED} rated tests before it gets a verdict, because every
            lesson in a test shares that test&apos;s rating.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {(Object.keys(LABEL) as Verdict[]).map((v) => (
            <Badge key={v} variant={VARIANT[v]}>
              {LABEL[v]}: {totals[v]}
            </Badge>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No finished tests yet. Run one on the Test with / without tab.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lesson</TableHead>
                  <TableHead>Tests</TableHead>
                  <TableHead>Rated</TableHead>
                  <TableHead>With better</TableHead>
                  <TableHead>Cost change</TableHead>
                  <TableHead>Time change</TableHead>
                  <TableHead>Verdict</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs">{r.id}</TableCell>
                    <TableCell>{r.runs}</TableCell>
                    <TableCell>{r.rated}</TableCell>
                    <TableCell>{pct(r.winRate)}</TableCell>
                    <TableCell>{signed(r.costDelta, " USD", 4)}</TableCell>
                    <TableCell>{signed(r.durationDelta, "s", 1)}</TableCell>
                    <TableCell>
                      <Badge variant={VARIANT[r.verdict]}>{LABEL[r.verdict]}</Badge>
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
