import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Stage } from "@/db/schema";

export async function overview(workspaceId: string, days = 30) {
  const db = await getDb();
  const since = new Date(Date.now() - days * 864e5);
  const L = schema.leads;
  const [stages, touches, recent, campaigns, trend] = await Promise.all([
    db.select({ stage: L.stage, n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(${L.dealValue}),0)::int` }).from(L).where(eq(L.workspaceId, workspaceId)).groupBy(L.stage),
    db
      .select({ channel: schema.messages.channel, n: sql<number>`count(*)::int` })
      .from(schema.messages)
      .innerJoin(L, eq(L.id, schema.messages.leadId))
      .where(and(eq(L.workspaceId, workspaceId), inArray(schema.messages.status, ["sent", "done"]), gte(schema.messages.sentAt, since)))
      .groupBy(schema.messages.channel),
    db.select().from(schema.activities).where(eq(schema.activities.workspaceId, workspaceId)).orderBy(desc(schema.activities.createdAt)).limit(12),
    db.select().from(schema.campaigns).where(eq(schema.campaigns.workspaceId, workspaceId)).orderBy(desc(schema.campaigns.createdAt)),
    db
      .select({ day: sql<string>`to_char(date_trunc('day', ${schema.activities.createdAt}), 'YYYY-MM-DD')`, n: sql<number>`count(*)::int` })
      .from(schema.activities)
      .where(and(eq(schema.activities.workspaceId, workspaceId), inArray(schema.activities.type, ["email_sent", "linkedin", "call"]), gte(schema.activities.createdAt, new Date(Date.now() - 14 * 864e5))))
      .groupBy(sql`1`),
  ]);
  const by = Object.fromEntries(stages.map((s) => [s.stage, s.n])) as Record<Stage, number>;
  const won = stages.find((s) => s.stage === "won");
  const n = (s: Stage) => by[s] ?? 0;
  const active = n("qualified") + n("contacted") + n("replied") + n("meeting");
  const contactedEver = n("contacted") + n("replied") + n("meeting") + n("won") + n("lost");
  const repliedEver = n("replied") + n("meeting") + n("won");
  const days14 = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10);
    return { day: d, n: trend.find((t) => t.day === d)?.n ?? 0 };
  });
  return {
    stages: by,
    total: stages.filter((s) => s.stage !== "disqualified").reduce((a, s) => a + s.n, 0),
    disqualified: n("disqualified"),
    active,
    contacted: contactedEver,
    replyRate: contactedEver ? Math.round((repliedEver / contactedEver) * 100) : 0,
    meetings: n("meeting"),
    won: n("won"),
    wonValue: won?.value ?? 0,
    touches: Object.fromEntries(touches.map((t) => [t.channel, t.n])) as Record<string, number>,
    recent,
    campaigns,
    trend: days14,
  };
}

export type LeadFilter = {
  q?: string;
  stage?: Stage | "open" | "closed" | "all";
  campaignId?: string;
  minScore?: number;
  limit?: number;
  sort?: "score" | "recent" | "name";
};

export async function searchLeads(workspaceId: string, f: LeadFilter = {}) {
  const db = await getDb();
  const L = schema.leads;
  const where: SQL[] = [eq(L.workspaceId, workspaceId)];
  if (f.stage === "open") where.push(inArray(L.stage, ["new", "qualified", "contacted", "replied", "meeting"]));
  else if (f.stage === "closed") where.push(inArray(L.stage, ["won", "lost"]));
  else if (f.stage && f.stage !== "all") where.push(eq(L.stage, f.stage));
  else if (!f.stage) where.push(sql`${L.stage} <> 'disqualified'`);
  if (f.campaignId) where.push(eq(L.campaignId, f.campaignId));
  if (f.minScore) where.push(gte(L.score, f.minScore));
  if (f.q) {
    const q = `%${f.q}%`;
    where.push(or(ilike(L.companyName, q), ilike(L.city, q), ilike(L.category, q), ilike(L.domain, q))!);
  }
  const order = f.sort === "name" ? asc(L.companyName) : f.sort === "recent" ? desc(L.createdAt) : sql`${L.score} desc nulls last`;
  const rows = await db
    .select({
      lead: L,
      contactName: sql<string | null>`(select name from contacts c where c.lead_id = "leads"."id" and c.is_primary limit 1)`,
      contactEmail: sql<string | null>`(select email from contacts c where c.lead_id = "leads"."id" and c.is_primary limit 1)`,
      emailStatus: sql<string | null>`(select email_status from contacts c where c.lead_id = "leads"."id" and c.is_primary limit 1)`,
      nextDue: sql<string | null>`(select min(due_at)::text from messages m where m.lead_id = "leads"."id" and m.status = 'scheduled')`,
    })
    .from(L)
    .where(and(...where))
    .orderBy(order)
    .limit(f.limit ?? 200);
  return rows;
}

export async function leadDetail(leadId: string) {
  const db = await getDb();
  const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
  if (!lead) return null;
  const [contacts, messages, activities, campaign] = await Promise.all([
    db.select().from(schema.contacts).where(eq(schema.contacts.leadId, leadId)).orderBy(desc(schema.contacts.isPrimary)),
    db.select().from(schema.messages).where(eq(schema.messages.leadId, leadId)).orderBy(asc(schema.messages.step), asc(schema.messages.createdAt)),
    db.select().from(schema.activities).where(eq(schema.activities.leadId, leadId)).orderBy(desc(schema.activities.createdAt)).limit(50),
    lead.campaignId ? db.select().from(schema.campaigns).where(eq(schema.campaigns.id, lead.campaignId)).then((r) => r[0] ?? null) : null,
  ]);
  return { lead, contacts, messages, activities, campaign };
}

/** Outreach tasks due today or overdue (and optionally upcoming). */
export async function dueTasks(workspaceId: string, opts: { upcomingDays?: number } = {}) {
  const db = await getDb();
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  end.setDate(end.getDate() + (opts.upcomingDays ?? 0));
  return db
    .select({ message: schema.messages, lead: schema.leads, contact: schema.contacts })
    .from(schema.messages)
    .innerJoin(schema.leads, eq(schema.leads.id, schema.messages.leadId))
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.messages.contactId))
    .where(
      and(
        eq(schema.leads.workspaceId, workspaceId),
        eq(schema.messages.status, "scheduled"),
        lte(schema.messages.dueAt, end),
        or(
          inArray(schema.leads.stage, ["qualified", "contacted"]),
          // answers to their replies stay on the queue while the conversation is open
          and(eq(schema.messages.day, -1), inArray(schema.leads.stage, ["replied", "meeting"])),
        ),
      ),
    )
    .orderBy(asc(schema.messages.dueAt), asc(schema.messages.channel))
    .limit(300);
}

export async function campaignStats(campaignId: string) {
  const db = await getDb();
  const rows = await db
    .select({ stage: schema.leads.stage, n: sql<number>`count(*)::int`, enrolled: sql<number>`count(${schema.leads.enrolledAt})::int` })
    .from(schema.leads)
    .where(eq(schema.leads.campaignId, campaignId))
    .groupBy(schema.leads.stage);
  return {
    by: Object.fromEntries(rows.map((r) => [r.stage, r.n])) as Record<string, number>,
    enrolled: rows.reduce((a, r) => a + r.enrolled, 0),
  };
}

export async function latestJob(campaignId: string) {
  const db = await getDb();
  const [j] = await db.select().from(schema.jobs).where(eq(schema.jobs.campaignId, campaignId)).orderBy(desc(schema.jobs.createdAt)).limit(1);
  return j ?? null;
}
