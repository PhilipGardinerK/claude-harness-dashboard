import { SkillsTable } from "@/components/skills-table";
import { runBridge } from "@/lib/bridge";
import type { SkillsInfo } from "@/lib/types";

export default async function SkillsPage() {
  return <SkillsTable data={await runBridge<SkillsInfo>("skills")} />;
}
