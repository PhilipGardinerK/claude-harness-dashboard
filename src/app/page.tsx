import { Info } from "lucide-react";
import { TimeAgo } from "@/components/time-ago";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { runBridge } from "@/lib/bridge";
import { getConfig } from "@/lib/config";
import { getRunner } from "@/lib/runs/runner";
import type { Overview } from "@/lib/types";

function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <div className="text-3xl font-semibold tabular-nums leading-none">{value ?? "n/a"}</div>
      </CardHeader>
    </Card>
  );
}

const Mono = ({ children }: { children: React.ReactNode }) => <span className="break-all font-mono text-xs">{children}</span>;

export default async function OverviewPage() {
  const ov = await runBridge<Overview>("overview");
  if (!ov.ok) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Could not read the harness</CardTitle>
          <CardDescription>Install it with ./install.sh in the harness folder, or set HARNESS_SCRIPTS in .env.local, then press Refresh.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const claude = getRunner().available();
  const cfg = getConfig();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="approved lessons" value={ov.approved} />
        <Stat label="waiting for review" value={ov.waiting} />
        <Stat label="projects set up" value={ov.projects} />
        <Stat label="sessions that loaded lessons" value={ov.sessions_with_lessons} />
        <Stat label="deny-listed names" value={ov.deny_terms} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>What this is</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              The harness keeps short, generic lessons (for example &ldquo;use pnpm --filter to run one package&rsquo;s tests&rdquo;) and loads the ones
              that match a project at the start of each Claude Code session.
            </p>
            <p>
              This dashboard shows those lessons and how often they are used, and lets you test whether they change an answer: the same prompt run
              with and without them, side by side.
            </p>
            <p className="text-muted-foreground">It is a separate program. It only reads your harness data and never changes it or the command line.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Where it reads from</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <p>
              Harness <b>v{ov.harness_version}</b> code: <Mono>{ov.scripts}</Mono>
            </p>
            <p>
              Data: <Mono>{ov.data_dir}</Mono> (read-only, apart from the waiting lessons you add, edit, approve or reject)
            </p>
            {ov.note && <p className="text-muted-foreground">{ov.note}</p>}
            <p>
              Last loaded:{" "}
              {ov.last_loaded ? (
                <>
                  <TimeAgo iso={ov.last_loaded.ts} /> ({ov.last_loaded.ids.length} lessons)
                </>
              ) : (
                "nothing yet"
              )}
            </p>
            <p>
              Test runs:{" "}
              {claude ? (
                <>
                  claude found at <Mono>{claude}</Mono>
                </>
              ) : (
                "claude NOT found, so side-by-side tests are disabled"
              )}
            </p>
            <p>
              Saved runs go in <Mono>{cfg.runsDir}</Mono>
            </p>
          </CardContent>
        </Card>
      </div>

      {ov.approved === 0 && (
        <Alert>
          <Info />
          <AlertTitle>No approved lessons yet</AlertTitle>
          <AlertDescription>
            There is nothing to compare. Add one with <code className="font-mono text-xs">/harness:learn</code> or{" "}
            <code className="font-mono text-xs">/harness:suggest</code> in Claude Code, approve it with{" "}
            <code className="font-mono text-xs">/harness:review</code>, then press Refresh.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
