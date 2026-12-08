import "server-only";
import { z } from "zod";
import { aiProvider, generateObject, webResearch } from "./ai";
import type { Campaign, Channel, Contact, Lead, Research, SequenceStep, Workspace } from "@/db/schema";

const LANG_BY_COUNTRY: Record<string, string> = {
  FI: "Finnish", SE: "Swedish", NO: "Norwegian", DK: "Danish", DE: "German", AT: "German", CH: "German", FR: "French",
  ES: "Spanish", MX: "Spanish", IT: "Italian", NL: "Dutch", BE: "Dutch", PT: "Portuguese", BR: "Portuguese", PL: "Polish",
  EE: "Estonian", EG: "Arabic", AE: "English", NG: "English", GB: "English", US: "English", IE: "English", CA: "English", AU: "English",
};

export function writingLanguage(campaign: Campaign, lead?: Pick<Lead, "country">): string {
  if (campaign.language && campaign.language !== "auto") return campaign.language;
  const c = (lead?.country || campaign.country || "").toUpperCase();
  return LANG_BY_COUNTRY[c] ?? "English";
}

const ResearchSchema = z.object({
  isRelevant: z.boolean().describe("true if this really is a business in the target niche (not a chain HQ, directory, government body or unrelated)"),
  summary: z.string().describe("Two sentences: what they do, for whom, where."),
  services: z.array(z.string()).describe("Up to 6 main services/products"),
  signals: z.array(z.string()).describe("Up to 5 concrete observations relevant to the offer (good or bad fit)"),
  painPoints: z.array(z.string()).describe("Up to 4 likely problems the offer solves for them, grounded in what you saw"),
  hooks: z.array(z.string()).describe("2-4 specific, factual personalisation openers. No flattery, no guesses stated as facts."),
  fitScore: z.number().int().describe("0-100 fit with the ideal customer and criteria"),
  fitReason: z.string().describe("One sentence explaining the score"),
  sizeEstimate: z.string().describe('e.g. "solo", "2-10 staff", "10-50 staff", "unknown"'),
  people: z
    .array(
      z.object({
        name: z.string(),
        title: z.string().describe('"" if unknown'),
        email: z.string().describe('"" if not shown'),
        phone: z.string().describe('"" if not shown'),
      }),
    )
    .describe("People named on the website with their role. Only people actually shown; never invent."),
});

export type ResearchOutput = z.infer<typeof ResearchSchema>;

export async function researchLead(opts: {
  workspace: Workspace;
  campaign: Campaign;
  lead: Lead;
  siteText: string;
  extra: string;
}): Promise<ResearchOutput | null> {
  if (!aiProvider()) return null;
  const { workspace: w, campaign: c, lead: l } = opts;
  return generateObject({
    schema: ResearchSchema,
    effort: "low",
    system:
      "You are a meticulous B2B sales researcher. You only state facts present in the provided data. " +
      "When the data is thin, say so and lower the score rather than guessing.",
    prompt: `SELLER
Business: ${w.name}${w.website ? ` (${w.website})` : ""}
Offer: ${w.offer || "(not described)"}
Value: ${w.valueProp || "(not described)"}
Ideal customer: ${w.idealCustomer || "(not described)"}

CAMPAIGN
Target niche: ${c.niche} in ${c.location}
Extra criteria: ${c.criteria || "none"}
Decision makers we want: ${c.decisionMakers}

PROSPECT
Name: ${l.companyName}
Category: ${l.category ?? "?"}
Address: ${l.address ?? "?"}
Website: ${l.website ?? "none"}
Google rating: ${l.rating ?? "?"} (${l.reviewCount ?? 0} reviews)
${opts.extra}

WEBSITE CONTENT
${opts.siteText || "(no website content available)"}`,
  });
}

const PersonSchema = z.object({
  found: z.boolean(),
  name: z.string(),
  title: z.string(),
  linkedinUrl: z.string().describe('Full linkedin.com/in/... URL, or ""'),
  companyLinkedinUrl: z.string().describe('linkedin.com/company/... URL, or ""'),
  evidence: z.string().describe("Where this was found"),
});

/** Uses the model's web search to find the owner / decision maker and their LinkedIn profile. */
export async function findDecisionMaker(lead: Lead, campaign: Campaign | null) {
  const titles = campaign?.decisionMakers || "Owner, Founder, Managing Director, CEO";
  const notes = await webResearch({
    system: "You research small and mid-sized businesses to find the right person to contact. Report only what sources show.",
    prompt: `Find the decision maker (${titles}) at "${lead.companyName}"${lead.city ? ` in ${lead.city}` : ""}${lead.country ? `, ${lead.country}` : ""}${lead.website ? `, website ${lead.website}` : ""}.
Look at the company website, business registries (e.g. the Finnish YTJ/Asiakastieto/Finder for Finnish companies, Companies House for the UK) and LinkedIn.
Report: full name, title, their LinkedIn profile URL, the company LinkedIn page URL, and the source for each. If you cannot verify a person, say so.`,
  });
  return generateObject({
    schema: PersonSchema,
    effort: "low",
    system: "Extract the decision maker found in these research notes. If no person was verified, set found=false.",
    prompt: notes,
  });
}

/* ---------------- Drafting ---------------- */

const CHANNEL_RULES: Record<Channel, string> = {
  email:
    "Cold email. Subject: 2-6 words, lowercase, no clickbait. Body: under 110 words, short paragraphs, first line is about THEM (use a hook), one clear low-friction ask (a question or a 15-min call). No signature (added automatically). Follow-ups must be shorter than the first email and add a new angle, never 'just bumping'.",
  linkedin_connect: "LinkedIn connection request note. Max 280 characters. No pitch, no links. Mention something specific about them.",
  linkedin_dm: "LinkedIn message after connecting. Under 70 words. Conversational, one question.",
  call:
    "Phone call script. Sections: Opener (permission-based, 1-2 lines) · Reason for calling (1 line, tied to a hook) · 2 discovery questions · Likely objection + response · Close (book a meeting). Use short lines, written to be spoken.",
  sms: "SMS. Under 300 characters, identify who you are, one question.",
  whatsapp: "WhatsApp message. Under 60 words, friendly, identify who you are, one question.",
};

const DraftSchema = z.object({
  messages: z.array(z.object({ step: z.number().int(), subject: z.string().describe('Email subject or ""'), body: z.string() })),
});

export async function draftSequence(opts: {
  workspace: Workspace;
  campaign: Campaign;
  lead: Lead;
  contact: Contact | null;
  steps: (SequenceStep & { index: number })[];
}): Promise<{ step: number; subject: string; body: string }[]> {
  const { workspace: w, campaign: c, lead: l, contact } = opts;
  const lang = writingLanguage(c, l);
  const r = l.research as Research | null;
  if (!aiProvider()) return templateDrafts(opts);
  const out = await generateObject({
    schema: DraftSchema,
    effort: "medium",
    system: `You write outbound sales messages that get replies because they are specific, human and short.
Rules: write in ${lang}. Tone: ${w.tone}. Never use placeholders like [Name] or {company}. If you don't know the person's name, use a natural greeting for the language.
Never claim things you can't know. No buzzwords ("synergy", "leverage", "game-changer"), no fake familiarity. Sound like one person writing to another.`,
    prompt: `SENDER: ${w.senderName || "(name)"}${w.senderTitle ? `, ${w.senderTitle}` : ""} at ${w.name}
OFFER: ${w.offer}
VALUE / PROOF: ${w.valueProp}
CALENDAR LINK (use only if the step asks for a meeting): ${w.calendarLink || "none"}

PROSPECT: ${l.companyName} — ${l.category ?? c.niche}, ${l.city ?? c.location}
CONTACT: ${contact?.name ? `${contact.name}${contact.title ? ` (${contact.title})` : ""}` : "unknown name"}
RESEARCH SUMMARY: ${r?.summary ?? "n/a"}
HOOKS: ${(r?.hooks ?? []).join(" | ") || "n/a"}
PAIN POINTS: ${(r?.painPoints ?? []).join(" | ") || "n/a"}
GOOGLE RATING: ${l.rating ?? "?"} from ${l.reviewCount ?? 0} reviews

Write one message for each step below. Return them with the same step numbers.
${opts.steps.map((s) => `Step ${s.index} — day ${s.day} — ${s.channel}: goal "${s.goal}". Format: ${CHANNEL_RULES[s.channel]}`).join("\n")}`,
  });
  return out.messages;
}

/** Plain templates so the app still works before an AI key is added. AI drafts replace these. */
function templateDrafts(opts: { workspace: Workspace; campaign: Campaign; lead: Lead; contact: Contact | null; steps: (SequenceStep & { index: number })[] }) {
  const { workspace: w, campaign: c, lead: l, contact } = opts;
  const first = contact?.name?.split(" ")[0];
  const hi = first ? `Hi ${first},` : "Hi,";
  const offer = (w.offer || "what we do").replace(/[.\s]+$/, "");
  const lower = offer[0].toLowerCase() + offer.slice(1);
  const proof = (w.valueProp || "").replace(/[.\s]+$/, "");
  const who = `${w.senderName || "I"}${w.senderName ? ` from ${w.name}` : ""}`;
  const emails = opts.steps.filter((s) => s.channel === "email").map((s) => s.index);
  return opts.steps.map((s) => {
    const nth = emails.indexOf(s.index);
    switch (s.channel) {
      case "email":
        if (nth === 0)
          return {
            step: s.index,
            subject: `question about ${l.companyName}`.toLowerCase(),
            body: `${hi}\n\nI came across ${l.companyName} while looking at ${c.niche} in ${l.city ?? c.location}. We offer ${lower}.${proof ? `\n\n${proof}.` : ""}\n\nWould a quick 15-minute call be worth it to see if it fits?`,
          };
        if (nth === emails.length - 1 && emails.length > 2)
          return {
            step: s.index,
            subject: "",
            body: `${hi}\n\nI haven't heard back, so I'll assume the timing isn't right and won't keep emailing.\n\nIf it becomes relevant later, just reply to this email.`,
          };
        return {
          step: s.index,
          subject: "",
          body: `${hi}\n\nFollowing up on my note about ${lower}.${proof ? ` ${proof}.` : ""}\n\nIs this something you're looking at, or should I reach out another time?`,
        };
      case "linkedin_connect":
        return { step: s.index, subject: "", body: `${hi} I work with ${c.niche} around ${l.city ?? c.location} and came across ${l.companyName}. Would be good to connect.` };
      case "linkedin_dm":
        return { step: s.index, subject: "", body: `Thanks for connecting${first ? `, ${first}` : ""}! We help ${c.niche} with ${lower}. Is that on your radar at ${l.companyName}?` };
      case "call":
        return {
          step: s.index,
          subject: "",
          body: `Opener: Hi, this is ${w.senderName || "[your name]"} from ${w.name}. I'll be quick — is now a bad time?\nReason: I'm calling ${c.niche} in ${l.city ?? c.location} about ${lower}.\nQuestion 1: How do you handle this today?\nQuestion 2: What's the most annoying part of it?\nIf "we're fine": Totally fair — most people we work with said that too, until they saw ${proof || "the time it saves"}.\nClose: Would a 15-minute call this week make sense?`,
        };
      default:
        return { step: s.index, subject: "", body: `${hi} it's ${who}. We help ${c.niche} with ${lower}. Open to a quick chat?` };
    }
  });
}

const ReplySchema = z.object({
  intent: z.enum(["interested", "not_interested", "unsubscribe", "out_of_office", "question", "referral", "other"]),
  summary: z.string(),
  suggestedReply: z.string().describe('A short reply to send back, or "" if none needed'),
});

export async function classifyReply(text: string, workspace: Workspace) {
  if (!aiProvider()) return null;
  return generateObject({
    schema: ReplySchema,
    effort: "low",
    system: `You triage replies to cold outreach sent by ${workspace.name}. Offer: ${workspace.offer}.`,
    prompt: text.slice(0, 6000),
  });
}

export async function rewriteMessage(opts: {
  workspace: Workspace;
  lead: Lead;
  channel: Channel;
  current: { subject: string | null; body: string };
  instructions: string;
  language: string;
}) {
  return generateObject({
    schema: z.object({ subject: z.string(), body: z.string() }),
    effort: "low",
    system: `You edit outbound sales messages. Write in ${opts.language}. Tone: ${opts.workspace.tone}. Format rules: ${CHANNEL_RULES[opts.channel]}`,
    prompt: `Prospect: ${opts.lead.companyName}. Research: ${(opts.lead.research as Research | null)?.summary ?? "n/a"}
Current subject: ${opts.current.subject ?? ""}
Current message:
${opts.current.body}

Change request: ${opts.instructions}`,
  });
}

/** Writes the answer to a prospect's reply, using the thread so far and what we know about them. */
export async function draftReply(opts: {
  workspace: Workspace;
  lead: Lead;
  contactName?: string | null;
  theirReply: string;
  thread: { channel: Channel; subject: string | null; body: string }[];
  language: string;
  instructions?: string;
}) {
  const w = opts.workspace;
  const r = opts.lead.research as Research | null;
  return generateObject({
    schema: z.object({ subject: z.string(), body: z.string() }),
    effort: "medium",
    system: `You answer replies to outbound sales emails for ${w.name}. Write in ${opts.language}. Tone: ${w.tone}.
What we sell: ${w.offer}. Why it matters: ${w.valueProp || "n/a"}.
Answer what they actually said: their question first, plainly and honestly. Never promise prices, features or results not stated above; if unsure, offer a short call.
Move to one clear next step${w.calendarLink ? ` (booking link: ${w.calendarLink})` : " (suggest two times for a 15-minute call)"}.
Plain text, under 120 words, no sign-off block (the signature is added). Subject: "Re: " + the original subject.`,
    prompt: `Prospect: ${opts.lead.companyName}${opts.contactName ? `, contact ${opts.contactName}` : ""}. What we know: ${r?.summary ?? "n/a"}
What we sent them:
${opts.thread.map((m) => `[${m.channel}] ${m.subject ? `Subject: ${m.subject}\n` : ""}${m.body}`).join("\n---\n").slice(0, 6000)}

Their reply:
${opts.theirReply.slice(0, 4000)}
${opts.instructions ? `\nExtra instructions: ${opts.instructions}` : ""}`,
  });
}
