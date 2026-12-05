"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles } from "lucide-react";

const SUGGESTIONS = [
  "Find 30 law firms in Helsinki",
  "What's due today?",
  "Which leads replied this week?",
  "How is my pipeline doing?",
];

/** ⌘K anywhere: ask the assistant. */
export function CommandBar() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => ref.current?.focus(), 10);
  }, [open]);

  if (!open) return null;
  const go = (text: string) => {
    if (!text.trim()) return;
    setOpen(false);
    setQ("");
    router.push(`/assistant?q=${encodeURIComponent(text.trim())}`);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 px-4 pt-[14vh] backdrop-blur-[2px]" onClick={() => setOpen(false)}>
      <div className="fade-up w-full max-w-[620px] overflow-hidden rounded-[18px] bg-[var(--color-elevated)] shadow-[var(--shadow-pop)]" onClick={(e) => e.stopPropagation()}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go(q);
          }}
          className="flex items-center gap-3 px-4 py-3.5"
        >
          <Sparkles size={19} className="text-[var(--color-accent)]" />
          <input
            ref={ref}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ask anything or tell me what to do…"
            className="flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--color-tertiary)]"
          />
          <button className="grid h-7 w-7 place-items-center rounded-full bg-[var(--color-accent)] text-white disabled:opacity-30" disabled={!q.trim()}>
            <ArrowUp size={15} strokeWidth={2.5} />
          </button>
        </form>
        <div className="border-t hairline p-1.5">
          {SUGGESTIONS.map((s) => (
            <button key={s} onClick={() => go(s)} className="block w-full rounded-[10px] px-3 py-2 text-left text-[14px] text-[var(--color-secondary)] hover:bg-[var(--color-fill-2)] hover:text-[var(--color-label)]">
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
