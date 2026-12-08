import { pgTable, text, integer, boolean, timestamp, jsonb, real, index, uniqueIndex } from "drizzle-orm/pg-core";

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** A business you run outreach for (your agency, your SaaS, a client). Everything is scoped to one. */
export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text("name").notNull(),
  website: text("website"),
  offer: text("offer").notNull().default(""), // what you sell
  valueProp: text("value_prop").notNull().default(""), // why it matters / proof
  idealCustomer: text("ideal_customer").notNull().default(""),
  senderName: text("sender_name").notNull().default(""),
  senderTitle: text("sender_title").notNull().default(""),
  senderEmail: text("sender_email").notNull().default(""),
  signature: text("signature").notNull().default(""),
  calendarLink: text("calendar_link").notNull().default(""),
  tone: text("tone").notNull().default("friendly, concise, no fluff"),
  dailySendLimit: integer("daily_send_limit").notNull().default(40),
  createdAt: createdAt(),
});

export type SequenceStep = {
  day: number; // days after enrolment
  channel: Channel;
  goal: string; // what this touch should achieve
};

export const CHANNELS = ["email", "linkedin_connect", "linkedin_dm", "call", "sms", "whatsapp"] as const;
export type Channel = (typeof CHANNELS)[number];

/** A niche + location you target, e.g. "Law firms in Helsinki". */
export const campaigns = pgTable("campaigns", {
  id: id(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  niche: text("niche").notNull(),
  location: text("location").notNull(),
  country: text("country"), // ISO-2, inferred
  language: text("language").notNull().default("auto"), // auto = local language of the country
  targetCount: integer("target_count").notNull().default(25),
  criteria: text("criteria").notNull().default(""), // extra ICP filters, e.g. "independent, 5-50 staff"
  decisionMakers: text("decision_makers").notNull().default("Owner, Founder, Managing Director, CEO"),
  minScore: integer("min_score").notNull().default(60),
  sequence: jsonb("sequence").$type<SequenceStep[]>().notNull(),
  autoSend: boolean("auto_send").notNull().default(false),
  autoEnrol: boolean("auto_enrol").notNull().default(false), // autopilot: start outreach as soon as a lead qualifies
  status: text("status").notNull().default("draft"), // draft | running | active | paused | done
  createdAt: createdAt(),
});

export const STAGES = ["new", "qualified", "contacted", "replied", "meeting", "won", "lost", "disqualified"] as const;
export type Stage = (typeof STAGES)[number];

export type Research = {
  summary: string;
  services: string[];
  signals: string[]; // observations that make them a good/poor fit
  painPoints: string[];
  hooks: string[]; // personalisation openers grounded in real facts
  fitReason: string;
  sizeEstimate: string;
  language: string; // language to write in
};

export type Verification = {
  website?: { ok: boolean; status?: number; checkedAt: string };
  phone?: { valid: boolean; type?: string; e164?: string };
  email?: { status: EmailStatus; reason: string; provider?: string };
  checkedAt?: string;
};

export type EmailStatus = "valid" | "risky" | "invalid" | "unknown";

/** A business you might sell to. */
export const leads = pgTable(
  "leads",
  {
    id: id(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    companyName: text("company_name").notNull(),
    website: text("website"),
    domain: text("domain"),
    phone: text("phone"),
    address: text("address"),
    city: text("city"),
    country: text("country"),
    category: text("category"),
    rating: real("rating"),
    reviewCount: integer("review_count"),
    mapsUrl: text("maps_url"),
    linkedinUrl: text("linkedin_url"),
    instagramUrl: text("instagram_url"),
    facebookUrl: text("facebook_url"),
    foundEmails: jsonb("found_emails").$type<string[]>().notNull().default([]),
    source: text("source").notNull(), // google_places | osm | manual | import
    sourceId: text("source_id"),
    stage: text("stage").$type<Stage>().notNull().default("new"),
    score: integer("score"), // 0-100 overall lead quality
    research: jsonb("research").$type<Research>(),
    verification: jsonb("verification").$type<Verification>().notNull().default({}),
    enrichStatus: text("enrich_status").notNull().default("pending"), // pending | done | failed
    dealValue: integer("deal_value"),
    closeReason: text("close_reason"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("leads_ws_stage").on(t.workspaceId, t.stage),
    index("leads_campaign").on(t.campaignId),
    uniqueIndex("leads_ws_source").on(t.workspaceId, t.source, t.sourceId),
  ],
);

/** People at a lead. One is primary: who the sequence is written to. */
export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    name: text("name"),
    title: text("title"),
    email: text("email"),
    emailStatus: text("email_status").$type<EmailStatus>().notNull().default("unknown"),
    emailNote: text("email_note"),
    phone: text("phone"),
    linkedinUrl: text("linkedin_url"),
    isPrimary: boolean("is_primary").notNull().default(false),
    source: text("source").notNull().default("website"),
    createdAt: createdAt(),
  },
  (t) => [index("contacts_lead").on(t.leadId)],
);

/** Every outreach touch: drafted, due, sent or skipped. The "Today" queue is built from these. */
export const messages = pgTable(
  "messages",
  {
    id: id(),
    leadId: text("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    contactId: text("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    step: integer("step").notNull().default(0),
    day: integer("day").notNull().default(0),
    channel: text("channel").$type<Channel>().notNull(),
    subject: text("subject"),
    body: text("body").notNull(),
    status: text("status").notNull().default("draft"), // draft | scheduled | sent | done | skipped | failed
    dueAt: timestamp("due_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    outcome: text("outcome"), // for calls: no_answer | voicemail | interested | not_interested | callback
    error: text("error"),
    externalId: text("external_id"), // SMTP message-id
    createdAt: createdAt(),
  },
  (t) => [index("messages_lead").on(t.leadId), index("messages_due").on(t.status, t.dueAt)],
);

export const activities = pgTable(
  "activities",
  {
    id: id(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // note | email_sent | linkedin | call | stage | reply | system | research
    summary: text("summary").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("activities_ws").on(t.workspaceId, t.createdAt), index("activities_lead").on(t.leadId)],
);

export type JobLog = { at: string; level: "info" | "warn" | "error"; text: string };

export const jobs = pgTable("jobs", {
  id: id(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  campaignId: text("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // prospect
  status: text("status").notNull().default("queued"), // queued | running | done | failed
  phase: text("phase").notNull().default("queued"),
  progress: integer("progress").notNull().default(0),
  total: integer("total").notNull().default(0),
  log: jsonb("log").$type<JobLog[]>().notNull().default([]),
  error: text("error"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Never contact these again (unsubscribes, bounces, manual). */
export const suppressions = pgTable("suppressions", {
  id: id(),
  value: text("value").notNull().unique(), // email or @domain
  reason: text("reason").notNull(),
  createdAt: createdAt(),
});

export const chatMessages = pgTable("chat_messages", {
  id: id(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // user | assistant
  content: text("content").notNull(),
  actions: jsonb("actions").$type<{ tool: string; summary: string }[]>(),
  createdAt: createdAt(),
});

export type Workspace = typeof workspaces.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type Lead = typeof leads.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type Job = typeof jobs.$inferSelect;
