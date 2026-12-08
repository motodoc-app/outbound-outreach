import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { Campaign, Contact, EmailStatus, JobLog, Lead, Research, Verification, Workspace } from "@/db/schema";
import { AINotConfigured, aiProvider, generateObject } from "./ai";
import { crawlSite } from "./enrich/crawl";
import { hunterDomainSearch, hunterEnabled } from "./sources/hunter";
import { placesEnabled, searchPlaces } from "./sources/places";
import { geocode, searchOSM } from "./sources/osm";
import { searchWeb } from "./sources/web";
import { domainOf, isPlatformDomain, type RawBusiness } from "./sources/types";
import { isFreeEmail, isRoleEmail, verifyEmail, verifyPhone } from "./verify";
import { draftSequence, researchLead } from "./research";
import { logActivity } from "./activity";
import { getWorkspace } from "./workspace";

/* ---------------- Job plumbing ---------------- */

/** Errors that will fail every lead the same way (bad key, no credit): stop the job instead of burning through leads. */
export function isFatalAIError(e: unknown) {
  const status = (e as { status?: number })?.status;
  return e instanceof AINotConfigured || status === 401 || status === 403 || (status === 429 && /quota|credit|billing/i.test(String((e as Error).message)));
}

async function patchJob(jobId: string, patch: Partial<typeof schema.jobs.$inferInsert>, log?: Omit<JobLog, "at">) {
  const db = await getDb();
  const set: Record<string, unknown> = { ...patch, updatedAt: new Date() };
  if (log) {
    const entry = JSON.stringify([{ ...log, at: new Date().toISOString() }]);
    set.log = sql`(${schema.jobs.log} || ${entry}::jsonb)`;
  }
  await db.update(schema.jobs).set(set).where(eq(schema.jobs.id, jobId));
}

const running = (globalThis as unknown as { __jobs?: Set<string> }).__jobs ?? new Set<string>();
(globalThis as unknown as { __jobs?: Set<string> }).__jobs = running;

export async function startProspecting(campaignId: string): Promise<string> {
  const db = await getDb();
  const [c] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
  if (!c) throw new Error("Campaign not found");
  const [job] = await db
    .insert(schema.jobs)
    .values({ workspaceId: c.workspaceId, campaignId, type: "prospect", status: "queued", total: c.targetCount })
    .returning();
  await db.update(schema.campaigns).set({ status: "running" }).where(eq(schema.campaigns.id, campaignId));
  void runProspectJob(job.id);
  return job.id;
}

/** Re-attach jobs that were interrupted by a restart. */
export async function resumeJobs() {
  const db = await getDb();
  const stale = await db.select().from(schema.jobs).where(inArray(schema.jobs.status, ["queued", "running"]));
  for (const j of stale) void runProspectJob(j.id);
}

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

/* ---------------- Finding businesses ---------------- */

async function queryVariants(niche: string, location: string): Promise<string[]> {
  const base = `${niche} in ${location}`;
  if (!aiProvider()) return [base];
  try {
    const { queries } = await generateObject({
      schema: z.object({ queries: z.array(z.string()) }),
      effort: "low",
      system: "You write Google Maps search queries.",
      prompt: `We want as many distinct "${niche}" businesses in "${location}" as possible. Google returns at most 60 per query, so give 5 different queries: synonyms (include the local-language term), sub-types, and nearby districts or towns. Each like "<term> in <place>".`,
    });
    return [base, ...queries].slice(0, 6);
  } catch {
    return [base];
  }
}

async function findBusinesses(c: Campaign, want: number, log: (t: string) => Promise<void>): Promise<RawBusiness[]> {
  const found = new Map<string, RawBusiness>();
  if (placesEnabled()) {
    for (const q of await queryVariants(c.niche, c.location)) {
      if (found.size >= want) break;
      try {
        const rows = await searchPlaces(q, 60);
        rows.forEach((r) => found.set(r.sourceId, r));
        await log(`Google Maps "${q}": ${rows.length} results`);
      } catch (e) {
        await log(`Google Maps error: ${(e as Error).message}`);
        break;
      }
    }
  }
  if (found.size < want) {
    const { results, note } = await searchOSM(c.niche, c.location, want);
    results.forEach((r) => found.set(r.sourceId, r));
    await log(note);
  }
  // Maps miss online and B2B businesses (agencies, SaaS, creators…): top up from a web search.
  if (found.size < want) {
    const seen = new Set([...found.values()].map((b) => domainOf(b.website)).filter(Boolean));
    const web = await searchWeb({ niche: c.niche, location: c.location, criteria: c.criteria, country: c.country }, want - found.size, log);
    web.filter((b) => !seen.has(domainOf(b.website))).forEach((b) => found.set(`web:${b.sourceId}`, b));
  }
  return [...found.values()].filter((b) => !b.closed);
}

/* ---------------- Enrichment ---------------- */

const DECISION = /owner|founder|co-founder|ceo|managing|director|partner|principal|president|omistaja|toimitusjohtaja|yrittäjä|perustaja|osakas|johtaja|inhaber|geschäftsführer|propriet|gerente|dueño|fundador|vd|daglig leder|eigenaar/i;

type Candidate = { name: string | null; title: string | null; email: string | null; phone: string | null; linkedinUrl: string | null; source: string };

function pickPrimary<T extends Candidate & { emailStatus: EmailStatus }>(cands: T[], domain: string | null) {
  const score = (c: T) => {
    let s = 0;
    if (c.email) s += c.emailStatus === "valid" ? 50 : c.emailStatus === "risky" ? 25 : c.emailStatus === "unknown" ? 15 : -100;
    if (c.email && domain && c.email.endsWith("@" + domain)) s += 10;
    if (c.email && !isRoleEmail(c.email)) s += 15;
    if (c.name) s += 10;
    if (c.title && DECISION.test(c.title)) s += 25;
    if (c.linkedinUrl) s += 5;
    if (c.phone) s += 5;
    return s;
  };
  return [...cands].sort((a, b) => score(b) - score(a));
}

export function leadScore(fit: number | null, v: Verification, contact: { name?: string | null; emailStatus?: EmailStatus } | null, hasLinkedin: boolean) {
  let data = 0;
  if (contact?.emailStatus === "valid") data += 40;
  else if (contact?.emailStatus === "risky" || contact?.emailStatus === "unknown") data += 20;
  if (v.phone?.valid) data += 20;
  if (v.website?.ok) data += 15;
  if (hasLinkedin) data += 10;
  if (contact?.name) data += 15;
  const f = fit ?? 50;
  return Math.round(Math.min(100, f * 0.6 + Math.min(100, data) * 0.4));
}

export async function enrichLead(leadId: string, opts: { draft?: boolean } = {}): Promise<Lead> {
  const db = await getDb();
  const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, leadId));
  if (!lead) throw new Error("Lead not found");
  const workspace = (await getWorkspace(lead.workspaceId))!;
  const campaign = lead.campaignId
    ? (await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, lead.campaignId)))[0]
    : null;

  const verification: Verification = { ...(lead.verification ?? {}), checkedAt: new Date().toISOString() };
  const patch: Partial<Lead> = {};
  let domain = domainOf(lead.website);
  if (isPlatformDomain(domain)) {
    if (domain?.includes("facebook")) patch.facebookUrl = lead.website;
    if (domain?.includes("instagram")) patch.instagramUrl = lead.website;
    domain = null;
  }

  // 1. Website
  let siteText = "";
  const cands: Candidate[] = [];
  const foundEmails = new Set<string>(lead.foundEmails ?? []);
  if (domain && lead.website) {
    const site = await crawlSite(lead.website);
    verification.website = { ok: site.ok, status: site.status, checkedAt: new Date().toISOString() };
    if (site.ok) {
      siteText = [site.title, site.description, site.text].filter(Boolean).join("\n");
      site.emails.forEach((e) => foundEmails.add(e));
      const company = site.linkedin.find((u) => /\/company\//.test(u));
      if (company && !lead.linkedinUrl) patch.linkedinUrl = company;
      if (site.instagram && !lead.instagramUrl) patch.instagramUrl = site.instagram;
      if (site.facebook && !lead.facebookUrl) patch.facebookUrl = site.facebook;
      if (!lead.phone && site.phones[0]) patch.phone = site.phones[0];
    }
  }

  // 2. Contact database
  let hunterNote = "";
  if (domain && hunterEnabled()) {
    try {
      const h = await hunterDomainSearch(domain);
      if (h.linkedin && !lead.linkedinUrl && !patch.linkedinUrl) patch.linkedinUrl = h.linkedin;
      for (const p of h.people) {
        cands.push({ name: p.name, title: p.title, email: p.email, phone: p.phone, linkedinUrl: p.linkedin, source: "hunter" });
        foundEmails.add(p.email);
      }
      hunterNote = h.people.length ? `Hunter found ${h.people.length} contacts` : "";
    } catch {
      /* ignore */
    }
  }

  // 3. Phone
  const phone = patch.phone ?? lead.phone;
  if (phone) verification.phone = verifyPhone(phone, lead.country ?? campaign?.country);

  // 4. Research
  let research: Research | null = (lead.research as Research | null) ?? null;
  let fit: number | null = null;
  let relevant = true;
  let researchFailed = false;
  try {
    const r = await researchLead({
      workspace,
      campaign: campaign ?? ({ niche: lead.category ?? "", location: lead.city ?? "", criteria: "", decisionMakers: "Owner, CEO" } as Campaign),
      lead: { ...lead, ...patch },
      siteText,
      extra: `Emails seen: ${[...foundEmails].join(", ") || "none"}\n${hunterNote}`,
    });
    if (r) {
      fit = Math.max(0, Math.min(100, r.fitScore));
      relevant = r.isRelevant;
      research = {
        summary: r.summary, services: r.services, signals: r.signals, painPoints: r.painPoints, hooks: r.hooks,
        fitReason: r.fitReason, sizeEstimate: r.sizeEstimate, language: "",
      };
      for (const p of r.people) {
        cands.push({ name: p.name, title: p.title || null, email: p.email || null, phone: p.phone || null, linkedinUrl: null, source: "website" });
        if (p.email) foundEmails.add(p.email.toLowerCase());
      }
    }
  } catch (e) {
    if (isFatalAIError(e)) throw e;
    researchFailed = true;
    await logActivity({ workspaceId: lead.workspaceId, leadId, type: "system", summary: `Research failed: ${(e as Error).message}` });
  }

  // Generic inboxes become a nameless contact candidate.
  for (const e of foundEmails) {
    if (!cands.some((c) => c.email?.toLowerCase() === e)) cands.push({ name: null, title: null, email: e, phone: null, linkedinUrl: null, source: "website" });
  }
  // Keep emails on their own domain, or free-mail addresses (common for small businesses).
  const usable = cands.filter((c) => !c.email || !domain || c.email.endsWith("@" + domain) || isFreeEmail(c.email) || c.source === "hunter");

  // 5. Verify emails (deep check only on the best few, to save verifier credits)
  const checked = await Promise.all(
    usable.slice(0, 8).map(async (c, i) => {
      if (!c.email) return { ...c, emailStatus: "unknown" as EmailStatus, emailNote: null as string | null };
      const v = await verifyEmail(c.email, { deep: i < 2 });
      return { ...c, emailStatus: v.status, emailNote: v.reason };
    }),
  );
  const ranked = pickPrimary(checked, domain);

  // 6. Save contacts (replace previous auto-found ones, keep manual)
  await db.delete(schema.contacts).where(and(eq(schema.contacts.leadId, leadId), sql`${schema.contacts.source} <> 'manual'`));
  const manual = await db.select().from(schema.contacts).where(eq(schema.contacts.leadId, leadId));
  const seen = new Set(manual.map((m) => (m.email ?? m.name ?? "").toLowerCase()));
  const rows = ranked
    .filter((c) => {
      const k = (c.email ?? c.name ?? "").toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 6)
    .map((c, i) => ({
      leadId, name: c.name, title: c.title, email: c.email, emailStatus: c.emailStatus, emailNote: c.emailNote,
      phone: c.phone, linkedinUrl: c.linkedinUrl, source: c.source, isPrimary: manual.length === 0 && i === 0,
    }));
  if (rows.length) await db.insert(schema.contacts).values(rows);
  const primary = manual.find((m) => m.isPrimary) ?? rows.find((r) => r.isPrimary) ?? null;
  if (primary?.email) verification.email = { status: primary.emailStatus, reason: primary.emailNote ?? "", provider: "" };

  const score = leadScore(fit, verification, primary, !!(patch.linkedinUrl ?? lead.linkedinUrl ?? primary?.linkedinUrl));
  const hasChannel = primary?.emailStatus === "valid" || primary?.emailStatus === "risky" || !!verification.phone?.valid;
  const minScore = campaign?.minScore ?? 0;
  let stage = lead.stage;
  let closeReason = lead.closeReason;
  if (researchFailed && lead.stage === "new") [stage, closeReason] = ["new", "Research failed — open the lead and try again"];
  else if (lead.stage === "new" || lead.stage === "disqualified") {
    if (!relevant) [stage, closeReason] = ["disqualified", "Not in the target niche"];
    else if (!hasChannel) [stage, closeReason] = ["disqualified", "No verified email or phone"];
    else if (score < minScore) [stage, closeReason] = ["disqualified", `Score ${score} is below ${minScore}`];
    else [stage, closeReason] = ["qualified", null];
  }

  const [updated] = await db
    .update(schema.leads)
    .set({ ...patch, foundEmails: [...foundEmails].slice(0, 20), verification, research, score, stage, closeReason, enrichStatus: "done" })
    .where(eq(schema.leads.id, leadId))
    .returning();

  await logActivity({
    workspaceId: lead.workspaceId,
    leadId,
    type: "research",
    summary: stage === "disqualified" ? `Researched · disqualified: ${closeReason}` : `Researched · score ${score}`,
  });

  if (opts.draft !== false && stage === "qualified" && campaign) {
    try {
      await writeDrafts(updated, campaign, workspace);
    } catch (e) {
      if (isFatalAIError(e)) throw e;
      await logActivity({ workspaceId: lead.workspaceId, leadId, type: "system", summary: `Writing messages failed: ${(e as Error).message}` });
    }
  }
  return updated;
}

/** (Re)write the whole sequence for a lead. Leaves sent/done touches alone. */
export async function writeDrafts(lead: Lead, campaign: Campaign, workspace: Workspace) {
  const db = await getDb();
  const contacts = await db.select().from(schema.contacts).where(eq(schema.contacts.leadId, lead.id));
  const primary = contacts.find((c) => c.isPrimary) ?? contacts[0] ?? null;
  const done = await db
    .select({ step: schema.messages.step })
    .from(schema.messages)
    .where(and(eq(schema.messages.leadId, lead.id), inArray(schema.messages.status, ["sent", "done", "skipped"])));
  const doneSteps = new Set(done.map((d) => d.step));
  const canEmail = !!primary?.email && primary.emailStatus !== "invalid";
  const canCall = !!(lead.verification as Verification)?.phone?.valid || !!primary?.phone;
  const steps = campaign.sequence
    .map((s, index) => ({ ...s, index }))
    .filter((s) => !doneSteps.has(s.index))
    .filter((s) => (s.channel === "email" ? canEmail : ["call", "sms", "whatsapp"].includes(s.channel) ? canCall : true));
  if (!steps.length) return;
  const drafts = await draftSequence({ workspace, campaign, lead, contact: primary, steps });
  await db.delete(schema.messages).where(and(eq(schema.messages.leadId, lead.id), inArray(schema.messages.status, ["draft", "scheduled"])));
  const due = (day: number) => (lead.enrolledAt ? addBusinessDays(lead.enrolledAt, day) : null);
  await db.insert(schema.messages).values(
    steps.map((s) => {
      const d = drafts.find((x) => x.step === s.index);
      return {
        leadId: lead.id,
        contactId: primary?.id ?? null,
        step: s.index,
        day: s.day,
        channel: s.channel,
        subject: s.channel === "email" ? d?.subject || null : null,
        body: d?.body ?? "",
        status: lead.enrolledAt ? "scheduled" : "draft",
        dueAt: due(s.day),
      };
    }),
  );
}

/** Day 0 is the day you press start (even on a weekend); later touches skip weekends. */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from);
  if (days <= 0) return d;
  d.setDate(d.getDate() + days);
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return d;
}

/* ---------------- The job ---------------- */

export async function runProspectJob(jobId: string) {
  if (running.has(jobId)) return;
  running.add(jobId);
  const db = await getDb();
  try {
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, jobId));
    if (!job?.campaignId) return;
    const [campaign] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, job.campaignId));
    const log = (text: string, level: JobLog["level"] = "info") => patchJob(jobId, {}, { level, text });
    await patchJob(jobId, { status: "running", phase: "Finding businesses" }, { level: "info", text: `Searching for ${campaign.niche} in ${campaign.location}` });

    if (!campaign.country) {
      const g = await geocode(campaign.location).catch(() => null);
      if (g?.countryCode) {
        campaign.country = g.countryCode;
        await db.update(schema.campaigns).set({ country: g.countryCode }).where(eq(schema.campaigns.id, campaign.id));
      }
    }

    // Already-qualified leads from a previous run count toward the target.
    const existing = await db.select().from(schema.leads).where(eq(schema.leads.workspaceId, campaign.workspaceId));
    const haveIds = new Set(existing.map((l) => `${l.source}:${l.sourceId}`));
    const haveDomains = new Set(existing.map((l) => l.domain).filter(Boolean));
    const haveNames = new Set(existing.map((l) => `${l.companyName.toLowerCase()}|${(l.city ?? "").toLowerCase()}`));
    let qualified = existing.filter((l) => l.campaignId === campaign.id && !["new", "disqualified"].includes(l.stage)).length;

    const raw = await findBusinesses(campaign, Math.min(400, campaign.targetCount * 3), log);
    const fresh = raw.filter((b) => {
      const d = domainOf(b.website);
      return !haveIds.has(`${b.source}:${b.sourceId}`) && !(d && !isPlatformDomain(d) && haveDomains.has(d)) && !haveNames.has(`${b.name.toLowerCase()}|${(b.city ?? "").toLowerCase()}`);
    });
    // Businesses with a website and phone first: they enrich into the best leads.
    fresh.sort((a, b) => Number(!!b.website) * 2 + Number(!!b.phone) - (Number(!!a.website) * 2 + Number(!!a.phone)) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0));
    await log(`${raw.length} businesses found, ${fresh.length} new. Researching until ${campaign.targetCount} qualified leads…`);
    if (!fresh.length) await log("Nothing new to research. Try a wider location or another niche wording.", "warn");

    await patchJob(jobId, { phase: "Researching & verifying", progress: qualified, total: campaign.targetCount });
    let cursor = 0;
    let inFlight = 0;
    // Only research as many at once as are still needed, so we stop at the target.
    const takeNext = async () => {
      while (qualified < campaign.targetCount && cursor < fresh.length) {
        if (qualified + inFlight < campaign.targetCount) {
          inFlight++;
          return fresh[cursor++];
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      return null;
    };
    await pool(Array.from({ length: 4 }), 4, async () => {
      for (let b = await takeNext(); b; b = await takeNext()) {
        const d = domainOf(b.website);
        try {
          const [lead] = await db
            .insert(schema.leads)
            .values({
              workspaceId: campaign.workspaceId, campaignId: campaign.id, companyName: b.name, website: b.website ?? null,
              domain: d && !isPlatformDomain(d) ? d : null, phone: b.phone ?? null, address: b.address ?? null, city: b.city ?? null,
              country: b.country ?? campaign.country, category: b.category ?? null, rating: b.rating ?? null, reviewCount: b.reviewCount ?? null,
              mapsUrl: b.mapsUrl ?? null, source: b.source, sourceId: b.sourceId, foundEmails: b.email ? [b.email.toLowerCase()] : [],
            })
            .onConflictDoNothing()
            .returning();
          if (!lead) continue;
          const done = await enrichLead(lead.id, { draft: true });
          if (done.stage === "qualified") {
            qualified++;
            await log(`✓ ${done.companyName} — score ${done.score}`);
          } else {
            await log(`– ${done.companyName}: ${done.closeReason}`);
          }
          await patchJob(jobId, { progress: Math.min(qualified, campaign.targetCount) });
        } catch (e) {
          if (isFatalAIError(e)) {
            cursor = fresh.length; // stop the other workers too
            throw new Error(`The AI provider rejected the request (${(e as Error).message}). Check the API key and billing for your AI provider.`);
          }
          await log(`${b.name}: ${(e as Error).message}`, "error");
        } finally {
          inFlight--;
        }
      }
    });

    await patchJob(jobId, { status: "done", phase: "Done", progress: Math.min(qualified, campaign.targetCount) }, {
      level: qualified >= campaign.targetCount ? "info" : "warn",
      text: `${qualified} qualified leads ready${qualified < campaign.targetCount ? " (fewer than the target: widen the location or lower the minimum score)" : ""}.`,
    });
    await db.update(schema.campaigns).set({ status: "active" }).where(eq(schema.campaigns.id, campaign.id));
    await logActivity({ workspaceId: campaign.workspaceId, type: "system", summary: `${campaign.name}: ${qualified} qualified leads ready` });
    if (campaign.autoEnrol) {
      const { enrolLeads } = await import("./outreach");
      const ready = await db
        .select({ id: schema.leads.id })
        .from(schema.leads)
        .where(and(eq(schema.leads.campaignId, campaign.id), eq(schema.leads.stage, "qualified"), sql`${schema.leads.enrolledAt} is null`));
      const n = await enrolLeads(ready.map((r) => r.id));
      if (n) await log(`Autopilot: outreach started for ${n} leads.`);
    }
  } catch (e) {
    await patchJob(jobId, { status: "failed", phase: "Failed", error: (e as Error).message }, { level: "error", text: (e as Error).message });
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, jobId));
    if (job?.campaignId) await db.update(schema.campaigns).set({ status: "active" }).where(eq(schema.campaigns.id, job.campaignId));
  } finally {
    running.delete(jobId);
  }
}

export type { Contact };
