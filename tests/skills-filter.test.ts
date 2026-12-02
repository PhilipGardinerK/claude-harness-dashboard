import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBridge } from "@/lib/bridge";
import { DASHBOARD_EQUIVALENTS, equivalentText } from "@/lib/dashboard-equivalents";
import { matchesWords } from "@/lib/search";
import { filterSkills } from "@/lib/skills-filter";
import type { SkillsInfo } from "@/lib/types";
import { setupEnv, type TestEnv } from "./helpers";

const data: SkillsInfo = {
  skills: [
    { name: "kill", command: "/harness:kill", description: "Halt or freeze the harness immediately.", when: "User wants to stop it", argument: "[--freeze]" },
    { name: "review", command: "/harness:review", description: "Approve, reject or reword waiting lessons.", when: "User types /harness:review", argument: "" },
  ],
  commands: [
    { name: "status", command: "harness status", summary: "Show state and lessons (read-only)", examples: ["harness status --json"] },
    { name: "resume", command: "harness resume", summary: "Lift a halt or freeze", examples: ["harness resume --status"] },
  ],
};

describe("filtering the skills and commands", () => {
  it("shows everything for an empty or blank search", () => {
    expect(filterSkills(data, "")).toBe(data);
    expect(filterSkills(data, "   ")).toBe(data);
  });
  it("matches any column, in any case", () => {
    expect(filterSkills(data, "FREEZE").skills.map((s) => s.name)).toEqual(["kill"]); // description and argument
    expect(filterSkills(data, "freeze").commands.map((c) => c.name)).toEqual(["resume"]);
    expect(filterSkills(data, "--json").commands.map((c) => c.name)).toEqual(["status"]); // an example
    expect(filterSkills(data, "wants to stop").skills.map((s) => s.name)).toEqual(["kill"]); // when to use it
  });
  it("needs every word, in any order", () => {
    expect(filterSkills(data, "lessons waiting").skills.map((s) => s.name)).toEqual(["review"]);
    expect(filterSkills(data, "waiting banana").skills).toEqual([]);
  });
  it("filters both lists at once and can leave one empty", () => {
    const r = filterSkills(data, "resume");
    expect([r.skills.length, r.commands.length]).toEqual([0, 1]);
  });
});


describe("matching words", () => {
  it("needs every word, in any order and case, and nothing at all matches an empty search", () => {
    expect(matchesWords("Pin the Docker layer cache", "docker LAYER")).toBe(true);
    expect(matchesWords("Pin the Docker layer cache", "cache pin")).toBe(true);
    expect(matchesWords("Pin the Docker layer cache", "docker banana")).toBe(false);
    expect(matchesWords("anything", "")).toBe(true);
    expect(matchesWords("anything", "   ")).toBe(true);
  });
});


describe("pointing from a command to where the dashboard does it", () => {
  let env: TestEnv;
  beforeEach(() => {
    env = setupEnv();
  });
  afterEach(() => env.cleanup());

  it("only points at commands the harness really has, and at pages that exist", async () => {
    const real = await runBridge<SkillsInfo>("skills");
    const known = new Set([...real.skills.map((s) => s.command), ...real.commands.map((c) => c.command)]);
    for (const [command, e] of Object.entries(DASHBOARD_EQUIVALENTS)) {
      expect(known.has(command), `${command} is not a harness command or skill any more`).toBe(true);
      expect(["/", "/lessons", "/compare", "/activity", "/skills"]).toContain(e.href.split("?")[0]);
      expect(e.label.length).toBeGreaterThan(0);
    }
    expect(DASHBOARD_EQUIVALENTS["harness conflicts"]).toEqual({ label: "Contradictions", href: "/lessons" });
  });

  it("never claims the dashboard can do what it cannot", () => {
    // `harness loading` changes how every session loads lessons: the dashboard only shows the mode, it does not set it
    for (const cannot of ["harness kill", "harness resume", "harness forget", "harness deny", "harness capture", "harness loading", "/harness:kill", "/harness:init"]) {
      expect(DASHBOARD_EQUIVALENTS[cannot], cannot).toBeUndefined();
    }
  });

  it("makes the dashboard wording searchable", () => {
    const data: SkillsInfo = {
      skills: [],
      commands: [
        { name: "conflicts", command: "harness conflicts", summary: "Check that stored lessons do not contradict each other", examples: [] },
        { name: "kill", command: "harness kill", summary: "Halt the harness", examples: [] },
      ],
    };
    expect(filterSkills(data, "dashboard contradictions", equivalentText).commands.map((c) => c.name)).toEqual(["conflicts"]);
    expect(filterSkills(data, "dashboard", equivalentText).commands.map((c) => c.name)).toEqual(["conflicts"]);
    expect(filterSkills(data, "dashboard").commands).toEqual([]);                    // without the extra words, nothing
    expect(equivalentText("harness kill")).toBe("");
  });
});
