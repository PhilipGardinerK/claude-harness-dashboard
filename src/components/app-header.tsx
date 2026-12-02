import { AlertTriangle } from "lucide-react";
import { MainNav } from "@/components/main-nav";
import { RefreshButton } from "@/components/refresh-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { runBridge } from "@/lib/bridge";
import type { Overview } from "@/lib/types";

const PILL: Record<string, string> = {
  normal: "bg-good text-good-foreground",
  frozen: "bg-warn text-warn-foreground",
  halted: "bg-destructive/15 text-destructive",
};

export async function AppHeader() {
  let overview: Overview;
  try {
    overview = await runBridge<Overview>("overview");
  } catch (e) {
    overview = { ok: false, error: e instanceof Error ? e.message : "could not read the harness" };
  }
  const state = overview.ok ? overview.state : null;

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Harness Dashboard</h1>
          {state ? (
            <Badge className={PILL[state.name]} variant="secondary">
              harness {state.name}
            </Badge>
          ) : (
            <Badge variant="destructive">harness not found</Badge>
          )}
          {overview.ok && <span className="text-sm text-muted-foreground">v{overview.harness_version}</span>}
        </div>
        <div className="flex items-center gap-1">
          <Badge variant="outline" title="The dashboard reads your harness data. It changes it only when you click: add a lesson to the review queue, or reword, approve or reject one waiting lesson, each through the harness's own checks. It never changes or removes an approved lesson.">
            reads · you decide here
          </Badge>
          <RefreshButton />
          <ThemeToggle />
        </div>
      </div>
      <MainNav />
      {(!overview.ok || (state && state.name !== "normal")) && (
        <div className="mx-auto w-full max-w-7xl px-4 pb-3 pt-3 sm:px-6">
          <Alert variant={!overview.ok || state?.name === "halted" ? "destructive" : "default"}>
            <AlertTriangle />
            <AlertTitle>{!overview.ok ? "The harness was not found" : state?.name === "halted" ? "The harness is halted" : "The harness is frozen"}</AlertTitle>
            <AlertDescription>
              {!overview.ok
                ? overview.error
                : state?.name === "halted"
                  ? `${state.reason ? `(${state.reason}) ` : ""}It is injecting nothing, so the side-by-side test is switched off. Resume it with \`harness resume\` in a terminal.`
                  : "No new learning, but approved lessons still load, so tests still work."}
            </AlertDescription>
          </Alert>
        </div>
      )}
    </header>
  );
}
