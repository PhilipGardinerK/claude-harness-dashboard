export type Token = { w: string; ws: string; k: string };

/** Words of a text, each with the whitespace after it and a comparison key (lowercase, no punctuation). */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const re = /(\S+)(\s*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text ?? "")) !== null) {
    out.push({ w: m[1], ws: m[2], k: m[1].toLowerCase().replace(/[^a-z0-9_]/g, "") || m[1] });
  }
  return out;
}

export const MAX_DIFF_WORDS = 1200;

/**
 * Which words of each text are not in the other, by longest common subsequence over the words.
 * Returns null when either text is too long to compare cheaply. `true` means "only in this one".
 */
export function diffMarks(a: Token[], b: Token[]): [boolean[], boolean[]] | null {
  const n = a.length;
  const m = b.length;
  if (n > MAX_DIFF_WORDS || m > MAX_DIFF_WORDS) return null;
  const W = m + 1;
  const t = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      t[i * W + j] = a[i].k === b[j].k ? t[(i + 1) * W + j + 1] + 1 : Math.max(t[(i + 1) * W + j], t[i * W + j + 1]);
    }
  }
  const ma = new Array<boolean>(n).fill(true);
  const mb = new Array<boolean>(m).fill(true);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i].k === b[j].k) {
      ma[i] = false;
      mb[j] = false;
      i++;
      j++;
    } else if (t[(i + 1) * W + j] >= t[i * W + j + 1]) i++;
    else j++;
  }
  return [ma, mb];
}
