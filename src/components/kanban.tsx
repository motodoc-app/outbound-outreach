"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import type { Stage } from "@/db/schema";
import { moveStage } from "@/app/actions";
import { dueLabel, ScoreRing, STAGE_META, cx } from "./ui";
import { run } from "./toast";

type CardT = { id: string; company: string; city: string | null; stage: Stage; score: number | null; contact: string | null; value: number | null; nextDue: string | null };
const COLS: Stage[] = ["qualified", "contacted", "replied", "meeting", "won", "lost"];

export function Kanban({ cards }: { cards: CardT[] }) {
  const [, start] = useTransition();
  const [items, move] = useOptimistic(cards, (s, { id, stage }: { id: string; stage: Stage }) => s.map((c) => (c.id === id ? { ...c, stage } : c)));

  const drop = (stage: Stage, id: string) => {
    const card = items.find((c) => c.id === id);
    if (!card || card.stage === stage) return;
    let reason: string | undefined;
    let value: number | null | undefined;
    if (stage === "lost") reason = prompt("Why was it lost? (optional)") ?? undefined;
    if (stage === "won") {
      const v = prompt("Deal value (optional)", card.value ? String(card.value) : "");
      value = v ? Number(v.replace(/[^\d.]/g, "")) || null : undefined;
    }
    start(async () => {
      move({ id, stage });
      await run(moveStage(id, stage, reason, value));
    });
  };

  return (
    <div className="scroll-thin -mx-5 flex gap-3 overflow-x-auto px-5 pb-4 md:-mx-10 md:px-10">
      {COLS.map((stage) => {
        const col = items.filter((c) => c.stage === stage);
        const total = col.reduce((a, c) => a + (c.value ?? 0), 0);
        return (
          <div
            key={stage}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(stage, e.dataTransfer.getData("text/plain"))}
            className="flex w-[260px] shrink-0 flex-col rounded-[18px] bg-[var(--color-fill-2)] p-2"
          >
            <div className="flex items-baseline justify-between px-2 pt-1 pb-2.5">
              <span className="text-[13.5px] font-semibold">{STAGE_META[stage].label}</span>
              <span className="text-[12px] text-[var(--color-tertiary)] tabular-nums">{col.length}{total ? ` · €${total.toLocaleString()}` : ""}</span>
            </div>
            <div className="flex min-h-24 flex-col gap-2">
              {col.map((c) => (
                <Link
                  key={c.id}
                  href={`/leads/${c.id}`}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)}
                  className={cx("card block cursor-grab p-3 active:cursor-grabbing", "transition-transform hover:-translate-y-px")}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium">{c.company}</div>
                      <div className="truncate text-[12px] text-[var(--color-secondary)]">{c.contact ?? c.city ?? ""}</div>
                    </div>
                    <ScoreRing score={c.score} size={28} />
                  </div>
                  {(c.nextDue || c.value) && (
                    <div className="mt-2 flex justify-between text-[11.5px] text-[var(--color-tertiary)]">
                      <span>{c.nextDue ? dueLabel(c.nextDue) : ""}</span>
                      <span>{c.value ? `€${c.value.toLocaleString()}` : ""}</span>
                    </div>
                  )}
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
