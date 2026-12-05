import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Globe, MapPin, Phone, Star } from "lucide-react";
import { leadDetail } from "@/lib/queries";
import { smtpEnabled } from "@/lib/outreach";
import type { Channel, Research, Stage, Verification } from "@/db/schema";
import { Badge, Card, EmailBadge, Facebook, Instagram, Linkedin, linkedinSearchUrl, ScoreRing, StageBadge, timeAgo } from "@/components/ui";
import { LeadActions, NoteBox, ContactList } from "@/components/lead-actions";
import { MessageCard } from "@/components/message-card";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await leadDetail(id);
  if (!d) notFound();
  const { lead: l, contacts, messages, activities, campaign } = d;
  const r = l.research as Research | null;
  const v = (l.verification ?? {}) as Verification;
  const primary = contacts.find((c) => c.isPrimary) ?? contacts[0];
  const open = messages.filter((m) => ["draft", "scheduled", "failed"].includes(m.status));
  const past = messages.filter((m) => !["draft", "scheduled", "failed"].includes(m.status));

  return (
    <>
      <div className="mb-2 text-[13px] text-[var(--color-secondary)]">
        <Link href="/leads" className="hover:underline">Leads</Link>
        {campaign && <> · <Link href={`/campaigns/${campaign.id}`} className="hover:underline">{campaign.name}</Link></>}
      </div>
      <header className="mb-6 flex flex-wrap items-center gap-4">
        <ScoreRing score={l.score} size={58} />
        <div className="min-w-0 flex-1">
          <h1 className="large-title">{l.companyName}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13.5px] text-[var(--color-secondary)]">
            <StageBadge stage={l.stage as Stage} />
            {l.category && <span>{l.category}</span>}
            {l.city && <span>· {l.city}{l.country ? `, ${l.country}` : ""}</span>}
            {l.rating != null && (
              <span className="inline-flex items-center gap-1">· <Star size={12} className="fill-current text-[var(--color-orange)]" /> {l.rating} ({l.reviewCount})</span>
            )}
            {l.closeReason && <span>· {l.closeReason}</span>}
          </div>
        </div>
        <div className="basis-full" />
        <LeadActions lead={{ id: l.id, stage: l.stage as Stage, enrolled: !!l.enrolledAt, dealValue: l.dealValue, hasDrafts: open.some((m) => m.status === "draft") }} />
      </header>

      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4">
          {r && (
            <Card title="Research">
              <p className="text-[15px] leading-relaxed">{r.summary}</p>
              <div className="mt-4 grid gap-5 sm:grid-cols-2">
                {[
                  ["Personal hooks", r.hooks],
                  ["Likely pain points", r.painPoints],
                  ["Signals", r.signals],
                  ["Services", r.services],
                ].map(([title, items]) =>
                  (items as string[])?.length ? (
                    <div key={title as string}>
                      <div className="mb-1.5 text-[12px] font-medium tracking-wide text-[var(--color-tertiary)] uppercase">{title as string}</div>
                      <ul className="space-y-1 text-[13.5px]">
                        {(items as string[]).map((x, i) => <li key={i} className="flex gap-2"><span className="text-[var(--color-tertiary)]">•</span><span>{x}</span></li>)}
                      </ul>
                    </div>
                  ) : null,
                )}
              </div>
              <div className="mt-4 rounded-[12px] bg-[var(--color-fill-2)] px-3.5 py-2.5 text-[13px] text-[var(--color-secondary)]">
                <b className="font-medium text-[var(--color-label)]">Fit:</b> {r.fitReason} {r.sizeEstimate && r.sizeEstimate !== "unknown" ? `· Size: ${r.sizeEstimate}` : ""}
              </div>
            </Card>
          )}

          <Card title="Outreach" action={<span className="text-[12.5px] text-[var(--color-tertiary)]">{l.enrolledAt ? `Started ${timeAgo(l.enrolledAt)}` : "Not started"}</span>}>
            {open.length === 0 && past.length === 0 ? (
              <p className="py-4 text-center text-[14px] text-[var(--color-secondary)]">
                {l.stage === "disqualified" ? "This lead was filtered out. Re-run research if you think that's wrong." : "No messages yet. Use “Rewrite messages” once the lead is in a campaign."}
              </p>
            ) : (
              <div className="space-y-3">
                {open.map((m) => (
                  <MessageCard
                    key={m.id}
                    message={{ ...m, channel: m.channel as Channel }}
                    to={primary ? { name: primary.name, email: primary.email, phone: primary.phone ?? l.phone, linkedin: primary.linkedinUrl } : { phone: l.phone }}
                    lead={{ companyName: l.companyName, linkedinUrl: l.linkedinUrl }}
                    smtp={smtpEnabled()}
                  />
                ))}
                {past.length > 0 && (
                  <details className="group">
                    <summary className="cursor-pointer list-none py-1 text-[13px] text-[var(--color-accent)]">{past.length} completed or skipped</summary>
                    <div className="mt-2 space-y-3">
                      {past.map((m) => (
                        <MessageCard key={m.id} message={{ ...m, channel: m.channel as Channel }} lead={{ companyName: l.companyName, linkedinUrl: l.linkedinUrl }} smtp={false} readOnly />
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Company">
            <ul className="space-y-2.5 text-[13.5px]">
              {l.website && (
                <li className="flex items-center gap-2.5"><Globe size={15} className="text-[var(--color-tertiary)]" />
                  <a href={l.website} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[var(--color-accent)] hover:underline">{l.domain ?? l.website}</a>
                  {v.website && <Badge tone={v.website.ok ? "green" : "red"}>{v.website.ok ? "Online" : "Down"}</Badge>}
                </li>
              )}
              {l.phone && (
                <li className="flex items-center gap-2.5"><Phone size={15} className="text-[var(--color-tertiary)]" />
                  <a href={`tel:${v.phone?.e164 ?? l.phone}`} className="flex-1 text-[var(--color-accent)] hover:underline">{l.phone}</a>
                  {v.phone && <Badge tone={v.phone.valid ? "green" : "red"}>{v.phone.valid ? v.phone.type ?? "Valid" : "Invalid"}</Badge>}
                </li>
              )}
              {l.address && <li className="flex items-center gap-2.5"><MapPin size={15} className="text-[var(--color-tertiary)]" /><span className="flex-1">{l.address}</span></li>}
              <li className="flex items-center gap-2.5"><Linkedin size={15} className="text-[var(--color-tertiary)]" />
                {l.linkedinUrl ? (
                  <a href={l.linkedinUrl} target="_blank" rel="noreferrer" className="flex-1 truncate text-[var(--color-accent)] hover:underline">Company page</a>
                ) : (
                  <a href={linkedinSearchUrl(l.companyName, campaign?.decisionMakers.split(",").map((s) => s.trim()).join(" OR "))} target="_blank" rel="noreferrer" className="flex-1 text-[var(--color-secondary)] hover:underline">Search LinkedIn for people</a>
                )}
              </li>
              {l.instagramUrl && <li className="flex items-center gap-2.5"><Instagram size={15} className="text-[var(--color-tertiary)]" /><a href={l.instagramUrl} target="_blank" rel="noreferrer" className="truncate text-[var(--color-accent)] hover:underline">Instagram</a></li>}
              {l.facebookUrl && <li className="flex items-center gap-2.5"><Facebook size={15} className="text-[var(--color-tertiary)]" /><a href={l.facebookUrl} target="_blank" rel="noreferrer" className="truncate text-[var(--color-accent)] hover:underline">Facebook</a></li>}
              {l.mapsUrl && <li className="flex items-center gap-2.5"><ExternalLink size={15} className="text-[var(--color-tertiary)]" /><a href={l.mapsUrl} target="_blank" rel="noreferrer" className="text-[var(--color-accent)] hover:underline">Open on the map</a></li>}
            </ul>
          </Card>

          <Card title="People">
            <ContactList leadId={l.id} contacts={contacts.map((c) => ({ ...c, createdAt: undefined }))} />
            {l.foundEmails.length > 0 && (
              <div className="mt-4 border-t hairline pt-3 text-[12px] text-[var(--color-tertiary)]">
                Emails seen: {l.foundEmails.join(", ")}
              </div>
            )}
            {primary?.email && <div className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--color-secondary)]"><EmailBadge status={primary.emailStatus} /> {primary.emailNote}</div>}
          </Card>

          <Card title="Activity">
            <NoteBox leadId={l.id} />
            <ul className="mt-4 space-y-3">
              {activities.map((a) => (
                <li key={a.id} className="text-[13px]">
                  <div className="flex gap-2">
                    <span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: a.type === "reply" ? "var(--color-purple)" : a.type === "note" ? "var(--color-orange)" : "var(--color-tertiary)" }} />
                    <span className="flex-1">{a.summary}</span>
                  </div>
                  {a.type === "reply" && typeof a.meta?.text === "string" && (
                    <details className="mt-1 ml-3.5">
                      <summary className="cursor-pointer text-[12px] text-[var(--color-accent)]">Show reply</summary>
                      <pre className="mt-1 rounded-[10px] bg-[var(--color-fill-2)] p-2.5 font-sans text-[12.5px] whitespace-pre-wrap">{a.meta.text as string}</pre>
                      {typeof a.meta?.suggestedReply === "string" && a.meta.suggestedReply && (
                        <div className="mt-1.5 rounded-[10px] bg-[var(--color-accent-soft)] p-2.5 text-[12.5px]"><b>Suggested reply:</b> {a.meta.suggestedReply as string}</div>
                      )}
                    </details>
                  )}
                  <div className="ml-3.5 text-[11.5px] text-[var(--color-tertiary)]">{timeAgo(a.createdAt)}</div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
