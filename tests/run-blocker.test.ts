import { describe, expect, it } from "vitest";
import { runBlocker } from "@/lib/run-blocker";
import type { Preview } from "@/lib/types";

const lesson = { id: "L-20261029-001", statement: "x", stack: [], decision: "loaded", included: true, excluded_by_you: false };
const waiting = { id: "L-20261029-008", statement: "y", stack: [], kind: "technique", included: false };
const preview = (count: number, lessons = [lesson], wait: (typeof waiting)[] = []): Preview => ({ stack: [], project_id: null, digest: count ? "d" : "", lessons, waiting: wait, count, tokens_estimate: 1 });
const ok = { halted: false, claude: "/bin/claude", running: false, starting: false, prompt: "How?", preview: preview(1) };

describe("runBlocker", () => {
  it("lets a normal run through", () => expect(runBlocker(ok)).toBeNull());

  it("explains an empty store, and says what to do", () => {
    const msg = runBlocker({ ...ok, preview: preview(0, []) });
    expect(msg).toContain("no approved lessons yet");
    expect(msg).toContain("Add a lesson");
    expect(msg).toContain("Approve");
  });
  it("points at the trial option when a lesson is waiting", () => {
    expect(runBlocker({ ...ok, preview: preview(0, [], [waiting]) })).toContain("Tick a waiting lesson");
    expect(runBlocker({ ...ok, preview: preview(0, [{ ...lesson, decision: "stack", included: false }], [waiting]) })).toContain("tick a waiting lesson");
    expect(runBlocker({ ...ok, preview: preview(1, [], [{ ...waiting, included: true }]) })).toBeNull();
  });
  it("tells apart 'nothing matches here' from 'nothing exists'", () => {
    const msg = runBlocker({ ...ok, preview: preview(0, [{ ...lesson, decision: "stack", included: false }]) });
    expect(msg).toContain("No lessons would load for this project or stack");
    expect(msg).not.toContain("no approved lessons yet");
  });
  it("asks for a prompt before anything else about lessons", () => {
    expect(runBlocker({ ...ok, prompt: "  ", preview: preview(0, []) })).toBe("Write a prompt to enable the button.");
  });
  it("asks a conversation for at least two messages, in its own words", () => {
    expect(runBlocker({ ...ok, prompt: "", conversation: true })).toBe("Write at least two messages to enable the button.");
    expect(runBlocker({ ...ok, prompt: "ready", conversation: true })).toBeNull();
    expect(runBlocker({ ...ok, prompt: "", conversation: false })).toBe("Write a prompt to enable the button.");
  });
  it("reports a halted harness and a missing claude first", () => {
    expect(runBlocker({ ...ok, halted: true, prompt: "" })).toContain("halted");
    expect(runBlocker({ ...ok, claude: null, prompt: "" })).toContain("`claude` command was not found");
  });
  it("shows nothing while loading lessons is the only thing missing, and nothing while running", () => {
    expect(runBlocker({ ...ok, preview: null })).toBe("Loading the lessons…");
    expect(runBlocker({ ...ok, running: true, preview: preview(0, []) })).toBeNull();
    expect(runBlocker({ ...ok, starting: true, prompt: "" })).toBeNull();
  });
});
