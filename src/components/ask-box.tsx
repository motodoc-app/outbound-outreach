"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowUp, Sparkles } from "lucide-react";

export function AskBox({ placeholder = "Describe what you want… e.g. “Find 30 law firms in Germany for my content service and start outreach”" }: { placeholder?: string }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) router.push(`/assistant?q=${encodeURIComponent(q.trim())}`);
      }}
      className="card flex items-center gap-3 px-4 py-3"
    >
      <Sparkles size={18} className="shrink-0 text-[var(--color-accent)]" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--color-tertiary)]" />
      <button disabled={!q.trim()} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--color-accent)] text-white transition-opacity disabled:opacity-25" aria-label="Ask">
        <ArrowUp size={16} strokeWidth={2.5} />
      </button>
    </form>
  );
}
