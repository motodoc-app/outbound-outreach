import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { currentWorkspace } from "@/lib/workspace";
import { dueTasks } from "@/lib/queries";
import { sentToday, smtpEnabled } from "@/lib/outreach";
import type { Channel } from "@/db/schema";
import { Card, Empty, PageHeader, cx } from "@/components/ui";
import { MessageCard } from "@/components/message-card";

const FILTERS: [string, string, (c: Channel) => boolean][] = [
  ["", "All", () => true],
  ["email", "Email", (c) => c === "email"],
  ["linkedin", "LinkedIn", (c) => c.startsWith("linkedin")],
  ["call", "Calls", (c) => c === "call"],
  ["other", "SMS & WhatsApp", (c) => c === "sms" || c === "whatsapp"],
];

export default async function Today({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c = "" } = await searchParams;
  const w = await currentWorkspace();
  const [all, upcoming, sent] = await Promise.all([dueTasks(w.id), dueTasks(w.id, { upcomingDays: 7 }), sentToday(w.id)]);
  const f = FILTERS.find((x) => x[0] === c) ?? FILTERS[0];
  const rows = all.filter((r) => f[2](r.message.channel as Channel));
  const later = upcoming.length - all.length;
  const smtp = smtpEnabled();

  return (
    <>
      <PageHeader
        title="Today"
        subtitle={`${all.length} to do · ${sent}/${w.dailySendLimit} emails sent today${later > 0 ? ` · ${later} more this week` : ""}`}
      />
      <div className="mb-4 flex flex-wrap rounded-[10px] bg-[var(--color-fill-2)] p-[3px] w-fit">
        {FILTERS.map(([k, label, fn]) => {
          const n = all.filter((r) => fn(r.message.channel as Channel)).length;
          return (
            <Link key={k} href={k ? `/today?c=${k}` : "/today"} className={cx("rounded-[8px] px-3 py-1 text-[13px]", c === k ? "bg-[var(--color-card)] font-medium shadow-sm" : "text-[var(--color-secondary)]")}>
              {label} <span className="text-[var(--color-tertiary)] tabular-nums">{n}</span>
            </Link>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <Card>
          <Empty icon={<CalendarCheck size={34} />} title="All done for today" action={<Link href="/leads?stage=qualified" className="btn btn-secondary">See leads ready to start</Link>}>
            New tasks appear here when you start outreach for a lead, and on each follow-up day.
          </Empty>
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map(({ message: m, lead, contact }) => (
            <div key={m.id} className="card p-1">
              <MessageCard
                showLead
                message={{ ...m, channel: m.channel as Channel }}
                lead={{ companyName: lead.companyName, linkedinUrl: lead.linkedinUrl, city: lead.city }}
                to={{ name: contact?.name, email: contact?.email, phone: contact?.phone ?? lead.phone, linkedin: contact?.linkedinUrl }}
                smtp={smtp}
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
