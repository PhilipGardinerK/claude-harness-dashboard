"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SCENARIOS } from "@/lib/scenarios";
import { MAX_TURN_CHARS, MAX_TURNS, MIN_TURNS } from "@/lib/validate";

/** The messages of a conversation test, one box each. */
export function TurnsEditor({ turns, onChange, disabled }: { turns: string[]; onChange: (turns: string[]) => void; disabled?: boolean }) {
  const [pickKey, setPickKey] = useState(0); // bumping it puts the picker back to its prompt
  const set = (i: number, v: string) => onChange(turns.map((t, j) => (j === i ? v : t)));
  return (
    <div className="space-y-2">
      <Label>The conversation</Label>
      <p className="text-xs text-muted-foreground">
        Each message is sent after the last is answered. {MIN_TURNS} to {MAX_TURNS} messages; a longer conversation costs more.
      </p>
      <Select
        key={pickKey}
        onValueChange={(id) => {
          const s = SCENARIOS.find((x) => x.id === id);
          if (s) onChange([...s.turns]);
          setPickKey((k) => k + 1);
        }}
      >
        <SelectTrigger className="w-full" aria-label="Start from an example conversation" disabled={disabled}>
          <SelectValue placeholder="Start from an example conversation…" />
        </SelectTrigger>
        <SelectContent>
          {SCENARIOS.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.title} ({s.turns.length} messages)
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <ol className="space-y-2">
        {turns.map((t, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <span className="mt-2 w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
            <Textarea
              aria-label={`Message ${i + 1}`}
              rows={2} className="min-h-12 flex-1"
              maxLength={MAX_TURN_CHARS}
              placeholder={i === 0 ? "Start with the first thing you would ask…" : "…then what you would say next"}
              value={t}
              disabled={disabled}
              onChange={(e) => set(i, e.target.value)}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`Remove message ${i + 1}`}
              disabled={disabled || turns.length <= MIN_TURNS}
              onClick={() => onChange(turns.filter((_, j) => j !== i))}
            >
              <X />
            </Button>
          </li>
        ))}
      </ol>
      <Button type="button" size="sm" variant="outline" disabled={disabled || turns.length >= MAX_TURNS} onClick={() => onChange([...turns, ""])}>
        <Plus /> Add a message
      </Button>
    </div>
  );
}
