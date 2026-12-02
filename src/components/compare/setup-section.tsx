"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/**
 * A setting that is usually left alone: shown as one line that says what it is set to, and opens to change it.
 * `warn` marks a summary the person should look at (for example, no lessons would load).
 */
export function SetupSection({
  title,
  summary,
  detail,
  warn,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  summary: ReactNode;
  detail?: ReactNode;
  warn?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  // When it opens, bring it to the top of the scrolling panel, so what you opened is what you see. Only the
  // panel scrolls: scrollIntoView would also move the whole page.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const scroller = el?.closest<HTMLElement>("[data-setup-scroll]");
    if (!open || !el || !scroller) return;
    const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 4;
    scroller.scrollTo({ top, behavior: "smooth" });
  }, [open]);

  return (
    <Collapsible ref={box} open={open} onOpenChange={onOpenChange} className={cn("scroll-mt-1 rounded-lg border", warn && "border-warn-foreground/40")}>
      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring">
        <span className="min-w-0">
          <span className="block text-xs text-muted-foreground">{title}</span>
          <span className={cn("block text-sm font-medium", warn && "text-warn-foreground")}>{summary}</span>
          {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          {open ? "Done" : "Change"}
          <ChevronDown aria-hidden className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 border-t px-3 py-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}
