import Link from "next/link";
import { Plus, Target } from "lucide-react";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { currentWorkspace } from "@/lib/workspace";
import { campaignStats } from "@/lib/queries";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";

export default async function Campaigns() {
  const w = await currentWorkspace();
  const db = await getDb();
  const rows = await db.select().from(schema.campaigns).where(eq(schema.campaigns.workspaceId, w.id)).orderBy(desc(schema.campaigns.createdAt));
  const stats = await Promise.all(rows.map((c) => campaignStats(c.id)));
  return (
    <>
      <PageHeader
        title="Campaigns"
        subtitle="Each campaign is one niche in one place. It finds, verifies and researches leads, then writes your outreach."
        actions={<Link href="/campaigns/new" className="btn btn-primary"><Plus size={15} /> New campaign</Link>}
      />
      {rows.length === 0 ? (
        <Card>
          <Empty icon={<Target size={34} />} title="No campaigns yet" action={<Link href="/campaigns/new" className="btn btn-primary">Create a campaign</Link>}>
            Try “hair salons in Tampere”, “law firms in Helsinki” or “car repair garages in Espoo”.
          </Empty>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((c, i) => {
            const s = stats[i].by;
            const open = (s.qualified ?? 0) + (s.contacted ?? 0) + (s.replied ?? 0) + (s.meeting ?? 0);
            return (
              <Link key={c.id} href={`/campaigns/${c.id}`} className="card block p-5 transition-transform hover:-translate-y-px">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-[17px] font-semibold tracking-[-0.015em]">{c.name}</div>
                    <div className="mt-0.5 text-[13px] text-[var(--color-secondary)]">{c.niche} · {c.location}</div>
                  </div>
                  <Badge tone={c.status === "running" ? "blue" : c.status === "active" ? "green" : "gray"}>{c.status === "running" ? "Finding leads…" : c.status}</Badge>
                </div>
                <div className="mt-5 grid grid-cols-4 gap-2 text-center">
                  {[
                    ["Open", open],
                    ["Contacted", (s.contacted ?? 0) + (s.replied ?? 0) + (s.meeting ?? 0) + (s.won ?? 0) + (s.lost ?? 0)],
                    ["Replied", (s.replied ?? 0) + (s.meeting ?? 0) + (s.won ?? 0)],
                    ["Won", s.won ?? 0],
                  ].map(([k, v]) => (
                    <div key={k as string} className="rounded-[12px] bg-[var(--color-fill-2)] py-2.5">
                      <div className="text-[18px] font-semibold tabular-nums">{v}</div>
                      <div className="text-[11.5px] text-[var(--color-secondary)]">{k}</div>
                    </div>
                  ))}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
