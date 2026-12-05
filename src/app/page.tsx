import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, Sparkles } from "lucide-react";
import { currentWorkspace } from "@/lib/workspace";
import { dueTasks, overview } from "@/lib/queries";
import { integrations } from "@/lib/integrations";
import { Badge, Card, CHANNEL_META, ChannelIcon, PageHeader, STAGE_META, Stat, timeAgo } from "@/components/ui";
import { AskBox } from "@/components/ask-box";
import type { Channel, Stage } from "@/db/schema";

const FUNNEL: Stage[] = ["qualified", "contacted", "replied", "meeting", "won"];

export default async function Home() {
  const w = await currentWorkspace();
  const [o, due] = await Promise.all([overview(w.id), dueTasks(w.id)]);
  const ints = integrations();
  const setup = [
    { done: !!w.offer, label: "Describe what you sell", href: "/settings" },
    { done: ints.find((i) => i.key === "ai")!.connected, label: "Connect an AI model", href: "/settings#integrations" },
    { done: o.campaigns.length > 0, label: "Create your first campaign", href: "/campaigns/new" },
    { done: ints.find((i) => i.key === "places")!.connected, label: "Connect Google Maps for more leads (optional)", href: "/settings#integrations" },
    { done: ints.find((i) => i.key === "smtp")!.connected, label: "Connect your mailbox to send (optional)", href: "/settings#integrations" },
  ];
  const setupLeft = setup.filter((s) => !s.done).length;
  const funnelMax = Math.max(1, ...FUNNEL.map((s) => o.stages[s] ?? 0));
  const trendMax = Math.max(1, ...o.trend.map((t) => t.n));
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader title={`${greet}${w.senderName ? `, ${w.senderName.split(" ")[0]}` : ""}`} subtitle={`${w.name} · ${due.length ? `${due.length} task${due.length === 1 ? "" : "s"} due today` : "Nothing due today"}`} />

      <AskBox />

      {setupLeft > 0 && (
        <Card className="mt-5" title="Get set up" action={<span className="text-[13px] text-[var(--color-tertiary)]">{setup.length - setupLeft} of {setup.length} done</span>}>
          <ul className="grid gap-1 sm:grid-cols-2">
            {setup.map((s) => (
              <li key={s.label}>
                <Link href={s.href} className="flex items-center gap-2.5 rounded-[10px] px-2 py-2 text-[14px] hover:bg-[var(--color-fill-2)]">
                  {s.done ? <CheckCircle2 size={18} className="text-[var(--color-green)]" /> : <Circle size={18} className="text-[var(--color-tertiary)]" />}
                  <span className={s.done ? "text-[var(--color-tertiary)] line-through" : ""}>{s.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Open leads" value={o.active} sub={`${o.total} total · ${o.disqualified} filtered out`} href="/leads" />
        <Stat label="Reply rate" value={`${o.replyRate}%`} sub={`${o.contacted} contacted`} href="/leads?stage=replied" />
        <Stat label="Meetings" value={o.meetings} sub="in the pipeline now" href="/pipeline" />
        <Stat label="Won" value={o.won} sub={o.wonValue ? `€${o.wonValue.toLocaleString()} closed` : "deals closed"} href="/leads?stage=won" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Card title="Today" action={<Link href="/today" className="btn btn-plain btn-sm">Open <ArrowRight size={13} /></Link>}>
          {due.length === 0 ? (
            <p className="py-6 text-center text-[14px] text-[var(--color-secondary)]">You're all caught up.</p>
          ) : (
            <ul className="-mx-2">
              {due.slice(0, 6).map(({ message: m, lead, contact }) => (
                <li key={m.id}>
                  <Link href={`/today#${m.id}`} className="flex items-center gap-3 rounded-[12px] px-2 py-2.5 hover:bg-[var(--color-fill-2)]">
                    <ChannelIcon channel={m.channel as Channel} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium">{lead.companyName}</div>
                      <div className="truncate text-[12.5px] text-[var(--color-secondary)]">
                        {CHANNEL_META[m.channel as Channel].label}
                        {contact?.name ? ` · ${contact.name}` : ""}
                      </div>
                    </div>
                    {m.dueAt && m.dueAt < new Date(new Date().setHours(0, 0, 0, 0)) && <Badge tone="red">Overdue</Badge>}
                  </Link>
                </li>
              ))}
              {due.length > 6 && <li className="px-2 pt-2 text-[13px] text-[var(--color-tertiary)]">+{due.length - 6} more</li>}
            </ul>
          )}
        </Card>

        <Card title="Pipeline">
          <div className="space-y-3">
            {FUNNEL.map((s) => {
              const n = o.stages[s] ?? 0;
              return (
                <Link key={s} href={`/leads?stage=${s}`} className="group block" title={`${STAGE_META[s].label}: ${n}`}>
                  <div className="mb-1 flex justify-between text-[13px]">
                    <span className="text-[var(--color-secondary)] group-hover:text-[var(--color-label)]">{STAGE_META[s].label}</span>
                    <span className="font-medium tabular-nums">{n}</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--color-fill-2)]">
                    <div className="h-2 rounded-full bg-[var(--color-accent)] transition-all" style={{ width: `${Math.max(n ? 3 : 0, (n / funnelMax) * 100)}%` }} />
                  </div>
                </Link>
              );
            })}
          </div>
          <div className="mt-6">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-[13px] font-medium">Touches, last 14 days</span>
              <span className="text-[12px] text-[var(--color-tertiary)]">{o.trend.reduce((a, t) => a + t.n, 0)} total</span>
            </div>
            <div className="flex h-16 items-end gap-[3px]" role="img" aria-label="Outreach touches per day for the last 14 days">
              {o.trend.map((t) => (
                <div key={t.day} className="group relative flex h-full flex-1 items-end">
                  <div className="w-full rounded-t-[4px] bg-[var(--color-accent)] opacity-85 group-hover:opacity-100" style={{ height: `${t.n ? Math.max(6, (t.n / trendMax) * 100) : 2}%`, background: t.n ? undefined : "var(--color-fill)" }} />
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 rounded-[8px] bg-[var(--color-elevated)] px-2 py-1 text-[11.5px] whitespace-nowrap shadow-[var(--shadow-pop)] group-hover:block">
                    {new Date(t.day).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: <b>{t.n}</b>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Campaigns" action={<Link href="/campaigns/new" className="btn btn-plain btn-sm">New</Link>}>
          {o.campaigns.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-[14px] text-[var(--color-secondary)]">Pick a niche and a place. The rest is automatic.</p>
              <Link href="/campaigns/new" className="btn btn-primary mt-4">Create a campaign</Link>
            </div>
          ) : (
            <ul className="-mx-2">
              {o.campaigns.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <Link href={`/campaigns/${c.id}`} className="flex items-center gap-3 rounded-[12px] px-2 py-2.5 hover:bg-[var(--color-fill-2)]">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium">{c.name}</div>
                      <div className="text-[12.5px] text-[var(--color-secondary)]">Target {c.targetCount} leads</div>
                    </div>
                    <Badge tone={c.status === "running" ? "blue" : c.status === "active" ? "green" : "gray"}>{c.status === "running" ? "Finding leads…" : c.status}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Recent activity">
          {o.recent.length === 0 ? (
            <p className="py-6 text-center text-[14px] text-[var(--color-secondary)]">Activity shows up here as you work.</p>
          ) : (
            <ul className="space-y-3">
              {o.recent.map((a) => (
                <li key={a.id} className="flex gap-3 text-[13.5px]">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-tertiary)]" />
                  <span className="min-w-0 flex-1">
                    {a.leadId ? <Link href={`/leads/${a.leadId}`} className="hover:underline">{a.summary}</Link> : a.summary}
                  </span>
                  <span className="shrink-0 text-[12px] text-[var(--color-tertiary)]">{timeAgo(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <p className="mt-8 flex items-center justify-center gap-1.5 text-[12.5px] text-[var(--color-tertiary)]">
        <Sparkles size={13} /> Tip: press ⌘K anywhere and type what you want done.
      </p>
    </>
  );
}
