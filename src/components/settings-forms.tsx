"use client";

import { useState, useTransition } from "react";
import { Loader2, X } from "lucide-react";
import type { Workspace } from "@/db/schema";
import { addSuppression, deleteWorkspace, removeSuppression, saveWorkspace, testMailboxAction } from "@/app/actions";
import { run } from "./toast";

function Field({ label, name, def, area, placeholder, type = "text", hint }: { label: string; name: string; def?: string | number | null; area?: number; placeholder?: string; type?: string; hint?: string }) {
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      {area ? (
        <textarea id={name} name={name} rows={area} defaultValue={def ?? ""} placeholder={placeholder} className="input" />
      ) : (
        <input id={name} name={name} type={type} defaultValue={def ?? ""} placeholder={placeholder} className="input" />
      )}
      {hint && <p className="mt-1 text-[12px] text-[var(--color-tertiary)]">{hint}</p>}
    </div>
  );
}

export function BusinessForm({ w }: { w: Workspace }) {
  const [pending, start] = useTransition();
  return (
    <form action={(f) => start(async () => void (await run(saveWorkspace(f))))} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Workspace name" name="name" def={w.name} />
        <Field label="Website" name="website" def={w.website} placeholder="yourcompany.com" />
      </div>
      <Field label="What do you sell?" name="offer" def={w.offer} area={3} placeholder="e.g. Online booking and automatic SMS reminders for salons. €49/month, set up in a day." />
      <Field label="Why it matters (results, proof, numbers)" name="valueProp" def={w.valueProp} area={3} placeholder="e.g. Salons using us cut no-shows by 40% and fill 6 more slots a week. Used by 120 salons in Finland." />
      <Field label="Ideal customer" name="idealCustomer" def={w.idealCustomer} area={2} placeholder="e.g. Independent salons with 2–10 chairs that still take bookings by phone" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" name="senderName" def={w.senderName} />
        <Field label="Your title" name="senderTitle" def={w.senderTitle} placeholder="Founder" />
        <Field label="Send from (email)" name="senderEmail" def={w.senderEmail} type="email" hint="Must be the mailbox you connect via SMTP, or an alias of it." />
        <Field label="Booking link" name="calendarLink" def={w.calendarLink} placeholder="https://cal.com/you/15min" />
      </div>
      <Field label="Email signature" name="signature" def={w.signature} area={3} placeholder={"Leave empty to use your name, title and website"} />
      <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
        <Field label="Writing tone" name="tone" def={w.tone} />
        <Field label="Max emails a day" name="dailySendLimit" def={w.dailySendLimit} type="number" hint="30–50 per mailbox is safe." />
      </div>
      <div className="flex justify-end pt-1">
        <button className="btn btn-primary" disabled={pending}>{pending && <Loader2 size={14} className="animate-spin" />} Save</button>
      </div>
    </form>
  );
}

export function SuppressionList({ items }: { items: { id: string; value: string; reason: string }[] }) {
  const [v, setV] = useState("");
  const [pending, start] = useTransition();
  return (
    <div>
      <p className="mb-3 text-[13px] text-[var(--color-secondary)]">Emails and @domains that are never contacted. Unsubscribe and “not interested” replies are added automatically.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            await run(addSuppression(v));
            setV("");
          });
        }}
        className="flex gap-2"
      >
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="name@company.com or @company.com" className="input !py-2" />
        <button className="btn btn-secondary" disabled={pending || !v.trim()}>Add</button>
      </form>
      {items.length > 0 && (
        <ul className="mt-3 divide-y hairline text-[13px]">
          {items.map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-2">
              <span className="flex-1 truncate">{s.value}</span>
              <span className="text-[12px] text-[var(--color-tertiary)]">{s.reason.replace(/_/g, " ")}</span>
              <button onClick={() => start(() => removeSuppression(s.id))} className="grid h-6 w-6 place-items-center rounded-full text-[var(--color-tertiary)] hover:bg-[var(--color-fill)]" aria-label={`Remove ${s.value}`}>
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DangerZone({ name }: { name: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center justify-between gap-4">
      <p className="text-[13px] text-[var(--color-secondary)]">Deletes {name} with all its campaigns, leads and history.</p>
      <button
        className="btn btn-danger btn-sm"
        disabled={pending}
        onClick={() => {
          if (prompt(`Type "${name}" to delete it`) === name) start(() => deleteWorkspace());
        }}
      >
        Delete
      </button>
    </div>
  );
}

export function TestMailbox() {
  const [pending, start] = useTransition();
  return (
    <button className="btn btn-secondary btn-sm mt-2" disabled={pending} onClick={() => start(async () => { await run(testMailboxAction()); })}>
      {pending && <Loader2 size={13} className="animate-spin" />} {pending ? "Testing…" : "Send a test email"}
    </button>
  );
}
