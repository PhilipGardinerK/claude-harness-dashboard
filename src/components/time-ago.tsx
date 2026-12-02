"use client";

import { useEffect, useState } from "react";
import { ago } from "@/lib/format";

/** "3 days ago". The server renders the plain date so it matches the first client render; the relative text follows. */
export function TimeAgo({ iso, className }: { iso: string | null | undefined; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);
  const text = !iso ? "never" : now === null ? iso.slice(0, 10) : ago(iso, now);
  return (
    <time dateTime={iso ?? undefined} title={iso ?? undefined} className={className}>
      {text}
    </time>
  );
}
