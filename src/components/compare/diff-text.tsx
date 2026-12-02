import { Fragment } from "react";
import type { Token } from "@/lib/diff";
import { cn } from "@/lib/utils";

/** An answer with the words that are not in the other answer highlighted. */
export function DiffText({ tokens, marks, tone }: { tokens: Token[]; marks: boolean[] | null; tone: "add" | "del" }) {
  return (
    <pre className="max-h-[32rem] overflow-auto rounded-md border bg-muted/40 p-3 font-sans text-sm leading-relaxed whitespace-pre-wrap break-words">
      {tokens.map((t, i) => (
        <Fragment key={i}>
          {marks?.[i] ? <mark className={cn("rounded-sm px-0.5 text-foreground", tone === "add" ? "bg-diff-add" : "bg-diff-del")}>{t.w}</mark> : t.w}
          {t.ws}
        </Fragment>
      ))}
    </pre>
  );
}
