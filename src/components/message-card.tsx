"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Check, Clock, Copy, ExternalLink, Loader2, Mail, Phone, Send, SkipForward, Wand2 } from "lucide-react";
import type { Channel } from "@/db/schema";
import { aiRewrite, markDone, saveMessage, sendNow, skip, snooze } from "@/app/actions";
import { Badge, CHANNEL_META, ChannelIcon, dueLabel, linkedinSearchUrl, cx } from "./ui";
import { run, toast } from "./toast";

type M = {
  id: string;
  leadId: string;
  step: number;
  day: number;
  channel: Channel;
  subject: string | null;
  body: string;
  status: string;
  dueAt: Date | string | null;
  sentAt: Date | string | null;
  outcome: string | null;
  error: string | null;
};

const OUTCOMES: [string, string][] = [
  ["no_answer", "No answer"],
  ["voicemail", "Voicemail"],
  ["callback", "Call back"],
  ["interested", "Interested"],
  ["meeting", "Meeting booked"],
  ["not_interested", "Not interested"],
  ["wrong_number", "Wrong number"],
];

export function MessageCard({
  message: m,
  to,
  lead,
  smtp,
  readOnly,
  showLead,
}: {
  message: M;
  to?: { name?: string | null; email?: string | null; phone?: string | null; linkedin?: string | null };
  lead: { companyName: string; linkedinUrl?: string | null; city?: string | null };
  smtp: boolean;
  readOnly?: boolean;
  showLead?: boolean;
}) {
  const [subject, setSubject] = useState(m.subject ?? "");
  const [body, setBody] = useState(m.body);
  const [ask, setAsk] = useState("");
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    setSubject(m.subject ?? "");
    setBody(m.body);
  }, [m.subject, m.body]);

  const dirty = subject !== (m.subject ?? "") || body !== m.body;
  const save = () => dirty && start(async () => void (await saveMessage(m.id, m.channel === "email" ? subject : null, body)));
  const act = (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    start(async () => {
      if (dirty) await saveMessage(m.id, m.channel === "email" ? subject : null, body);
      await fn();
      setBusy(null);
    });
  };
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast("Copied");
  };
  const meta = CHANNEL_META[m.channel];
  const phone = to?.phone?.replace(/[^\d+]/g, "");
  const linkedin = to?.linkedin || (m.channel === "linkedin_connect" || m.channel === "linkedin_dm" ? null : lead.linkedinUrl);
  const overdue = m.dueAt && new Date(m.dueAt) < new Date(new Date().setHours(0, 0, 0, 0));
  const spin = (k: string) => busy === k && <Loader2 size={13} className="animate-spin" />;

  return (
    <div id={m.id} className={cx("rounded-[16px] border hairline p-4", readOnly && "opacity-75")}>
      <div className="mb-3 flex items-center gap-3">
        <ChannelIcon channel={m.channel} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[14px] font-medium">
            {showLead ? (
              <Link href={`/leads/${m.leadId}`} className="truncate hover:text-[var(--color-accent)]">{lead.companyName}</Link>
            ) : (
              m.day === -1 ? "Answer to their reply" : meta.label
            )}
          </div>
          <div className="truncate text-[12.5px] text-[var(--color-secondary)]">
            {m.day === -1 ? (showLead ? "Answer to their reply" : "Check, then send") : showLead ? meta.label : `Step ${m.step + 1} · day ${m.day}`}
            {to?.name ? ` · ${to.name}` : ""}
            {m.channel === "email" && to?.email ? ` · ${to.email}` : ""}
          </div>
        </div>
        {m.status === "scheduled" && <Badge tone={overdue ? "red" : "blue"}><Clock size={11} /> {dueLabel(m.dueAt)}</Badge>}
        {m.status === "draft" && <Badge>Draft</Badge>}
        {m.status === "sent" && <Badge tone="green"><Check size={11} /> Sent</Badge>}
        {m.status === "done" && <Badge tone="green"><Check size={11} /> Done{m.outcome ? ` · ${m.outcome.replace(/_/g, " ")}` : ""}</Badge>}
        {m.status === "skipped" && <Badge>Skipped</Badge>}
        {m.status === "failed" && <Badge tone="red">Failed</Badge>}
      </div>

      {m.error && m.status === "failed" && <div className="mb-2 rounded-[10px] bg-[var(--color-red-soft)] px-3 py-2 text-[12.5px] text-[var(--color-red)]">{m.error}</div>}

      {m.channel === "email" && (
        <input value={subject} onChange={(e) => setSubject(e.target.value)} onBlur={save} disabled={readOnly} placeholder="Subject" className="input mb-2 !py-2 font-medium" />
      )}
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onBlur={save}
        disabled={readOnly}
        rows={Math.min(14, Math.max(3, body.split("\n").length + Math.floor(body.length / 90)))}
        className="input text-[14px]"
      />
      {m.channel === "linkedin_connect" && <div className={cx("mt-1 text-right text-[11.5px]", body.length > 300 ? "text-[var(--color-red)]" : "text-[var(--color-tertiary)]")}>{body.length}/300</div>}

      {!readOnly && (
        <>
          <div className="mt-2 flex items-center gap-2">
            <Wand2 size={14} className="shrink-0 text-[var(--color-purple)]" />
            <input
              value={ask}
              onChange={(e) => setAsk(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && ask.trim()) {
                  e.preventDefault();
                  act("ai", async () => {
                    const r = await aiRewrite(m.id, ask);
                    if (r.ok) {
                      setSubject(r.subject);
                      setBody(r.body);
                      setAsk("");
                      toast("Rewritten");
                    } else toast(r.error, true);
                  });
                }
              }}
              placeholder="Ask AI to change it… e.g. “shorter”, “mention their reviews”, “in English”"
              className="min-w-0 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-[var(--color-tertiary)]"
            />
            {spin("ai")}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t hairline pt-3">
            {m.channel === "email" && (
              <>
                {smtp ? (
                  <button className="btn btn-primary btn-sm" disabled={pending || !to?.email} onClick={() => act("send", () => run(sendNow(m.id)))}>
                    {spin("send") || <Send size={13} />} Send now
                  </button>
                ) : (
                  <a
                    className="btn btn-primary btn-sm"
                    href={`mailto:${to?.email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                    onClick={() => setTimeout(() => act("done", () => run(markDone(m.id), "Marked as sent")), 400)}
                  >
                    <Mail size={13} /> Open in Mail
                  </a>
                )}
                <button className="btn btn-secondary btn-sm" onClick={() => copy(`${subject}\n\n${body}`)}><Copy size={13} /> Copy</button>
                {smtp && <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => act("done", () => run(markDone(m.id), "Marked as sent"))}>Sent elsewhere</button>}
              </>
            )}

            {(m.channel === "linkedin_connect" || m.channel === "linkedin_dm") && (
              <>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    void copy(body);
                    window.open(to?.linkedin || linkedinSearchUrl(lead.companyName), "_blank");
                  }}
                >
                  <ExternalLink size={13} /> Copy & open {to?.linkedin ? "profile" : "LinkedIn search"}
                </button>
                <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => act("done", () => run(markDone(m.id), "Done"))}>
                  {spin("done") || <Check size={13} />} Mark done
                </button>
              </>
            )}

            {m.channel === "call" && (
              <>
                {phone ? (
                  <a className="btn btn-primary btn-sm" href={`tel:${phone}`}><Phone size={13} /> Call {to?.phone}</a>
                ) : (
                  <span className="text-[12.5px] text-[var(--color-tertiary)]">No phone number</span>
                )}
                <span className="mx-1 h-5 w-px bg-[var(--color-separator)]" />
                <span className="text-[12px] text-[var(--color-tertiary)]">Outcome:</span>
                {OUTCOMES.map(([k, label]) => (
                  <button key={k} className="btn btn-secondary btn-sm" disabled={pending} onClick={() => act(k, () => run(markDone(m.id, k), "Call logged"))}>
                    {spin(k)} {label}
                  </button>
                ))}
              </>
            )}

            {(m.channel === "sms" || m.channel === "whatsapp") && (
              <>
                {phone && (
                  <a
                    className="btn btn-primary btn-sm"
                    target="_blank"
                    rel="noreferrer"
                    href={m.channel === "sms" ? `sms:${phone}?&body=${encodeURIComponent(body)}` : `https://wa.me/${phone.replace(/^\+/, "")}?text=${encodeURIComponent(body)}`}
                  >
                    <ExternalLink size={13} /> Open {meta.label}
                  </a>
                )}
                <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => act("done", () => run(markDone(m.id), "Done"))}>
                  <Check size={13} /> Mark done
                </button>
              </>
            )}

            {m.status === "scheduled" && (
              <div className="ml-auto flex gap-1">
                <button className="btn btn-plain btn-sm" disabled={pending} onClick={() => act("snooze", () => run(snooze(m.id, 1), "Moved to tomorrow"))} title="Do it tomorrow">
                  <Clock size={13} /> Tomorrow
                </button>
                <button className="btn btn-plain btn-sm !text-[var(--color-secondary)]" disabled={pending} onClick={() => act("skip", () => run(skip(m.id), "Skipped"))}>
                  <SkipForward size={13} /> Skip
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
