import { describe, expect, it } from "vitest";
import { diffMarks, MAX_DIFF_WORDS, tokenize } from "@/lib/diff";

const marks = (a: string, b: string) => diffMarks(tokenize(a), tokenize(b))!;

describe("tokenize", () => {
  it("keeps each word with the whitespace after it, so text can be rebuilt exactly", () => {
    const text = "Run `pnpm test`\n  now.";
    expect(tokenize(text).map((t) => t.w + t.ws).join("")).toBe(text);
  });
  it("compares words ignoring case and punctuation", () => {
    expect(tokenize("`pnpm").at(0)?.k).toBe(tokenize("PNPM,").at(0)?.k);
  });
  it("copes with empty and odd input", () => {
    expect(tokenize("")).toEqual([]);
    expect(tokenize("   \n ")).toEqual([]);
    expect(tokenize(undefined as unknown as string)).toEqual([]);
    expect(tokenize("---")[0].k).toBe("---");
  });
});

describe("diffMarks", () => {
  it("marks only the words that are not in the other text", () => {
    const [a, b] = marks("Run time pnpm test now", "Run pnpm test now please");
    expect(a).toEqual([false, true, false, false, false]);
    expect(b).toEqual([false, false, false, false, true]);
  });
  it("marks nothing when the texts match, whatever the case or punctuation", () => {
    const [a, b] = marks("Use `pnpm` --filter, ok.", "use pnpm --filter ok");
    expect(a.every((x) => !x)).toBe(true);
    expect(b.every((x) => !x)).toBe(true);
  });
  it("marks everything when nothing is shared", () => {
    const [a, b] = marks("alpha beta", "gamma delta");
    expect([...a, ...b].every(Boolean)).toBe(true);
  });
  it("handles an empty side", () => {
    const [a, b] = marks("", "one two");
    expect([a.length, b]).toEqual([0, [true, true]]);
  });
  it("gives up (null) on very long texts rather than freezing the page", () => {
    const long = Array.from({ length: MAX_DIFF_WORDS + 1 }, (_, i) => `w${i}`).join(" ");
    expect(diffMarks(tokenize(long), tokenize("short"))).toBeNull();
    expect(diffMarks(tokenize(long.split(" ").slice(0, MAX_DIFF_WORDS).join(" ")), tokenize("short"))).not.toBeNull();
  });
});
