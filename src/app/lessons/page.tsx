import { LessonsExplorer } from "@/components/lessons-explorer";
import { runBridge } from "@/lib/bridge";
import type { Lesson, Project } from "@/lib/types";

export default async function LessonsPage() {
  const [{ lessons }, { projects }] = await Promise.all([runBridge<{ lessons: Lesson[] }>("lessons"), runBridge<{ projects: Project[] }>("projects")]);
  return <LessonsExplorer lessons={lessons} projects={projects} />;
}
