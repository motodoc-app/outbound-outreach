"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { CHANNELS, type Channel, type SequenceStep, type Stage } from "@/db/schema";
import { currentWorkspace, DEFAULT_SEQUENCE, WS_COOKIE } from "@/lib/workspace";
import { enrichLead, startProspecting, writeDrafts } from "@/lib/prospect";
import { completeTouch, enrolLeads, recordReply, sendEmailMessage, setStage, skipTouch, smtpEnabled, snoozeTouch, testMailbox } from "@/lib/outreach";
import { addDecisionMaker, chat } from "@/lib/agent";
import { rewriteMessage, writingLanguage } from "@/lib/research";
import { logActivity } from "@/lib/activity";
import { verifyEmail } from "@/lib/verify";

type Result = { ok: true; message?: string } | { ok: false; error: string };
const fail = (e: unknown): Result => ({ ok: false, error: e instanceof Error ? e.message : String(e) });
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const refresh = () => revalidatePath("/", "layout");

/* ---------------- Workspaces ---------------- */

export async function switchWorkspace(id: string) {
  (await cookies()).set(WS_COOKIE, id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  refresh();
}

export async function createWorkspace(name: string) {
  const db = await getDb();
  const [w] = await db.insert(schema.workspaces).values({ name: name.trim() || "New business" }).returning();
  await switchWorkspace(w.id);
  redirect("/settings");
}

export async function saveWorkspace(form: FormData): Promise<Result> {
  try {
    const db = await getDb();
    const w = await currentWorkspace();
    await db
      .update(schema.workspaces)
      .set({
        name: s(form, "name") || w.name,
        website: s(form, "website") || null,
        offer: s(form, "offer"),
        valueProp: s(form, "valueProp"),
        idealCustomer: s(form, "idealCustomer"),
        senderName: s(form, "senderName"),
        senderTitle: s(form, "senderTitle"),
        senderEmail: s(form, "senderEmail"),
        signature: s(form, "signature"),
        calendarLink: s(form, "calendarLink"),
        tone: s(form, "tone") || w.tone,
        dailySendLimit: Math.max(1, Math.min(500, Number(s(form, "dailySendLimit")) || w.dailySendLimit)),
      })
      .where(eq(schema.workspaces.id, w.id));
    refresh();
    return { ok: true, message: "Saved" };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteWorkspace() {
  const db = await getDb();
  const w = await currentWorkspace();
  const all = await db.select().from(schema.workspaces);
  if (all.length <= 1) return;
  await db.delete(schema.workspaces).where(eq(schema.workspaces.id, w.id));
  (await cookies()).delete(WS_COOKIE);
  redirect("/");
}

/* ---------------- Campaigns ---------------- */

export async function createCampaign(form: FormData) {
  const db = await getDb();
  const w = await currentWorkspace();
  const niche = s(form, "niche");
  const location = s(form, "location");
  if (!niche || !location) throw new Error("Niche and location are required");
  const [c] = await db
    .insert(schema.campaigns)
    .values({
      workspaceId: w.id,
      name: s(form, "name") || `${niche[0].toUpperCase()}${niche.slice(1)} · ${location}`,
      niche,
      location,
      targetCount: Math.min(200, Math.max(1, Number(s(form, "targetCount")) || 25)),
      criteria: s(form, "criteria"),
      decisionMakers: s(form, "decisionMakers") || "Owner, Founder, Managing Director, CEO",
      language: s(form, "language") || "auto",
      minScore: Number(s(form, "minScore")) || 60,
      sequence: DEFAULT_SEQUENCE,
      autoEnrol: form.get("autopilot") === "on",
      autoSend: form.get("autoSend") === "on" && smtpEnabled(),
    })
    .returning();
  await startProspecting(c.id);
  redirect(`/campaigns/${c.id}`);
}

export async function runCampaign(campaignId: string): Promise<Result> {
  try {
    await startProspecting(campaignId);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCampaign(campaignId: string, patch: {
  targetCount?: number; minScore?: number; autoSend?: boolean; autoEnrol?: boolean; criteria?: string; decisionMakers?: string; language?: string; sequence?: SequenceStep[]; status?: string;
}): Promise<Result> {
  try {
    const db = await getDb();
    if (patch.sequence) {
      patch.sequence = patch.sequence
        .filter((st) => CHANNELS.includes(st.channel))
        .map((st) => ({ day: Math.max(0, Math.round(Number(st.day) || 0)), channel: st.channel, goal: String(st.goal ?? "").slice(0, 300) }))
        .sort((a, b) => a.day - b.day);
    }
    await db.update(schema.campaigns).set(patch).where(eq(schema.campaigns.id, campaignId));
    let started = 0;
    if (patch.autoEnrol) {
      const ready = await db.select({ id: schema.leads.id }).from(schema.leads).where(and(eq(schema.leads.campaignId, campaignId), eq(schema.leads.stage, "qualified")));
      started = await enrolLeads(ready.map((r) => r.id));
    }
    refresh();
    return { ok: true, message: started ? `Saved · outreach started for ${started} leads` : "Saved" };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCampaign(campaignId: string) {
  const db = await getDb();
  await db.delete(schema.leads).where(and(eq(schema.leads.campaignId, campaignId), inArray(schema.leads.stage, ["new", "disqualified", "qualified"])));
  await db.delete(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
  refresh();
  redirect("/campaigns");
}

export async function redraftCampaign(campaignId: string): Promise<Result> {
  try {
    const db = await getDb();
    const w = await currentWorkspace();
    const [c] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
    const leads = await db.select().from(schema.leads).where(and(eq(schema.leads.campaignId, campaignId), inArray(schema.leads.stage, ["qualified", "contacted"])));
    for (const l of leads) await writeDrafts(l, c, w);
    refresh();
    return { ok: true, message: `Rewrote messages for ${leads.length} leads` };
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Leads ---------------- */

export async function enrol(leadIds: string[]): Promise<Result> {
  try {
    const n = await enrolLeads(leadIds);
    refresh();
    return { ok: true, message: n ? `Outreach started for ${n} lead${n === 1 ? "" : "s"}` : "Nothing to start (already running, or no drafts yet)" };
  } catch (e) {
    return fail(e);
  }
}

export async function enrolCampaign(campaignId: string): Promise<Result> {
  const db = await getDb();
  const rows = await db.select({ id: schema.leads.id }).from(schema.leads).where(and(eq(schema.leads.campaignId, campaignId), eq(schema.leads.stage, "qualified")));
  return enrol(rows.map((r) => r.id));
}

export async function moveStage(leadId: string, stage: Stage, reason?: string, value?: number | null): Promise<Result> {
  try {
    await setStage(leadId, stage, { reason, value });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function addNote(leadId: string, text: string): Promise<Result> {
  try {
    const db = await getDb();
    const [l] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
    await logActivity({ workspaceId: l.workspaceId, leadId, type: "note", summary: text.trim() });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function logReply(leadId: string, text: string): Promise<Result> {
  try {
    const c = await recordReply(leadId, text);
    refresh();
    return { ok: true, message: c ? `Classified as ${c.intent.replace(/_/g, " ")}` : "Reply logged" };
  } catch (e) {
    return fail(e);
  }
}

export async function reResearch(leadId: string): Promise<Result> {
  try {
    const l = await enrichLead(leadId);
    refresh();
    return { ok: true, message: `Score ${l.score}` };
  } catch (e) {
    return fail(e);
  }
}

export async function findDecisionMakerAction(leadId: string): Promise<Result> {
  try {
    const r = await addDecisionMaker(leadId);
    refresh();
    return r.found ? { ok: true, message: `Found ${"name" in r ? r.name : "a contact"}` } : { ok: true, message: "No verified decision maker found" };
  } catch (e) {
    return fail(e);
  }
}

export async function redraftLead(leadId: string): Promise<Result> {
  try {
    const db = await getDb();
    const w = await currentWorkspace();
    const [l] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
    if (!l.campaignId) throw new Error("This lead isn't in a campaign");
    const [c] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, l.campaignId));
    await writeDrafts(l, c, w);
    refresh();
    return { ok: true, message: "Messages rewritten" };
  } catch (e) {
    return fail(e);
  }
}

export async function saveContact(leadId: string, form: FormData): Promise<Result> {
  try {
    const db = await getDb();
    const email = s(form, "email").toLowerCase() || null;
    const v = email ? await verifyEmail(email) : null;
    const primary = form.get("primary") === "on";
    if (primary) await db.update(schema.contacts).set({ isPrimary: false }).where(eq(schema.contacts.leadId, leadId));
    await db.insert(schema.contacts).values({
      leadId, name: s(form, "name") || null, title: s(form, "title") || null, email, phone: s(form, "phone") || null,
      linkedinUrl: s(form, "linkedinUrl") || null, emailStatus: v?.status ?? "unknown", emailNote: v?.reason ?? null, isPrimary: primary, source: "manual",
    });
    refresh();
    return { ok: true, message: v ? `Email ${v.status}: ${v.reason}` : "Contact added" };
  } catch (e) {
    return fail(e);
  }
}

export async function makePrimary(contactId: string): Promise<Result> {
  const db = await getDb();
  const [c] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, contactId));
  await db.update(schema.contacts).set({ isPrimary: false }).where(eq(schema.contacts.leadId, c.leadId));
  await db.update(schema.contacts).set({ isPrimary: true }).where(eq(schema.contacts.id, contactId));
  await db
    .update(schema.messages)
    .set({ contactId })
    .where(and(eq(schema.messages.leadId, c.leadId), inArray(schema.messages.status, ["draft", "scheduled"])));
  refresh();
  return { ok: true };
}

export async function addLeadManually(form: FormData) {
  const db = await getDb();
  const w = await currentWorkspace();
  const [l] = await db
    .insert(schema.leads)
    .values({
      workspaceId: w.id, companyName: s(form, "companyName"), website: s(form, "website") || null, phone: s(form, "phone") || null,
      city: s(form, "city") || null, country: s(form, "country").toUpperCase() || null, campaignId: s(form, "campaignId") || null,
      foundEmails: s(form, "email") ? [s(form, "email").toLowerCase()] : [], source: "manual", sourceId: crypto.randomUUID(),
    })
    .returning();
  await enrichLead(l.id).catch(() => null);
  redirect(`/leads/${l.id}`);
}

/* ---------------- Messages / tasks ---------------- */

export async function saveMessage(id: string, subject: string | null, body: string): Promise<Result> {
  const db = await getDb();
  await db.update(schema.messages).set({ subject, body }).where(eq(schema.messages.id, id));
  refresh();
  return { ok: true, message: "Saved" };
}

export async function sendNow(id: string): Promise<Result> {
  try {
    await sendEmailMessage(id);
    refresh();
    return { ok: true, message: "Sent" };
  } catch (e) {
    refresh();
    return fail(e);
  }
}

export async function markDone(id: string, outcome?: string, note?: string): Promise<Result> {
  try {
    await completeTouch(id, { outcome, note });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function skip(id: string): Promise<Result> {
  await skipTouch(id);
  refresh();
  return { ok: true };
}

export async function snooze(id: string, days = 1): Promise<Result> {
  await snoozeTouch(id, days);
  refresh();
  return { ok: true };
}

export async function aiRewrite(id: string, instructions: string): Promise<{ ok: true; subject: string; body: string } | { ok: false; error: string }> {
  try {
    const db = await getDb();
    const w = await currentWorkspace();
    const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, id));
    const [l] = await db.select().from(schema.leads).where(eq(schema.leads.id, m.leadId));
    const [c] = l.campaignId ? await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, l.campaignId)) : [];
    const out = await rewriteMessage({
      workspace: w, lead: l, channel: m.channel as Channel, current: m, instructions, language: c ? writingLanguage(c, l) : "English",
    });
    await db.update(schema.messages).set({ subject: m.channel === "email" ? out.subject : null, body: out.body }).where(eq(schema.messages.id, id));
    refresh();
    return { ok: true, ...out };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------------- Suppression ---------------- */

export async function addSuppression(value: string): Promise<Result> {
  const v = value.trim().toLowerCase();
  if (!v.includes("@")) return { ok: false, error: "Enter an email or @domain" };
  const db = await getDb();
  await db.insert(schema.suppressions).values({ value: v, reason: "manual" }).onConflictDoNothing();
  refresh();
  return { ok: true };
}

export async function removeSuppression(id: string) {
  const db = await getDb();
  await db.delete(schema.suppressions).where(eq(schema.suppressions.id, id));
  refresh();
}

/* ---------------- Assistant ---------------- */

export async function sendChat(text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await getDb();
  const w = await currentWorkspace();
  const t = text.trim();
  if (!t) return { ok: true };
  await db.insert(schema.chatMessages).values({ workspaceId: w.id, role: "user", content: t });
  try {
    const past = await db
      .select()
      .from(schema.chatMessages)
      .where(eq(schema.chatMessages.workspaceId, w.id))
      .orderBy(desc(schema.chatMessages.createdAt))
      .limit(20);
    const history = past.reverse().map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    const { text: reply, actions, workspace: now } = await chat(w, history);
    await db.insert(schema.chatMessages).values({ workspaceId: w.id, role: "assistant", content: reply, actions });
    if (now.id !== w.id) {
      // The assistant moved to another workspace: carry this exchange over so the conversation continues there.
      await db.insert(schema.chatMessages).values({ workspaceId: now.id, role: "user", content: t });
      await db.insert(schema.chatMessages).values({ workspaceId: now.id, role: "assistant", content: reply, actions });
    }
    refresh();
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.insert(schema.chatMessages).values({ workspaceId: w.id, role: "assistant", content: `Something went wrong: ${msg}` });
    refresh();
    return { ok: false, error: msg };
  }
}

export async function clearChat() {
  const db = await getDb();
  const w = await currentWorkspace();
  await db.delete(schema.chatMessages).where(eq(schema.chatMessages.workspaceId, w.id));
  refresh();
}

export async function chatHistory() {
  const db = await getDb();
  const w = await currentWorkspace();
  return db.select().from(schema.chatMessages).where(eq(schema.chatMessages.workspaceId, w.id)).orderBy(asc(schema.chatMessages.createdAt)).limit(100);
}

export async function testMailboxAction(): Promise<Result> {
  const r = await testMailbox();
  if (r.ok) return { ok: true, message: `Mailbox works: test email sent to ${process.env.SMTP_USER}, replies can be read.` };
  return { ok: false, error: `Sending: ${r.smtp === "ok" ? r.sent : r.smtp} · Reading replies: ${r.imap}` };
}
