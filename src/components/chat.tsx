"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Check, RotateCcw, Sparkles } from "lucide-react";
import { clearChat, sendChat } from "@/app/actions";
import { cx } from "./ui";

type Msg = { id: string; role: "user" | "assistant"; content: string; actions: { tool: string; summary: string }[] };

const STARTERS = [
  "New workspace: I sell content writing to law firms. Find 30 in Germany and run outreach on autopilot",
  "Set up a separate workspace for car repair garages in Tampere, Finland, 25 leads",
  "What do I need to do today?",
  "Who replied? Draft answers for them",
  "Summarise how my pipeline is doing this month",
  "Which leads have the highest score but haven't been contacted?",
  "Rewrite the first email for my top lead to be shorter",
];

/** Turns **bold**, links and bullet lines into simple markup. */
function Rich({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const bullet = /^\s*[-•*]\s+/.test(line);
        const num = /^\s*\d+[.)]\s+/.test(line);
        const content = line.replace(/^\s*[-•*]\s+/, "");
        const parts = content.split(/(\*\*[^*]+\*\*|\/(?:leads|campaigns|today|pipeline)\/?[\w-]*)/g).map((p, j) => {
          if (p.startsWith("**")) return <strong key={j}>{p.slice(2, -2)}</strong>;
          if (/^\/(leads|campaigns|today|pipeline)/.test(p)) return <a key={j} href={p} className="text-[var(--color-accent)] hover:underline">{p}</a>;
          return p;
        });
        if (!line.trim()) return <div key={i} className="h-1" />;
        return (
          <div key={i} className={cx(bullet && "flex gap-2 pl-1", num && "pl-1")}>
            {bullet && <span className="text-[var(--color-tertiary)]">•</span>}
            <span>{parts}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Chat({ initial, autoAsk, configured }: { initial: Msg[]; autoAsk?: string; configured: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [input, setInput] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const bottom = useRef<HTMLDivElement>(null);
  const asked = useRef(false);

  useEffect(() => {
    setMsgs(initial);
  }, [initial]);
  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise from scrollIntoView, which React would treat as a cleanup.
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, pending]);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t || pending) return;
    setInput("");
    setMsgs((m) => [...m, { id: `tmp-${Date.now()}`, role: "user", content: t, actions: [] }]);
    start(async () => {
      await sendChat(t);
      router.refresh();
    });
  };

  useEffect(() => {
    if (autoAsk && !asked.current) {
      asked.current = true;
      router.replace("/assistant");
      ask(autoAsk);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAsk]);

  return (
    <div className="card flex h-[calc(100vh-210px)] min-h-[460px] flex-col overflow-hidden">
      <div className="scroll-thin flex-1 space-y-5 overflow-y-auto px-5 py-6 md:px-8">
        {!configured && (
          <div className="rounded-[12px] bg-[var(--color-orange-soft)] px-4 py-3 text-[13.5px] text-[var(--color-orange)]">
            The assistant needs an AI key. Add ANTHROPIC_API_KEY (or OPENAI_API_KEY) to your .env and restart. See Settings → Integrations.
          </div>
        )}
        {msgs.length === 0 && (
          <div className="mx-auto max-w-xl pt-8 text-center">
            <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-[14px] bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
              <Sparkles size={22} />
            </div>
            <div className="text-[20px] font-semibold tracking-[-0.015em]">What should we work on?</div>
            <p className="mt-1.5 text-[14px] text-[var(--color-secondary)]">Describe who you want to reach and what you sell. I set up the workspace, find and verify the leads, research them, write the outreach and run the follow-ups.</p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              {STARTERS.map((s) => (
                <button key={s} onClick={() => ask(s)} className="rounded-[12px] bg-[var(--color-fill-2)] px-3.5 py-2.5 text-left text-[13.5px] hover:bg-[var(--color-fill)]">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="fade-up flex justify-end">
              <div className="max-w-[78%] rounded-[18px] rounded-br-[6px] bg-[var(--color-accent)] px-4 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap text-white">{m.content}</div>
            </div>
          ) : (
            <div key={m.id} className="fade-up flex gap-3">
              <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
                <Sparkles size={14} />
              </div>
              <div className="min-w-0 max-w-[85%] text-[14.5px] leading-relaxed">
                {m.actions.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {m.actions.map((a, i) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded-full bg-[var(--color-fill-2)] px-2.5 py-1 text-[12px] text-[var(--color-secondary)]">
                        <Check size={12} className="text-[var(--color-green)]" /> {a.summary}
                      </span>
                    ))}
                  </div>
                )}
                <Rich text={m.content} />
              </div>
            </div>
          ),
        )}
        {pending && (
          <div className="flex gap-3">
            <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
              <Sparkles size={14} />
            </div>
            <div className="typing flex items-center gap-1 pt-2 text-[var(--color-tertiary)]">
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
            </div>
          </div>
        )}
        <div ref={bottom} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="flex items-end gap-2 border-t hairline p-3"
      >
        {msgs.length > 0 && (
          <button type="button" onClick={() => start(async () => { await clearChat(); setMsgs([]); })} className="btn btn-secondary h-10 w-10 shrink-0 !px-0" title="New conversation">
            <RotateCcw size={15} />
          </button>
        )}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(input);
            }
          }}
          rows={1}
          placeholder="Message the assistant…"
          className="input max-h-40 min-h-10 flex-1 !rounded-[20px] !py-2.5"
        />
        <button disabled={!input.trim() || pending} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--color-accent)] text-white disabled:opacity-30">
          <ArrowUp size={18} strokeWidth={2.5} />
        </button>
      </form>
    </div>
  );
}
