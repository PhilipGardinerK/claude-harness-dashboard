"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { chartGeometry, SERIES, signedMoney, spreadLabels, type Compare } from "@/lib/conversation-stats";
import { money } from "@/lib/format";

const KEY = { with: "var(--series-with)", without: "var(--series-without)", relevant: "var(--series-relevant)" } as const;

/** A short stroke in the series colour: the legend and the tooltip name a series by its line, not by a filled box. */
function LineKey({ series }: { series: "with" | "without" | "relevant" }) {
  return <span aria-hidden className="inline-block w-4 border-t-2" style={{ borderColor: KEY[series] }} />;
}

/**
 * The running cost of each side, message by message. Two lines on one axis, both starting at nothing spent.
 * Hover (or arrow keys when focused) shows both values at that message; the same numbers are in the table view.
 */
export function CostChart({ cmp }: { cmp: Compare }) {
  const g = chartGeometry(cmp);
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const n = cmp.turns;

  if (!g) return <p className="text-sm text-muted-foreground">There is no cost data to draw yet.</p>;

  const { plot } = g;
  const pts = (series: { x: number; y: number }[]) => series.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const endW = g.withPts[n];
  const endO = g.withoutPts[n];
  const rel = g.relevantPts;
  const endR = rel ? rel[rel.length - 1] : null;
  // Every line is named at its end (the aqua one is below 3:1 contrast on a light surface, so a name beside it is the
  // relief). Where ends are close the labels are spread apart and joined to their lines by a leader line.
  const ends = [
    { p: endO, c: KEY.without, label: SERIES.without },
    { p: endW, c: KEY.with, label: SERIES.with },
    ...(endR ? [{ p: endR, c: KEY.relevant, label: SERIES.relevant }] : []),
  ];
  const labelY = spreadLabels(ends.map((e) => e.p.y + 4), 15, plot.y0 + 4, plot.y1);

  const onMove = (e: React.PointerEvent) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const x = ((e.clientX - box.left) / box.width) * g.width;
    setAt(Math.max(0, Math.min(n, Math.round(((x - plot.x0) / (plot.x1 - plot.x0)) * n))));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const cur = at ?? n;
    if (e.key === "ArrowLeft") setAt(Math.max(0, cur - 1));
    else if (e.key === "ArrowRight") setAt(Math.min(n, cur + 1));
    else if (e.key === "Home") setAt(0);
    else if (e.key === "End") setAt(n);
    else if (e.key === "Escape") setAt(null);
    else return;
    e.preventDefault();
  };

  const w = at === null ? null : g.withPts[at];
  const o = at === null ? null : g.withoutPts[at];
  const r = at === null || !rel ? null : (rel[at] ?? null);
  const summary = `Running cost after each message. With harness ends at ${money(cmp.with.cost_usd)}, without at ${money(cmp.without.cost_usd)}${cmp.relevant ? `, relevant loading at ${money(cmp.relevant.totals.cost_usd)}` : ""}. Use the left and right arrow keys to read each message.`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <LineKey series="with" /> {SERIES.with}
          </span>
          <span className="flex items-center gap-1.5">
            <LineKey series="without" /> {SERIES.without}
          </span>
          {rel && (
            <span className="flex items-center gap-1.5">
              <LineKey series="relevant" /> {SERIES.relevant}
            </span>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? "Hide table" : "Show as table"}
        </Button>
      </div>

      <div className="relative">
        <svg
          ref={svg}
          viewBox={`0 0 ${g.width} ${g.height}`}
          role="img"
          aria-label={summary}
          tabIndex={0}
          className="h-auto w-full rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onKeyDown={onKey}
          onFocus={() => setAt((cur) => cur ?? n)}
          onBlur={() => setAt(null)}
          onPointerLeave={() => setAt(null)}
        >
          {g.yTicks.map((t) => (
            <g key={t.v}>
              <line x1={plot.x0} x2={plot.x1} y1={t.y} y2={t.y} className="stroke-border" strokeWidth={1} />
              <text x={plot.x0 - 8} y={t.y + 4} textAnchor="end" className="fill-muted-foreground text-[12px]">
                {t.label}
              </text>
            </g>
          ))}
          {g.withPts.map((p) => (
            <text key={p.turn} x={p.x} y={plot.y1 + 20} textAnchor="middle" className="fill-muted-foreground text-[12px]">
              {p.turn === 0 ? "start" : p.turn}
            </text>
          ))}
          <text x={(plot.x0 + plot.x1) / 2} y={g.height - 4} textAnchor="middle" className="fill-muted-foreground text-[12px]">
            Message
          </text>

          {at !== null && <line x1={g.withPts[at].x} x2={g.withPts[at].x} y1={plot.y0} y2={plot.y1} className="stroke-muted-foreground" strokeWidth={1} />}

          <polyline points={pts(g.withoutPts)} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: KEY.without }} />
          <polyline points={pts(g.withPts)} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: KEY.with }} />
          {rel && <polyline points={pts(rel)} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: KEY.relevant }} />}

          {ends.map(({ p, c, label }, k) => (
            <g key={label}>
              {Math.abs(labelY[k] - (p.y + 4)) > 2 && <line x1={p.x + 5} y1={p.y} x2={p.x + 11} y2={labelY[k] - 4} className="stroke-muted-foreground" strokeWidth={1} />}
              <circle cx={p.x} cy={p.y} r={4} style={{ fill: c, stroke: "var(--card)" }} strokeWidth={2} />
              <text x={p.x + 13} y={labelY[k]} className="fill-muted-foreground text-[12px]">
                {label}
              </text>
            </g>
          ))}
          {w && o && at !== null && at < n && (
            <>
              <circle cx={w.x} cy={w.y} r={4} style={{ fill: KEY.with, stroke: "var(--card)" }} strokeWidth={2} />
              <circle cx={o.x} cy={o.y} r={4} style={{ fill: KEY.without, stroke: "var(--card)" }} strokeWidth={2} />
              {r && <circle cx={r.x} cy={r.y} r={4} style={{ fill: KEY.relevant, stroke: "var(--card)" }} strokeWidth={2} />}
            </>
          )}
          {/* a generous hit area: the pointer only has to be near the message, not on a 2px line */}
          <rect x={plot.x0 - 20} y={plot.y0} width={plot.x1 - plot.x0 + 40} height={plot.y1 - plot.y0 + 24} fill="transparent" onPointerMove={onMove} />
        </svg>

        {w && o && at !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 min-w-44 -translate-x-1/2 rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
            style={{ left: `${Math.min(78, Math.max(14, (w.x / g.width) * 100))}%` }}
          >
            <p className="mb-1 text-xs text-muted-foreground">{at === 0 ? "Before the first message" : `After message ${at}`}</p>
            {(
              [
                ["with", w.v],
                ["without", o.v],
                ...(r ? ([["relevant", r.v]] as const) : []),
              ] as const
            ).map(([s, v]) => (
              <p key={s} className="flex items-center gap-2">
                <LineKey series={s} />
                <span className="font-semibold tabular-nums">{money(v)}</span>
                <span className="text-muted-foreground">{SERIES[s]}</span>
              </p>
            ))}
            {at > 0 && <p className="mt-1 text-xs text-muted-foreground">Difference so far: {signedMoney(w.v - o.v)}</p>}
          </div>
        )}
      </div>

      {table && (
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 font-normal">After message</th>
              <th className="py-1 text-right font-normal">{SERIES.without}</th>
              <th className="py-1 text-right font-normal">{SERIES.with}</th>
              {rel && <th className="py-1 text-right font-normal">{SERIES.relevant}</th>}
              <th className="py-1 text-right font-normal">Difference</th>
            </tr>
          </thead>
          <tbody>
            {g.withPts.slice(1).map((p, i) => (
              <tr key={p.turn} className="border-t">
                <td className="py-1">{p.turn}</td>
                <td className="py-1 text-right">{money(g.withoutPts[i + 1].v)}</td>
                <td className="py-1 text-right">{money(p.v)}</td>
                {rel && <td className="py-1 text-right">{rel[i + 1] ? money(rel[i + 1].v) : "n/a"}</td>}
                <td className="py-1 text-right">{signedMoney(p.v - g.withoutPts[i + 1].v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
