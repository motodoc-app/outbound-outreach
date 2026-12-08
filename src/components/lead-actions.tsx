"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, MessageSquareReply, Plus, RefreshCw, Rocket, Search, Star, UserSearch } from "lucide-react";
import { addNote, enrol, findDecisionMakerAction, logReply, makePrimary, moveStage, redraftLead, reResearch, saveContact } from "@/app/actions";
import { STAGES, type Contact, type Stage } from "@/db/schema";
import { EmailBadge, STAGE_META, cx } from "./ui";
import { run } from "./toast";

export function LeadActions({ lead }: { lead: { id: string; stage: Stage; enrolled: boolean; dealValue: number | null; hasDrafts: boolean } }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const router = useRouter();
  const go = (key: string, p: () => Promise<unknown>) => {
    setBusy(key);
    start(async () => {
      await p();
      setBusy(null);
      router.refresh();
    });
  };
  const spin = (k: string) => busy === k && <Loader2 size={14} className="animate-spin" />;

  const changeStage = (s: Stage) => {
    setMenu(false);
    let reason: string | undefined;
    let value: number | null | undefined;
    if (s === "lost" || s === "disqualified") reason = prompt("Reason (optional)") ?? undefined;
    if (s === "won") {
      const v = prompt("Deal value (optional, number)", lead.dealValue ? String(lead.dealValue) : "");
      value = v ? Number(v.replace(/[^\d.]/g, "")) || null : undefined;
    }
    go("stage", () => run(moveStage(lead.id, s, reason, value), `Moved to ${STAGE_META[s].label}`));
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {lead.stage === "qualified" && !lead.enrolled && (
        <button className="btn btn-primary" disabled={pending || !lead.hasDrafts} onClick={() => go("enrol", () => run(enrol([lead.id])))}>
          {spin("enrol") || <Rocket size={14} />} Start outreach
        </button>
      )}
      <div className="relative">
        <button className="btn btn-secondary" onClick={() => setMenu((m) => !m)}>
          {spin("stage")} {STAGE_META[lead.stage].label} <ChevronDown size={13} />
        </button>
        {menu && (
          <div className="fade-up absolute right-0 z-30 mt-1 w-52 rounded-[14px] bg-[var(--color-elevated)] p-1.5 shadow-[var(--shadow-pop)]">
            <div className="px-2.5 pt-1 pb-1.5 text-[11.5px] text-[var(--color-tertiary)]">Move to</div>
            {STAGES.map((s) => (
              <button key={s} onClick={() => changeStage(s)} className={cx("flex w-full items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-[13.5px] hover:bg-[var(--color-fill-2)]", s === lead.stage && "font-semibold")}>
                <span className="h-2 w-2 rounded-full" style={{ background: `var(--color-${({ blue: "accent", gray: "tertiary" } as Record<string, string>)[STAGE_META[s].tone] ?? STAGE_META[s].tone})` }} />
                {STAGE_META[s].label}
                {s === "won" && <span className="ml-auto text-[11px] text-[var(--color-tertiary)]">close</span>}
                {s === "lost" && <span className="ml-auto text-[11px] text-[var(--color-tertiary)]">close</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <button className="btn btn-secondary" onClick={() => setReplyOpen((o) => !o)} title="Paste a reply you got (LinkedIn, phone, email)">
        <MessageSquareReply size={14} /> Log reply
      </button>
      <button className="btn btn-secondary" disabled={pending} onClick={() => go("dm", () => run(findDecisionMakerAction(lead.id)))} title="Search the web for the owner / decision maker and their LinkedIn">
        {spin("dm") || <UserSearch size={14} />} Find decision maker
      </button>
      <button className="btn btn-secondary" disabled={pending} onClick={() => go("research", () => run(reResearch(lead.id)))} title="Re-crawl, re-verify and re-score">
        {spin("research") || <Search size={14} />} Research again
      </button>
      <button className="btn btn-secondary" disabled={pending} onClick={() => go("redraft", () => run(redraftLead(lead.id)))} title="Rewrite all unsent messages">
        {spin("redraft") || <RefreshCw size={14} />} Rewrite messages
      </button>
      {replyOpen && (
        <form
          className="fade-up mt-1 flex w-full gap-2"
          action={(f) => {
            setReplyOpen(false);
            go("reply", () => run(logReply(lead.id, String(f.get("text") ?? ""))));
          }}
        >
          <textarea name="text" required rows={3} placeholder="Paste or summarise their reply. It stops the sequence, gets classified, and an answer is drafted for you." className="input flex-1" />
          <button className="btn btn-primary self-end">Save</button>
        </form>
      )}
    </div>
  );
}

export function NoteBox({ leadId }: { leadId: string }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        start(async () => {
          await run(addNote(leadId, text));
          setText("");
        });
      }}
      className="flex gap-2"
    >
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note…" className="input !py-2" />
      <button className="btn btn-secondary" disabled={pending || !text.trim()}>Add</button>
    </form>
  );
}

type C = Omit<Contact, "createdAt"> & { createdAt?: undefined };

export function ContactList({ leadId, contacts }: { leadId: string; contacts: C[] }) {
  const [adding, setAdding] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div>
      {contacts.length === 0 && <p className="text-[13.5px] text-[var(--color-secondary)]">No contacts found yet.</p>}
      <ul className="space-y-3">
        {contacts.map((c) => (
          <li key={c.id} className="flex items-start gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--color-fill)] text-[12.5px] font-semibold">
              {(c.name ?? c.email ?? "?").slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1 text-[13.5px]">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-medium">{c.name ?? "Shared inbox"}</span>
                {c.isPrimary && <Star size={12} className="shrink-0 fill-[var(--color-orange)] text-[var(--color-orange)]" aria-label="Primary contact" />}
              </div>
              {c.title && <div className="truncate text-[12.5px] text-[var(--color-secondary)]">{c.title}</div>}
              {c.email && (
                <div className="mt-0.5 flex items-center gap-1.5">
                  <a href={`mailto:${c.email}`} className="truncate text-[12.5px] text-[var(--color-accent)]">{c.email}</a>
                  <EmailBadge status={c.emailStatus} />
                </div>
              )}
              <div className="mt-0.5 flex gap-3 text-[12.5px]">
                {c.phone && <a href={`tel:${c.phone}`} className="text-[var(--color-accent)]">{c.phone}</a>}
                {c.linkedinUrl && <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="text-[var(--color-accent)]">LinkedIn</a>}
                {!c.isPrimary && (
                  <button className="text-[var(--color-secondary)] hover:text-[var(--color-accent)]" disabled={pending} onClick={() => start(async () => void (await run(makePrimary(c.id), "Primary contact updated")))}>
                    Make primary
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          className="fade-up mt-4 space-y-2 border-t hairline pt-4"
          action={(f) =>
            start(async () => {
              await run(saveContact(leadId, f));
              setAdding(false);
            })
          }
        >
          <div className="grid grid-cols-2 gap-2">
            <input name="name" placeholder="Name" className="input !py-2" />
            <input name="title" placeholder="Title" className="input !py-2" />
          </div>
          <input name="email" type="email" placeholder="Email (verified on save)" className="input !py-2" />
          <div className="grid grid-cols-2 gap-2">
            <input name="phone" placeholder="Phone" className="input !py-2" />
            <input name="linkedinUrl" placeholder="LinkedIn URL" className="input !py-2" />
          </div>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="primary" defaultChecked={contacts.length === 0} className="accent-[var(--color-accent)]" /> Primary contact</label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-plain btn-sm" onClick={() => setAdding(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={pending}>{pending && <Loader2 size={13} className="animate-spin" />} Save</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setAdding(true)} className="btn btn-plain btn-sm mt-3 -ml-2"><Plus size={14} /> Add person</button>
      )}
    </div>
  );
}

