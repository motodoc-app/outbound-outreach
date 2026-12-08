import "server-only";
import nodemailer from "nodemailer";
import { and, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Lead, Stage, Workspace } from "@/db/schema";
import { logActivity } from "./activity";
import { addBusinessDays } from "./prospect";
import { classifyReply, draftReply, writingLanguage } from "./research";
import { aiProvider } from "./ai";
import { getWorkspace } from "./workspace";

/* ---------------- Email transport ---------------- */

export function smtpEnabled() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}
export function imapEnabled() {
  return !!((process.env.IMAP_HOST || process.env.SMTP_HOST) && process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
function mailer() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transport;
}

function fullBody(w: Workspace, body: string) {
  const sig = w.signature || [w.senderName, w.senderTitle && `${w.senderTitle}, ${w.name}`, w.website].filter(Boolean).join("\n");
  const optOut = process.env.EMAIL_OPT_OUT_LINE ?? "P.S. If this isn't relevant, just reply \"no\" and I won't contact you again.";
  return `${body.trim()}\n\n${sig}${optOut ? `\n\n${optOut}` : ""}`;
}

async function isSuppressed(email: string) {
  const db = await getDb();
  const e = email.toLowerCase();
  const rows = await db
    .select()
    .from(schema.suppressions)
    .where(inArray(schema.suppressions.value, [e, "@" + e.split("@")[1]]));
  return rows.length > 0;
}

export async function sentToday(workspaceId: string) {
  const db = await getDb();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.messages)
    .innerJoin(schema.leads, eq(schema.leads.id, schema.messages.leadId))
    .where(and(eq(schema.leads.workspaceId, workspaceId), eq(schema.messages.status, "sent"), gte(schema.messages.sentAt, start)));
  return r?.n ?? 0;
}

/** Send one email touch over SMTP. */
export async function sendEmailMessage(messageId: string) {
  if (!smtpEnabled()) throw new Error("Email sending isn't connected. Add SMTP settings to .env, or copy the email into your mail app and mark it done.");
  const db = await getDb();
  const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, messageId));
  if (!m || m.channel !== "email") throw new Error("Not an email");
  if (m.status === "sent") return m;
  const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, m.leadId));
  const w = (await getWorkspace(lead.workspaceId))!;
  const [contact] = m.contactId ? await db.select().from(schema.contacts).where(eq(schema.contacts.id, m.contactId)) : [];
  const to = contact?.email;
  if (!to) throw new Error("This lead has no email address");
  if (contact.emailStatus === "invalid") throw new Error("The email address failed verification");
  if (await isSuppressed(to)) throw new Error(`${to} is on the do-not-contact list`);
  if ((await sentToday(w.id)) >= w.dailySendLimit) throw new Error(`Daily send limit (${w.dailySendLimit}) reached for ${w.name}`);

  // Thread follow-ups under the first email.
  const prev = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.leadId, m.leadId), eq(schema.messages.channel, "email"), eq(schema.messages.status, "sent"), isNotNull(schema.messages.externalId)))
    .orderBy(schema.messages.sentAt);
  const first = prev[0];
  const subject = m.subject || (first?.subject ? `Re: ${first.subject}` : `${lead.companyName}`);
  const from = w.senderEmail || process.env.SMTP_FROM || process.env.SMTP_USER!;
  try {
    const info = await mailer().sendMail({
      from: w.senderName ? `"${w.senderName}" <${from}>` : from,
      to: contact.name ? `"${contact.name}" <${to}>` : to,
      subject: first && !m.subject ? subject : subject,
      text: fullBody(w, m.body),
      headers: {
        "List-Unsubscribe": `<mailto:${from}?subject=unsubscribe>`,
        ...(first?.externalId ? { "In-Reply-To": first.externalId, References: prev.map((p) => p.externalId).join(" ") } : {}),
      },
    });
    const [updated] = await db
      .update(schema.messages)
      .set({ status: "sent", sentAt: new Date(), externalId: info.messageId, error: null })
      .where(eq(schema.messages.id, m.id))
      .returning();
    await afterTouch(lead, "email_sent", `Email sent to ${to}: “${subject}”`);
    return updated;
  } catch (e) {
    await db.update(schema.messages).set({ status: "failed", error: (e as Error).message }).where(eq(schema.messages.id, m.id));
    throw e;
  }
}

async function afterTouch(lead: Lead, type: string, summary: string) {
  const db = await getDb();
  if (lead.stage === "qualified" || lead.stage === "new") {
    await db.update(schema.leads).set({ stage: "contacted" }).where(eq(schema.leads.id, lead.id));
  }
  await logActivity({ workspaceId: lead.workspaceId, leadId: lead.id, type, summary });
}

/* ---------------- Sequences ---------------- */

/** Start the follow-up sequence for leads: drafts become scheduled tasks with due dates. */
export async function enrolLeads(leadIds: string[], start = new Date()) {
  const db = await getDb();
  let n = 0;
  for (const id of leadIds) {
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, id));
    if (!lead || lead.enrolledAt || ["won", "lost", "disqualified", "replied", "meeting"].includes(lead.stage)) continue;
    const msgs = await db.select().from(schema.messages).where(and(eq(schema.messages.leadId, id), eq(schema.messages.status, "draft")));
    if (!msgs.length) continue;
    await db.update(schema.leads).set({ enrolledAt: start }).where(eq(schema.leads.id, id));
    for (const m of msgs) {
      await db.update(schema.messages).set({ status: "scheduled", dueAt: addBusinessDays(start, m.day) }).where(eq(schema.messages.id, m.id));
    }
    await logActivity({ workspaceId: lead.workspaceId, leadId: id, type: "system", summary: `Outreach started (${msgs.length} touches scheduled)` });
    n++;
  }
  return n;
}

export async function stopSequence(leadId: string, why: string) {
  const db = await getDb();
  await db
    .update(schema.messages)
    .set({ status: "skipped", error: why })
    .where(and(eq(schema.messages.leadId, leadId), inArray(schema.messages.status, ["scheduled", "draft"])));
}

const STOP_STAGES: Stage[] = ["replied", "meeting", "won", "lost", "disqualified"];

export async function setStage(leadId: string, stage: Stage, opts: { reason?: string; value?: number | null } = {}) {
  const db = await getDb();
  const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
  if (!lead) throw new Error("Lead not found");
  const closed = stage === "won" || stage === "lost";
  await db
    .update(schema.leads)
    .set({
      stage,
      closedAt: closed ? new Date() : null,
      closeReason: opts.reason ?? (closed || stage === "disqualified" ? lead.closeReason : null),
      ...(opts.value !== undefined ? { dealValue: opts.value } : {}),
    })
    .where(eq(schema.leads.id, leadId));
  if (STOP_STAGES.includes(stage)) await stopSequence(leadId, `Stopped: lead moved to ${stage}`);
  await logActivity({
    workspaceId: lead.workspaceId,
    leadId,
    type: "stage",
    summary: `Moved from ${lead.stage} to ${stage}${opts.reason ? ` — ${opts.reason}` : ""}`,
  });
}

/** Mark a manual touch (LinkedIn, call, copy-pasted email) as done. */
export async function completeTouch(messageId: string, opts: { outcome?: string; note?: string } = {}) {
  const db = await getDb();
  const [m] = await db.select().from(schema.messages).where(eq(schema.messages.id, messageId));
  if (!m) throw new Error("Task not found");
  const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, m.leadId));
  await db
    .update(schema.messages)
    .set({ status: "done", sentAt: new Date(), outcome: opts.outcome ?? null })
    .where(eq(schema.messages.id, messageId));
  const label: Record<string, string> = {
    email: "Email sent manually",
    linkedin_connect: "LinkedIn connection request sent",
    linkedin_dm: "LinkedIn message sent",
    call: "Called",
    sms: "SMS sent",
    whatsapp: "WhatsApp sent",
  };
  const outcomeText: Record<string, string> = {
    no_answer: "no answer", voicemail: "left voicemail", interested: "interested", not_interested: "not interested",
    callback: "asked to call back", meeting: "meeting booked", wrong_number: "wrong number",
  };
  await afterTouch(
    lead,
    m.channel === "call" ? "call" : m.channel.startsWith("linkedin") ? "linkedin" : "email_sent",
    `${label[m.channel]}${opts.outcome ? ` · ${outcomeText[opts.outcome] ?? opts.outcome}` : ""}${opts.note ? ` — ${opts.note}` : ""}`,
  );
  if (opts.outcome === "meeting") await setStage(lead.id, "meeting");
  if (opts.outcome === "interested") await setStage(lead.id, "replied", { reason: "Interested on the phone" });
  if (opts.outcome === "not_interested") await setStage(lead.id, "lost", { reason: "Not interested (call)" });
  if (opts.outcome === "wrong_number") await logActivity({ workspaceId: lead.workspaceId, leadId: lead.id, type: "note", summary: "Phone number is wrong" });
  if (opts.outcome === "callback" || opts.outcome === "no_answer") {
    // Retry the call two business days later.
    await db.insert(schema.messages).values({
      leadId: m.leadId, contactId: m.contactId, step: m.step, day: m.day, channel: "call", body: m.body, status: "scheduled",
      dueAt: addBusinessDays(new Date(), opts.outcome === "callback" ? 1 : 2),
    });
  }
}

export async function skipTouch(messageId: string) {
  const db = await getDb();
  await db.update(schema.messages).set({ status: "skipped" }).where(eq(schema.messages.id, messageId));
}

export async function snoozeTouch(messageId: string, days = 1) {
  const db = await getDb();
  await db.update(schema.messages).set({ dueAt: addBusinessDays(new Date(), days) }).where(eq(schema.messages.id, messageId));
}

/** Record a reply (from IMAP or entered by hand). Stops the sequence. */
export async function recordReply(leadId: string, text: string, from?: string, messageId?: string) {
  const db = await getDb();
  if (messageId) {
    const dup = await db
      .select({ id: schema.activities.id })
      .from(schema.activities)
      .where(and(eq(schema.activities.leadId, leadId), sql`${schema.activities.meta}->>'messageId' = ${messageId}`));
    if (dup.length) return null;
  }
  const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
  if (!lead) return null;
  const w = (await getWorkspace(lead.workspaceId))!;
  const c = await classifyReply(text, w).catch(() => null);
  await logActivity({
    workspaceId: lead.workspaceId,
    leadId,
    type: "reply",
    summary: `Reply${from ? ` from ${from}` : ""}${c ? ` · ${c.intent.replace(/_/g, " ")}: ${c.summary}` : ""}`,
    meta: { text: text.slice(0, 4000), ...(messageId ? { messageId } : {}), ...(c ?? {}) },
  });
  if (c?.intent === "unsubscribe" || c?.intent === "not_interested") {
    if (from) await db.insert(schema.suppressions).values({ value: from.toLowerCase(), reason: c.intent }).onConflictDoNothing();
    await setStage(leadId, "lost", { reason: c.intent === "unsubscribe" ? "Asked not to be contacted" : "Not interested" });
  } else if (c?.intent === "out_of_office") {
    // Push remaining touches a week out instead of stopping.
    await db
      .update(schema.messages)
      .set({ dueAt: sql`${schema.messages.dueAt} + interval '7 days'` })
      .where(and(eq(schema.messages.leadId, leadId), eq(schema.messages.status, "scheduled")));
  } else if (!["replied", "meeting", "won"].includes(lead.stage)) {
    await setStage(leadId, "replied");
  }
  // Answer anything that deserves an answer. It lands on Today as a draft to check; replies are never sent automatically.
  if (aiProvider() && (!c || ["interested", "question", "referral", "other"].includes(c.intent))) {
    await draftReplyFor(leadId, text).catch(() => null);
  }
  return c;
}

/** Drafts the answer to a lead's latest reply and puts it on the Today queue. */
export async function draftReplyFor(leadId: string, theirText?: string, instructions?: string) {
  const db = await getDb();
  const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
  if (!lead) throw new Error("Lead not found");
  const w = (await getWorkspace(lead.workspaceId))!;
  if (!theirText) {
    const [last] = await db
      .select()
      .from(schema.activities)
      .where(and(eq(schema.activities.leadId, leadId), eq(schema.activities.type, "reply")))
      .orderBy(sql`${schema.activities.createdAt} desc`)
      .limit(1);
    theirText = (last?.meta as { text?: string } | null)?.text;
    if (!theirText) throw new Error("No reply logged for this lead yet. Paste their reply first.");
  }
  const [campaign] = lead.campaignId ? await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, lead.campaignId)) : [];
  const sent = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.leadId, leadId), inArray(schema.messages.status, ["sent", "done"])))
    .orderBy(schema.messages.step);
  const contacts = await db.select().from(schema.contacts).where(eq(schema.contacts.leadId, leadId));
  const primary = contacts.find((x) => x.isPrimary) ?? contacts[0];
  const out = await draftReply({
    workspace: w,
    lead,
    contactName: primary?.name,
    theirReply: theirText,
    thread: sent.map((m) => ({ channel: m.channel, subject: m.subject, body: m.body })),
    language: campaign ? writingLanguage(campaign, lead) : "English",
    instructions,
  });
  const lastSubject = [...sent].reverse().find((m) => m.subject)?.subject;
  const step = Math.max(-1, ...(await db.select({ s: schema.messages.step }).from(schema.messages).where(eq(schema.messages.leadId, leadId))).map((r) => r.s)) + 1;
  // Replace an earlier unsent answer instead of stacking them.
  await db
    .update(schema.messages)
    .set({ status: "skipped", error: "Replaced by a newer reply draft" })
    .where(and(eq(schema.messages.leadId, leadId), eq(schema.messages.status, "scheduled"), eq(schema.messages.day, -1)));
  const [m] = await db
    .insert(schema.messages)
    .values({
      leadId,
      contactId: primary?.id ?? null,
      step,
      day: -1, // marks an answer to their reply rather than a sequence step
      channel: "email",
      subject: lastSubject ? (/^re:/i.test(lastSubject) ? lastSubject : `Re: ${lastSubject}`) : out.subject, // keep the thread
      body: out.body,
      status: "scheduled",
      dueAt: new Date(),
    })
    .returning();
  await logActivity({ workspaceId: lead.workspaceId, leadId, type: "system", summary: "Answer to their reply drafted — check it on Today" });
  return m;
}

/* ---------------- Background work ---------------- */

/** Sends due emails for campaigns with auto-send on, inside sending hours, within daily limits. */
export async function sendDueEmails() {
  if (!smtpEnabled()) return 0;
  const [from, to] = (process.env.SEND_HOURS || "8-17").split("-").map(Number);
  const h = new Date().getHours();
  if (h < from || h >= to) return 0;
  const db = await getDb();
  const due = await db
    .select({ id: schema.messages.id })
    .from(schema.messages)
    .innerJoin(schema.leads, eq(schema.leads.id, schema.messages.leadId))
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.leads.campaignId))
    .where(
      and(
        eq(schema.messages.status, "scheduled"),
        eq(schema.messages.channel, "email"),
        lte(schema.messages.dueAt, new Date()),
        eq(schema.campaigns.autoSend, true),
        gte(schema.messages.day, 0), // answers to replies are always checked by a person first
        inArray(schema.leads.stage, ["qualified", "contacted"]),
      ),
    )
    .limit(20);
  let sent = 0;
  for (const m of due) {
    try {
      await sendEmailMessage(m.id);
      sent++;
      await new Promise((r) => setTimeout(r, 20000 + Math.random() * 40000)); // spread sends out
    } catch {
      /* error is stored on the message */
    }
  }
  return sent;
}

/** Checks the inbox for replies from leads (IMAP). */
export async function checkReplies() {
  if (!imapEnabled()) return 0;
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({
    host: process.env.IMAP_HOST || process.env.SMTP_HOST!.replace(/^smtp\./, "imap."),
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASS! },
    logger: false,
  });
  const db = await getDb();
  const contacted = await db
    .select({ leadId: schema.leads.id, email: schema.contacts.email, stage: schema.leads.stage })
    .from(schema.contacts)
    .innerJoin(schema.leads, eq(schema.leads.id, schema.contacts.leadId))
    .where(and(isNotNull(schema.contacts.email), inArray(schema.leads.stage, ["contacted", "qualified"])));
  const byEmail = new Map(contacted.map((c) => [c.email!.toLowerCase(), c.leadId]));
  const byDomain = new Map(contacted.map((c) => [c.email!.toLowerCase().split("@")[1], c.leadId]));
  if (!byEmail.size) return 0;
  let found = 0;
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const since = new Date(Date.now() - 3 * 864e5);
      const uids = (await client.search({ since, seen: false }, { uid: true })) || [];
      for await (const msg of client.fetch(uids.slice(-200), { envelope: true, source: true }, { uid: true })) {
        const from = msg.envelope?.from?.[0]?.address?.toLowerCase();
        if (!from) continue;
        const domain = from.split("@")[1];
        const leadId = byEmail.get(from) ?? (!/gmail|outlook|hotmail|yahoo|icloud/.test(domain) ? byDomain.get(domain) : undefined);
        if (!leadId) continue;
        const raw = msg.source?.toString("utf8") ?? "";
        const body = raw.split(/\r?\n\r?\n/).slice(1).join("\n\n").slice(0, 6000);
        const r = await recordReply(leadId, `${msg.envelope?.subject ?? ""}\n\n${body}`, from, msg.envelope?.messageId ?? undefined);
        if (r !== null) found++;
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return found;
}

/** Checks the mailbox end to end: SMTP login, a real test email to yourself, and IMAP login. */
export async function testMailbox(to?: string) {
  const out: { smtp: string; sent: string; imap: string; ok: boolean } = { smtp: "not configured", sent: "skipped", imap: "skipped", ok: false };
  if (!smtpEnabled()) return out;
  const timeout = <T,>(p: Promise<T>, ms = 20000) =>
    Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`no answer after ${ms / 1000}s (the host may block mail ports)`)), ms))]);
  try {
    await timeout(mailer().verify());
    out.smtp = "ok";
    const target = to || process.env.SMTP_USER!;
    await timeout(
      mailer().sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: target,
        subject: "Outbound: mailbox test",
        text: "This is a test from your Outbound CRM. Sending works.",
      }),
    );
    out.sent = `ok (to ${target})`;
  } catch (e) {
    if (out.smtp !== "ok") out.smtp = `failed: ${(e as Error).message}`;
    else out.sent = `failed: ${(e as Error).message}`;
  }
  try {
    const { ImapFlow } = await import("imapflow");
    const client = new ImapFlow({
      host: process.env.IMAP_HOST || process.env.SMTP_HOST!.replace(/^smtp\./, "imap."),
      port: Number(process.env.IMAP_PORT || 993),
      secure: true,
      auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASS! },
      logger: false,
    });
    await timeout(client.connect());
    await client.logout();
    out.imap = "ok";
  } catch (e) {
    const x = e as Error & { responseText?: string; authenticationFailed?: boolean };
    out.imap = `failed: ${x.authenticationFailed ? "Gmail rejected the login (check the app password)" : x.message}${x.responseText ? ` (${x.responseText})` : ""}`;
  }
  out.ok = out.smtp === "ok" && out.sent.startsWith("ok") && out.imap === "ok";
  return out;
}
