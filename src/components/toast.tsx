"use client";

import { useEffect, useState } from "react";

type T = { id: number; text: string; error?: boolean };
let push: ((t: Omit<T, "id">) => void) | null = null;

/** toast("Saved") from any client component. */
export function toast(text: string, error = false) {
  push?.({ text, error });
}

export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    push = (t) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { ...t, id }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.error ? 6000 : 3000);
    };
    return () => {
      push = null;
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 md:bottom-6">
      {items.map((t) => (
        <div
          key={t.id}
          className={`fade-up pointer-events-auto max-w-[90vw] rounded-full px-4 py-2.5 text-[13.5px] font-medium shadow-[var(--shadow-pop)] ${
            t.error ? "bg-[var(--color-red)] text-white" : "bg-[var(--color-label)] text-[var(--color-bg)]"
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Run a server action and toast its result. */
export async function run(p: Promise<{ ok: boolean; message?: string; error?: string } | void>, okText?: string) {
  try {
    const r = await p;
    if (r && !r.ok) toast(r.error ?? "Something went wrong", true);
    else if (r?.message || okText) toast(r?.message ?? okText!);
    return r;
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), true);
  }
}
