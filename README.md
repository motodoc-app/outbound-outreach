# Outbound — lead generation, research and outreach CRM

Pick a niche and a place ("garages in Tampere", "law firms in Helsinki", "salons in Lisbon").
Outbound finds the businesses, checks their contact details, researches each one, finds a
decision maker, writes a personal email / LinkedIn / call / SMS sequence, and lines the
follow-ups up for you day by day. You open, move and close leads in a pipeline, and you can ask
the built-in assistant to do any of it ("which leads replied this week?", "mark Plus Katsastus
as won, €2,400", "find 30 dentists in Espoo").

## Workspaces and autopilot

Each **workspace** is one outreach line: one offer to one kind of customer, such as
"Content · Law firms · Germany", "Booking app · Garages · Finland" or "Salons · Portugal". Each
has its own settings, leads, campaigns, pipeline and assistant chat. Switch between them in the
sidebar.

The quickest way to start is to describe what you want to the assistant (the Assistant page, the
box on Home, or ⌘K):

> New workspace: I sell content writing to law firms. Find 30 in Germany and run outreach on autopilot.

The assistant then works through these steps:

1. It creates the workspace and fills in the offer from what you wrote. Sender details are copied from your current workspace.
2. It creates the campaign: it finds the companies, verifies their contacts, researches each one, finds the decision maker and writes the sequence.
3. With **Autopilot** on, every lead that qualifies goes straight into its follow-up sequence. If **Send emails automatically** is also on and a mailbox is connected, emails go out on schedule; otherwise they wait on the Today page.
4. When a lead replies (detected through IMAP, or pasted in), their sequence stops, the reply is sorted, and an **answer is drafted** onto the Today page. Answers are never sent without you.

Calls and LinkedIn sends stay with you on the Today page, already written.

## Run it

```bash
npm install
cp .env.example .env    # add at least ANTHROPIC_API_KEY
npm run dev             # http://localhost:3000
```

The database is built in (stored in `./.data`) and needs no setup. Open **Settings**, describe
what you sell, then create a campaign.

## What to connect

| Priority | Service | What it unlocks | Env var |
|---|---|---|---|
| Required | **Anthropic API** (console.anthropic.com) | Lead research (with web search), scoring, decision-maker search, personalised drafts, reply classification, the assistant. OpenAI also works (`OPENAI_API_KEY`). | `ANTHROPIC_API_KEY` |
| Recommended | **Google Places API (New)** (Google Cloud Console) | Many more businesses per search, with phone numbers, ratings and reviews. Without it, OpenStreetMap is used (free, thinner coverage). | `GOOGLE_PLACES_API_KEY` |
| Recommended | **Hunter.io** | Named decision makers with emails, plus mailbox verification before you send. | `HUNTER_API_KEY` |
| Optional | **Your mailbox (SMTP + IMAP)** | Sends emails from your own address on schedule and detects replies automatically. Gmail needs an App Password. Without it you send with one click from your mail app. | `SMTP_*`, `IMAP_HOST` |
| For hosting | **Supabase Postgres** | A hosted database instead of the local one. | `DATABASE_URL` |

Without an AI key the app still finds, verifies and scores leads, and it fills sequences from
templates.

## How it works

1. **Find.** Searches Google Places (several AI-generated query variants) and OpenStreetMap for the niche and location. If those don't return enough, it tops up with an AI web search of directories and lists. That covers online and B2B businesses that maps don't list, such as agencies, SaaS companies and creators.
2. **Verify.** Crawls each website (contact, about and team pages, in many languages). Checks emails for syntax, disposable domains, MX records and Hunter. Validates and types phone numbers (mobile, landline and so on) and checks that the website is up.
3. **Research.** AI web research per lead covers what they do, signals, likely pains, people and a fit score. Leads below the campaign's minimum score are filtered out and keep a reason.
4. **Find the decision maker.** Uses web research and Hunter to find the owner, CEO or manager, their LinkedIn profile and their email.
5. **Draft.** Writes a full sequence in the lead's language. The default is email on day 0, a LinkedIn invite on day 1, a call on day 3, an email on day 4, a LinkedIn message on day 7 and a break-up email on day 11. Sequences are editable per campaign. Call steps come with a call script.
6. **Work the queue.** The **Today** page lists every touch due, by channel. Emails send automatically if the campaign has auto-send on and SMTP is connected; otherwise you open them in Mail. You log call outcomes, and no-answers retry automatically.
7. **Replies.** Replies are read from IMAP, or pasted in, and classified (interested, not now, not interested, out of office, unsubscribe). Follow-ups stop, the stage moves, and unsubscribes go on the suppression list.
8. **Close.** Drag leads across the pipeline (Qualified, Contacted, Replied, Meeting, Won or Lost). Deal values roll up on the dashboard.

Other features: CSV export, a ⌘K command bar that runs the assistant from anywhere, and light/dark mode.

## LinkedIn, SMS and WhatsApp

LinkedIn has no outreach API, and automating a personal account breaks its terms. LinkedIn steps
are therefore **assisted**: the app finds the profile, writes the note or message, copies it, and
opens the profile so you can send it. SMS and WhatsApp work the same way through `sms:` and
`wa.me` links. If you later want hands-off LinkedIn or SMS, tools such as HeyReach or Unipile
(LinkedIn) and Twilio (SMS and a click-to-call dialer) can be added as integrations.

## Compliance

- Every automatic email carries an opt-out line and a `List-Unsubscribe` header.
- The suppression list (Settings) blocks addresses and domains for good.
- A daily send limit applies per business, and automatic sends only go out during sending hours.
- B2B cold email to company addresses is generally allowed in the EU under legitimate interest
  when it is relevant, identifies you and offers an easy opt-out. Rules for personal addresses and
  for some countries are stricter (Germany, for example). Check what applies to you.

## Deploying

Set `APP_PASSWORD` (and optionally `APP_USER`) before putting it online: anyone with the link could otherwise read your leads and spend your AI credit. Outbound runs on any Node host that stays up, such as Railway, Render, Fly.io or a VPS. Use
`npm run build && npm start` with `DATABASE_URL` pointing at Supabase. The background scheduler
(sending and reply checks) starts with the server.

On serverless hosting (for example Vercel), set `CRON_SECRET` and call `GET /api/cron` every
5–10 minutes with `Authorization: Bearer <CRON_SECRET>`. Long lead searches work best on a
long-running host.

## Stack

Next.js (App Router, server actions), React, Tailwind, and Drizzle ORM on PGlite or Postgres.
AI calls use the Anthropic SDK, with OpenAI as a fallback. Email uses nodemailer and imapflow,
pages are parsed with cheerio, and phone numbers with libphonenumber-js.
