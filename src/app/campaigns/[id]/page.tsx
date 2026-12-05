import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { campaignStats, latestJob, searchLeads } from "@/lib/queries";
import { smtpEnabled } from "@/lib/outreach";
import { Card, PageHeader } from "@/components/ui";
import { JobProgress } from "@/components/job-progress";
import { CampaignActions, CampaignSettings } from "@/components/campaign-settings";
import { LeadTable } from "@/components/lead-table";

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ all?: string }> }) {
  const [{ id }, { all }] = await Promise.all([params, searchParams]);
  const db = await getDb();
  const [c] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, id));
  if (!c) notFound();
  const [stats, job, leads] = await Promise.all([
    campaignStats(id),
    latestJob(id),
    searchLeads(c.workspaceId, { campaignId: id, stage: all ? "all" : undefined, limit: 500 }),
  ]);
  const s = stats.by;
  const ready = s.qualified ?? 0;
  const notEnrolled = leads.filter((l) => l.lead.stage === "qualified" && !l.lead.enrolledAt).length;

  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={`${c.niche} · ${c.location}${c.country ? ` (${c.country})` : ""} · target ${c.targetCount} qualified leads`}
        actions={<CampaignActions id={c.id} running={c.status === "running"} toEnrol={notEnrolled} />}
      />

      {job && <JobProgress job={{ ...job, log: job.log.slice(-40) }} />}

      <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
        {[
          ["Qualified", ready],
          ["Contacted", s.contacted ?? 0],
          ["Replied", s.replied ?? 0],
          ["Meetings", s.meeting ?? 0],
          ["Won", s.won ?? 0],
          ["Filtered out", s.disqualified ?? 0],
        ].map(([k, v]) => (
          <div key={k as string} className="card px-4 py-3.5">
            <div className="text-[22px] font-semibold tabular-nums">{v}</div>
            <div className="text-[12px] text-[var(--color-secondary)]">{k}</div>
          </div>
        ))}
      </div>

      <Card
        className="mt-4 !p-0"
        title={<span className="block px-5 pt-5">Leads</span>}
        action={
          <Link href={all ? `/campaigns/${id}` : `/campaigns/${id}?all=1`} className="btn btn-plain btn-sm mr-4 mt-5">
            {all ? "Hide filtered out" : "Show filtered out"}
          </Link>
        }
      >
        <LeadTable rows={leads.map((r) => ({ ...r, lead: { ...r.lead } }))} selectable />
      </Card>

      <CampaignSettings campaign={c} smtp={smtpEnabled()} />
    </>
  );
}
