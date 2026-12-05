import "server-only";
import { aiModel, aiProvider } from "./ai";
import { placesEnabled } from "./sources/places";
import { hunterEnabled } from "./sources/hunter";
import { imapEnabled, smtpEnabled } from "./outreach";

export type Integration = {
  key: string;
  name: string;
  connected: boolean;
  required: boolean;
  what: string;
  how: string;
  detail?: string;
};

export function integrations(): Integration[] {
  const ai = aiProvider();
  return [
    {
      key: "ai",
      name: "AI model",
      connected: !!ai,
      required: true,
      detail: ai ? `${ai === "anthropic" ? "Claude" : "OpenAI"} · ${aiModel()}` : undefined,
      what: "Researches every lead, scores fit, writes personalised emails, LinkedIn notes and call scripts, and powers the assistant.",
      how: "Set ANTHROPIC_API_KEY (console.anthropic.com) — or OPENAI_API_KEY.",
    },
    {
      key: "places",
      name: "Google Maps (Places API)",
      connected: placesEnabled(),
      required: false,
      what: "The best source of local businesses worldwide: name, phone, website, rating and reviews. Without it, OpenStreetMap is used (free, thinner coverage).",
      how: "Google Cloud Console → enable “Places API (New)” → create an API key → GOOGLE_PLACES_API_KEY.",
    },
    {
      key: "hunter",
      name: "Hunter.io",
      connected: hunterEnabled(),
      required: false,
      what: "Finds named decision makers and their work emails at each company, and verifies mailboxes (catches bounces before you send).",
      how: "hunter.io → API → HUNTER_API_KEY. Free plan: 25 searches + 50 verifications a month.",
    },
    {
      key: "smtp",
      name: "Email sending (SMTP)",
      connected: smtpEnabled(),
      required: false,
      what: "Sends emails from your own mailbox, threads follow-ups, respects your daily limit. Without it you copy emails into your mail app and tick them off.",
      how: "Google Workspace / Gmail: smtp.gmail.com, port 465, an App Password. Outlook: smtp.office365.com, 587. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.",
    },
    {
      key: "imap",
      name: "Reply detection (IMAP)",
      connected: imapEnabled(),
      required: false,
      what: "Checks your inbox every few minutes. A reply stops the sequence, moves the lead to Replied and is classified (interested, not now, unsubscribe…).",
      how: "Uses the SMTP login. Set IMAP_HOST if it isn't the SMTP host with smtp→imap (Gmail: imap.gmail.com).",
    },
    {
      key: "db",
      name: "Database",
      connected: true,
      required: true,
      detail: process.env.DATABASE_URL ? "Postgres (DATABASE_URL)" : "Built-in, stored in .data/ on this machine",
      what: "Where leads, messages and history live.",
      how: "Works out of the box. To host it, create a Supabase project and set DATABASE_URL to its connection string.",
    },
  ];
}
