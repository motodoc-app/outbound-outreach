"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Rocket } from "lucide-react";
import type { Lead, Stage } from "@/db/schema";
import { enrol } from "@/app/actions";
import { dueLabel, EmailBadge, ScoreRing, StageBadge } from "./ui";
import { run } from "./toast";

type Row = { lead: Lead; contactName: string | null; contactEmail: string | null; emailStatus: string | null; nextDue: string | null };

export function LeadTable({ rows, selectable }: { rows: Row[]; selectable?: boolean }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const router = useRouter();
  const toggle = (id: string) => setSel((s) => (s.has(id) ? (s.delete(id), new Set(s)) : new Set(s.add(id))));
  const enrollable = rows.filter((r) => r.lead.stage === "qualified" && !r.lead.enrolledAt);

  if (!rows.length) return <p className="px-5 pt-2 pb-8 text-center text-[14px] text-[var(--color-secondary)]">No leads here yet.</p>;
  return (
    <div>
      {selectable && sel.size > 0 && (
        <div className="mx-5 mb-3 flex items-center justify-between rounded-[12px] bg-[var(--color-accent-soft)] px-4 py-2">
          <span className="text-[13.5px] font-medium text-[var(--color-accent)]">{sel.size} selected</span>
          <div className="flex gap-2">
            <button className="btn btn-plain btn-sm" onClick={() => setSel(new Set())}>Clear</button>
            <button
              className="btn btn-primary btn-sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await run(enrol([...sel]));
                  setSel(new Set());
                  router.refresh();
                })
              }
            >
              <Rocket size={13} /> Start outreach
            </button>
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-[13.5px]">
          <thead>
            <tr className="border-b hairline text-[12px] text-[var(--color-tertiary)]">
              {selectable && (
                <th className="w-10 py-2 pl-5">
                  <input
                    type="checkbox"
                    aria-label="Select all leads ready for outreach"
                    checked={enrollable.length > 0 && enrollable.every((r) => sel.has(r.lead.id))}
                    onChange={(e) => setSel(e.target.checked ? new Set(enrollable.map((r) => r.lead.id)) : new Set())}
                    className="accent-[var(--color-accent)]"
                  />
                </th>
              )}
              <th className={`py-2 font-medium ${selectable ? "" : "pl-5"}`}>Company</th>
              <th className="py-2 font-medium">Contact</th>
              <th className="py-2 font-medium">Stage</th>
              <th className="py-2 pr-5 font-medium">Next step</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ lead: l, contactName, contactEmail, emailStatus, nextDue }) => (
              <tr key={l.id} className="group border-b hairline last:border-0 hover:bg-[var(--color-fill-2)]">
                {selectable && (
                  <td className="py-3 pl-5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${l.companyName}`}
                      disabled={l.stage !== "qualified" || !!l.enrolledAt}
                      checked={sel.has(l.id)}
                      onChange={() => toggle(l.id)}
                      className="accent-[var(--color-accent)] disabled:opacity-30"
                    />
                  </td>
                )}
                <td className={`py-3 ${selectable ? "" : "pl-5"}`}>
                  <Link href={`/leads/${l.id}`} className="flex items-center gap-3">
                    <ScoreRing score={l.score} size={34} />
                    <span className="min-w-0">
                      <span className="block max-w-[260px] truncate font-medium group-hover:text-[var(--color-accent)]">{l.companyName}</span>
                      <span className="block max-w-[260px] truncate text-[12px] text-[var(--color-secondary)]">
                        {[l.category, l.city].filter(Boolean).join(" · ") || l.domain}
                      </span>
                    </span>
                  </Link>
                </td>
                <td className="py-3">
                  <div className="max-w-[220px] truncate">{contactName ?? (contactEmail ? <span className="text-[var(--color-secondary)]">Shared inbox</span> : <span className="text-[var(--color-tertiary)]">—</span>)}</div>
                  <div className="flex items-center gap-1.5">
                    <span className="max-w-[170px] truncate text-[12px] text-[var(--color-secondary)]">{contactEmail ?? l.phone ?? ""}</span>
                    {contactEmail && <EmailBadge status={emailStatus} />}
                  </div>
                </td>
                <td className="py-3">
                  <StageBadge stage={l.stage as Stage} />
                  {l.stage === "disqualified" && l.closeReason && <div className="mt-1 max-w-[180px] truncate text-[11.5px] text-[var(--color-tertiary)]">{l.closeReason}</div>}
                </td>
                <td className="py-3 pr-5 text-[12.5px] text-[var(--color-secondary)]">
                  {nextDue ? dueLabel(nextDue) : l.stage === "qualified" ? "Ready to start" : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
