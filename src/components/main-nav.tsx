"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/", label: "Overview" },
  { href: "/lessons", label: "Lessons" },
  { href: "/compare", label: "Test with / without" },
  { href: "/impact", label: "Lesson impact" },
  { href: "/activity", label: "Activity" },
  { href: "/skills", label: "Skills & commands" },
];

export function MainNav() {
  const pathname = usePathname();
  return (
    <nav className="mx-auto flex w-full max-w-7xl gap-1 overflow-x-auto overflow-y-hidden px-4 sm:px-6" aria-label="Sections">
      {TABS.map((t) => {
        const active = t.href === "/" ? pathname === "/" : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors",
              active ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
