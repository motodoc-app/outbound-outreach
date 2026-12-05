import "server-only";
import { and, eq, ilike, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { STAGES, type Channel, type Research, type Stage, type Workspace } from "@/db/schema";
import { runAgent, type AgentTool, type ChatTurn } from "./ai";
import { dueTasks, leadDetail, overview, searchLeads } from "./queries";
import { enrichLead, startProspecting, writeDrafts } from "./prospect";
import { enrolLeads, recordReply, setStage } from "./outreach";
import { findDecisionMaker, rewriteMessage, writingLanguage } from "./research";
import { logActivity } from "./activity";
import { DEFAULT_SEQUENCE } from "./workspace";

async function resolveLead(workspaceId: string, ref: string) {
  const db = await getDb();
  const [byId] = await db.select().from(schema.leads).where(and(eq(schema.leads.workspaceId, workspaceId), eq(schema.leads.id, ref)));
  if (byId) return byId;
  const matches = await db
    .select()
    .from(schema.leads)
    .where(and(eq(schema.leads.workspaceId, workspaceId), ilike(schema.leads.companyName, `%${ref}%`)))
    .limit(5);
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new Error(`No lead matches "${ref}"`);
  throw new Error(`Several leads match "${ref}": ${matches.map((m) => `${m.companyName} (${m.id})`).join(", ")}. Use the id.`);
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

function tools(w: Workspace): AgentTool[] {
  return [
    {
      name: "get_overview",
      description: "Pipeline numbers for the current business: leads per stage, reply rate, meetings, won deals, touches by channel in the last N days, campaigns.",
      parameters: { type: "object", properties: { days: { type: "integer", description: "Window for activity counts, default 30" } } },
      run: async (i) => {
        const o = await overview(w.id, Number(i.days) || 30);
        return { ...o, recent: o.recent.map((a) => `${a.createdAt.toISOString().slice(0, 16)} ${a.summary}`), campaigns: o.campaigns.map((c) => ({ id: c.id, name: c.name, status: c.status })) };
      },
      describe: () => "Read pipeline stats",
    },
    {
      name: "search_leads",
      description: "Find leads. Filter by text (company, city, category), stage, campaign or minimum score.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          stage: { type: "string", enum: [...STAGES, "open", "closed", "all"] },
          campaignId: { type: "string" },
          minScore: { type: "integer" },
          limit: { type: "integer", description: "default 25" },
        },
      },
      run: async (i) => {
        const rows = await searchLeads(w.id, {
          q: str(i.query) || undefined, stage: (i.stage as Stage) || undefined, campaignId: str(i.campaignId) || undefined,
          minScore: Number(i.minScore) || undefined, limit: Number(i.limit) || 25,
        });
        return rows.map((r) => ({
          id: r.lead.id, company: r.lead.companyName, city: r.lead.city, stage: r.lead.stage, score: r.lead.score,
          contact: r.contactName, email: r.contactEmail, emailStatus: r.emailStatus, phone: r.lead.phone, nextTaskDue: r.nextDue,
        }));
      },
      describe: (_i, o) => `Searched leads (${(o as unknown[]).length} found)`,
    },
    {
      name: "get_lead",
      description: "Full detail for one lead: research, contacts, drafted messages, activity. Accepts a lead id or company name.",
      parameters: { type: "object", properties: { lead: { type: "string" } }, required: ["lead"] },
      run: async (i) => {
        const l = await resolveLead(w.id, str(i.lead));
        const d = (await leadDetail(l.id))!;
        return {
          ...d.lead,
          contacts: d.contacts.map((c) => ({ id: c.id, name: c.name, title: c.title, email: c.email, emailStatus: c.emailStatus, phone: c.phone, linkedin: c.linkedinUrl, primary: c.isPrimary })),
          messages: d.messages.map((m) => ({ id: m.id, step: m.step, channel: m.channel, status: m.status, due: m.dueAt, subject: m.subject, body: m.body })),
          activity: d.activities.map((a) => `${a.createdAt.toISOString().slice(0, 16)} ${a.summary}`),
        };
      },
      describe: (i) => `Opened ${str(i.lead)}`,
    },
    {
      name: "update_lead",
      description: "Move a lead to a pipeline stage (open/close it), set the deal value, or add a note. Closing as won/lost stops its follow-ups.",
      parameters: {
        type: "object",
        properties: {
          lead: { type: "string", description: "id or company name" },
          stage: { type: "string", enum: [...STAGES] },
          reason: { type: "string", description: "why (for lost/disqualified/won)" },
          dealValue: { type: "integer" },
          note: { type: "string" },
        },
        required: ["lead"],
      },
      run: async (i) => {
        const l = await resolveLead(w.id, str(i.lead));
        if (i.stage) await setStage(l.id, i.stage as Stage, { reason: str(i.reason) || undefined, value: i.dealValue != null ? Number(i.dealValue) : undefined });
        else if (i.dealValue != null) await (await getDb()).update(schema.leads).set({ dealValue: Number(i.dealValue) }).where(eq(schema.leads.id, l.id));
        if (i.note) await logActivity({ workspaceId: w.id, leadId: l.id, type: "note", summary: str(i.note) });
        return { ok: true, lead: l.companyName };
      },
      describe: (i, o) => `Updated ${(o as { lead: string }).lead}${i.stage ? ` → ${str(i.stage)}` : ""}${i.note ? " (note added)" : ""}`,
    },
    {
      name: "log_reply",
      description: "Record a reply the user received (pasted text). Classifies it and stops or pauses the sequence.",
      parameters: { type: "object", properties: { lead: { type: "string" }, text: { type: "string" } }, required: ["lead", "text"] },
      run: async (i) => {
        const l = await resolveLead(w.id, str(i.lead));
        return (await recordReply(l.id, str(i.text))) ?? { ok: true };
      },
      describe: (i) => `Logged reply from ${str(i.lead)}`,
    },
    {
      name: "list_campaigns",
      description: "List campaigns (niche + location targets) with status.",
      parameters: { type: "object", properties: {} },
      run: async () => {
        const db = await getDb();
        const rows = await db.select().from(schema.campaigns).where(eq(schema.campaigns.workspaceId, w.id));
        return rows.map((c) => ({ id: c.id, name: c.name, niche: c.niche, location: c.location, target: c.targetCount, status: c.status, autoSend: c.autoSend }));
      },
      describe: () => "Listed campaigns",
    },
    {
      name: "create_campaign",
      description:
        "Create a campaign for a niche + location and (by default) start finding, verifying, researching and drafting outreach for qualified leads. Runs in the background.",
      parameters: {
        type: "object",
        properties: {
          niche: { type: "string", description: 'e.g. "law firms", "hair salons", "car repair garages"' },
          location: { type: "string", description: 'e.g. "Helsinki, Finland"' },
          targetCount: { type: "integer", description: "qualified leads wanted, default 25, max 200" },
          criteria: { type: "string", description: "extra qualification criteria" },
          decisionMakers: { type: "string", description: "titles to reach, comma separated" },
          language: { type: "string", description: '"auto" (local language) or e.g. "English"' },
          start: { type: "boolean", description: "start prospecting now (default true)" },
        },
        required: ["niche", "location"],
      },
      run: async (i) => {
        const db = await getDb();
        const [c] = await db
          .insert(schema.campaigns)
          .values({
            workspaceId: w.id,
            name: `${str(i.niche)} · ${str(i.location)}`,
            niche: str(i.niche),
            location: str(i.location),
            targetCount: Math.min(200, Math.max(1, Number(i.targetCount) || 25)),
            criteria: str(i.criteria),
            decisionMakers: str(i.decisionMakers) || "Owner, Founder, Managing Director, CEO",
            language: str(i.language) || "auto",
            sequence: DEFAULT_SEQUENCE,
          })
          .returning();
        const jobId = i.start === false ? null : await startProspecting(c.id);
        return { campaignId: c.id, started: !!jobId, url: `/campaigns/${c.id}` };
      },
      describe: (i) => `Created campaign: ${str(i.niche)} in ${str(i.location)}`,
    },
    {
      name: "list_due_tasks",
      description: "Outreach tasks due today/overdue (emails, LinkedIn, calls), optionally including the next N days.",
      parameters: { type: "object", properties: { upcomingDays: { type: "integer" } } },
      run: async (i) => {
        const rows = await dueTasks(w.id, { upcomingDays: Number(i.upcomingDays) || 0 });
        return rows.map((r) => ({ messageId: r.message.id, due: r.message.dueAt, channel: r.message.channel, lead: r.lead.companyName, leadId: r.lead.id, contact: r.contact?.name }));
      },
      describe: (_i, o) => `Checked tasks (${(o as unknown[]).length} due)`,
    },
    {
      name: "start_outreach",
      description: "Enrol leads in their follow-up sequence (drafts become scheduled tasks starting today). Pass leadIds, or a campaignId to enrol all its qualified leads.",
      parameters: { type: "object", properties: { leadIds: { type: "array", items: { type: "string" } }, campaignId: { type: "string" } } },
      run: async (i) => {
        let ids = (i.leadIds as string[] | undefined) ?? [];
        if (i.campaignId) {
          const db = await getDb();
          const rows = await db
            .select({ id: schema.leads.id })
            .from(schema.leads)
            .where(and(eq(schema.leads.campaignId, str(i.campaignId)), eq(schema.leads.workspaceId, w.id), inArray(schema.leads.stage, ["qualified"])));
          ids = rows.map((r) => r.id);
        }
        return { enrolled: await enrolLeads(ids) };
      },
      describe: (_i, o) => `Started outreach for ${(o as { enrolled: number }).enrolled} leads`,
    },
    {
      name: "rewrite_message",
      description: "Rewrite one drafted message (by message id) following instructions, e.g. 'shorter', 'mention their 4.9 rating', 'in English'.",
      parameters: { type: "object", properties: { messageId: { type: "string" }, instructions: { type: "string" } }, required: ["messageId", "instructions"] },
      run: async (i) => {
        const db = await getDb();
        const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, str(i.messageId)));
        if (!m) throw new Error("Message not found");
        const [l] = await db.select().from(schema.leads).where(eq(schema.leads.id, m.leadId));
        if (l.workspaceId !== w.id) throw new Error("Message not found");
        const [c] = l.campaignId ? await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, l.campaignId)) : [];
        const out = await rewriteMessage({
          workspace: w, lead: l, channel: m.channel as Channel, current: m, instructions: str(i.instructions),
          language: c ? writingLanguage(c, l) : "English",
        });
        await db.update(schema.messages).set({ subject: m.channel === "email" ? out.subject : null, body: out.body }).where(eq(schema.messages.id, m.id));
        return out;
      },
      describe: () => "Rewrote a message",
    },
    {
      name: "redraft_sequence",
      description: "Regenerate all unsent messages for a lead (after research or contacts changed).",
      parameters: { type: "object", properties: { lead: { type: "string" } }, required: ["lead"] },
      run: async (i) => {
        const l = await resolveLead(w.id, str(i.lead));
        if (!l.campaignId) throw new Error("Lead has no campaign (sequence)");
        const db = await getDb();
        const [c] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, l.campaignId));
        await writeDrafts(l, c, w);
        return { ok: true };
      },
      describe: (i) => `Redrafted messages for ${str(i.lead)}`,
    },
    {
      name: "research_lead",
      description: "Re-run website research, contact discovery and verification for a lead.",
      parameters: { type: "object", properties: { lead: { type: "string" } }, required: ["lead"] },
      run: async (i) => {
        const l = await resolveLead(w.id, str(i.lead));
        const u = await enrichLead(l.id);
        return { score: u.score, stage: u.stage, research: u.research as Research };
      },
      describe: (i) => `Researched ${str(i.lead)}`,
    },
    {
      name: "find_decision_maker",
      description: "Search the web (registries, LinkedIn, website) for the owner/decision maker of a lead and their LinkedIn profile, and add them as the primary contact.",
      parameters: { type: "object", properties: { lead: { type: "string" } }, required: ["lead"] },
      run: async (i) => {
        const l = await resolveLead(w.id, str(i.lead));
        return addDecisionMaker(l.id);
      },
      describe: (i) => `Looked up the decision maker at ${str(i.lead)}`,
    },
    {
      name: "add_lead",
      description: "Add a business by hand (e.g. a referral) and research it.",
      parameters: {
        type: "object",
        properties: {
          companyName: { type: "string" }, website: { type: "string" }, phone: { type: "string" }, email: { type: "string" },
          city: { type: "string" }, country: { type: "string", description: "ISO-2 code" }, campaignId: { type: "string" },
        },
        required: ["companyName"],
      },
      run: async (i) => {
        const db = await getDb();
        const [l] = await db
          .insert(schema.leads)
          .values({
            workspaceId: w.id, companyName: str(i.companyName), website: str(i.website) || null, phone: str(i.phone) || null,
            city: str(i.city) || null, country: str(i.country) || null, campaignId: str(i.campaignId) || null,
            foundEmails: i.email ? [str(i.email).toLowerCase()] : [], source: "manual", sourceId: crypto.randomUUID(),
          })
          .returning();
        const u = await enrichLead(l.id);
        return { id: u.id, score: u.score, stage: u.stage };
      },
      describe: (i) => `Added ${str(i.companyName)}`,
    },
  ];
}

export async function addDecisionMaker(leadId: string) {
  const db = await getDb();
  const [l] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
  const [c] = l.campaignId ? await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, l.campaignId)) : [];
  const p = await findDecisionMaker(l, c ?? null);
  if (!p.found || !p.name) return { found: false, evidence: p.evidence };
  let email: string | null = null;
  if (l.domain) {
    const { hunterFindEmail } = await import("./sources/hunter");
    email = (await hunterFindEmail(l.domain, p.name).catch(() => null))?.email ?? null;
  }
  const { verifyEmail } = await import("./verify");
  const v = email ? await verifyEmail(email) : null;
  const existing = await db.select().from(schema.contacts).where(eq(schema.contacts.leadId, leadId));
  const same = existing.find((e) => e.name?.toLowerCase() === p.name.toLowerCase());
  // Only take over as primary when this person is reachable or the current primary has no name.
  const currentPrimary = existing.find((e) => e.isPrimary);
  const makePrimary = !currentPrimary || !currentPrimary.name || (v?.status === "valid" && currentPrimary.emailStatus !== "valid");
  if (makePrimary) await db.update(schema.contacts).set({ isPrimary: false }).where(eq(schema.contacts.leadId, leadId));
  const values = {
    name: p.name, title: p.title || null, linkedinUrl: p.linkedinUrl || null, isPrimary: makePrimary,
    ...(email ? { email, emailStatus: v!.status, emailNote: v!.reason } : {}),
  };
  if (same) await db.update(schema.contacts).set(values).where(eq(schema.contacts.id, same.id));
  else await db.insert(schema.contacts).values({ leadId, source: "web_research", ...values });
  if (p.companyLinkedinUrl && !l.linkedinUrl) await db.update(schema.leads).set({ linkedinUrl: p.companyLinkedinUrl }).where(eq(schema.leads.id, leadId));
  await logActivity({ workspaceId: l.workspaceId, leadId, type: "research", summary: `Decision maker: ${p.name}${p.title ? `, ${p.title}` : ""}`, meta: { evidence: p.evidence } });
  return { ...p, found: true, email, emailStatus: v?.status ?? null, primary: makePrimary };
}

export async function chat(w: Workspace, history: ChatTurn[]) {
  const today = new Date().toISOString().slice(0, 10);
  while (history.length && history[0].role !== "user") history = history.slice(1);
  return runAgent({
    system: `You are the outreach assistant inside a CRM for "${w.name}". Today is ${today}.
What they sell: ${w.offer || "(not set yet — suggest filling in Settings)"}.
You help find leads, research them, write and improve outreach (email, LinkedIn, calls), track follow-ups and manage the pipeline.
Use the tools to look things up and to make changes; never invent leads, numbers or contact details.
When the user asks for a new niche/location, create a campaign. Ask for the location only if it's truly missing.
Before bulk changes (closing many leads, starting outreach for a whole campaign) say what you'll do in one line, then do it.
Answer in short, plain sentences. Use lists only when listing several leads or tasks. Refer to leads by company name.`,
    history,
    tools: tools(w),
  });
}
