import { matchesWords } from "@/lib/search";
import type { SkillsInfo } from "@/lib/types";

/**
 * Narrow the skills and commands to those matching a search. Every word typed must appear somewhere in the
 * row (its command, description, when to use it, an example, or `extra`: more words to search for a command),
 * in any order and any case.
 */
export function filterSkills(data: SkillsInfo, query: string, extra: (command: string) => string = () => ""): SkillsInfo {
  if (!query.trim()) return data;
  return {
    skills: data.skills.filter((s) => matchesWords([s.command, s.argument, s.description, s.when, extra(s.command)].join(" "), query)),
    commands: data.commands.filter((c) => matchesWords([c.command, c.summary, ...c.examples, extra(c.command)].join(" "), query)),
  };
}
