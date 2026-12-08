"use client";

import { useState, useTransition } from "react";
import { Loader2, Play, Plus, RefreshCw, Rocket, Trash2, X } from "lucide-react";
import { deleteCampaign, enrolCampaign, redraftCampaign, runCampaign, updateCampaign } from "@/app/actions";
import { CHANNELS, type Campaign, type Channel, type SequenceStep } from "@/db/schema";
import { CHANNEL_META, ChannelIcon } from "./ui";
import { run } from "./toast";

export function CampaignActions({ id, running, toEnrol }: { id: string; running: boolean; toEnrol: number }) {
  const [pending, start] = useTransition();
  return (
    <>
      <button className="btn btn-secondary" disabled={running || pending} onClick={() => start(async () => void (await run(runCampaign(id), "Finding more leads…")))}>
        {running ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} />} {running ? "Working…" : "Find more leads"}
      </button>
      <button className="btn btn-primary" disabled={!toEnrol || pending} onClick={() => start(async () => void (await run(enrolCampaign(id))))} title="Schedules every drafted touch, starting today">
        <Rocket size={15} /> Start outreach{toEnrol ? ` (${toEnrol})` : ""}
      </button>
    </>
  );
}

export function CampaignSettings({ campaign: c, smtp }: { campaign: Campaign; smtp: boolean }) {
  const [seq, setSeq] = useState<SequenceStep[]>(c.sequence);
  const [pending, start] = useTransition();
  const [autoSend, setAutoSend] = useState(c.autoSend);
  const [autoEnrol, setAutoEnrol] = useState(c.autoEnrol);
  const set = (i: number, p: Partial<SequenceStep>) => setSeq((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <section className="card p-5">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="section-title">Sequence</h2>
          <div className="flex gap-2">
            <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => start(async () => void (await run(redraftCampaign(c.id))))} title="Rewrite unsent messages for all open leads">
              <RefreshCw size={13} /> Rewrite drafts
            </button>
            <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => start(async () => void (await run(updateCampaign(c.id, { sequence: seq }))))}>
              Save
            </button>
          </div>
        </div>
        <p className="mb-4 text-[13px] text-[var(--color-secondary)]">Touches stop automatically when a lead replies. Days are counted from the day outreach starts; weekends are skipped.</p>
        <ol className="space-y-2">
          {seq.map((s, i) => (
            <li key={i} className="flex items-center gap-2.5 rounded-[12px] bg-[var(--color-fill-2)] p-2">
              <ChannelIcon channel={s.channel} />
              <div className="flex items-center gap-1 text-[12.5px] text-[var(--color-secondary)]">
                Day
                <input type="number" min={0} value={s.day} onChange={(e) => set(i, { day: Number(e.target.value) })} className="input !w-14 !px-2 !py-1 text-center" />
              </div>
              <select value={s.channel} onChange={(e) => set(i, { channel: e.target.value as Channel })} className="input !w-auto !py-1 text-[13px]">
                {CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>{CHANNEL_META[ch].label}</option>
                ))}
              </select>
              <input value={s.goal} onChange={(e) => set(i, { goal: e.target.value })} className="input min-w-0 flex-1 !py-1 text-[13px]" placeholder="Goal of this touch" />
              <button onClick={() => setSeq((x) => x.filter((_, j) => j !== i))} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--color-tertiary)] hover:bg-[var(--color-fill)]" aria-label="Remove step">
                <X size={14} />
              </button>
            </li>
          ))}
        </ol>
        <button onClick={() => setSeq((s) => [...s, { day: (s.at(-1)?.day ?? 0) + 3, channel: "email", goal: "Follow-up" }])} className="btn btn-plain btn-sm mt-2">
          <Plus size={14} /> Add step
        </button>
      </section>

      <section className="card p-5">
        <h2 className="section-title mb-4">Settings</h2>
        <form
          className="space-y-4"
          action={(f) =>
            start(async () => {
              await run(
                updateCampaign(c.id, {
                  targetCount: Number(f.get("targetCount")),
                  minScore: Number(f.get("minScore")),
                  criteria: String(f.get("criteria") ?? ""),
                  decisionMakers: String(f.get("decisionMakers") ?? ""),
                  language: String(f.get("language") ?? "auto"),
                  autoSend,
                  autoEnrol,
                }),
              );
            })
          }
        >
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-[14px] font-medium">Autopilot</span>
              <span className="block text-[12.5px] text-[var(--color-secondary)]">Start follow-ups for every lead as soon as it qualifies.</span>
            </span>
            <button
              type="button"
              onClick={() => setAutoEnrol((v) => !v)}
              className={`relative mt-0.5 h-[28px] w-[46px] shrink-0 rounded-full transition-colors ${autoEnrol ? "bg-[var(--color-green)]" : "bg-[var(--color-fill)]"}`}
              aria-pressed={autoEnrol}
              aria-label="Autopilot"
            >
              <span className={`absolute top-[2px] h-6 w-6 rounded-full bg-white shadow transition-all ${autoEnrol ? "left-[20px]" : "left-[2px]"}`} />
            </button>
          </label>
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-[14px] font-medium">Send emails automatically</span>
              <span className="block text-[12.5px] text-[var(--color-secondary)]">
                {smtp ? "Due emails go out during working hours, within your daily limit." : "Connect SMTP in Settings to enable."}
              </span>
            </span>
            <button
              type="button"
              disabled={!smtp}
              onClick={() => setAutoSend((v) => !v)}
              className={`relative mt-0.5 h-[28px] w-[46px] shrink-0 rounded-full transition-colors disabled:opacity-40 ${autoSend ? "bg-[var(--color-green)]" : "bg-[var(--color-fill)]"}`}
              aria-pressed={autoSend}
            >
              <span className={`absolute top-[2px] h-6 w-6 rounded-full bg-white shadow transition-all ${autoSend ? "left-[20px]" : "left-[2px]"}`} />
            </button>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Target leads</label>
              <input name="targetCount" type="number" defaultValue={c.targetCount} className="input" />
            </div>
            <div>
              <label className="label">Minimum score</label>
              <input name="minScore" type="number" defaultValue={c.minScore} className="input" />
            </div>
          </div>
          <div>
            <label className="label">Language</label>
            <input name="language" defaultValue={c.language} className="input" placeholder="auto" />
          </div>
          <div>
            <label className="label">Who to reach</label>
            <input name="decisionMakers" defaultValue={c.decisionMakers} className="input" />
          </div>
          <div>
            <label className="label">Criteria</label>
            <textarea name="criteria" rows={2} defaultValue={c.criteria} className="input" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                if (confirm("Delete this campaign? Leads you've already contacted are kept.")) start(() => deleteCampaign(c.id));
              }}
            >
              <Trash2 size={13} /> Delete
            </button>
            <button className="btn btn-primary btn-sm" disabled={pending}>Save settings</button>
          </div>
        </form>
      </section>
    </div>
  );
}
