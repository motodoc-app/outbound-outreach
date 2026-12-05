import "server-only";
import * as cheerio from "cheerio";
import { UA } from "../sources/types";

export type CrawlResult = {
  ok: boolean;
  status?: number;
  finalUrl?: string;
  title?: string;
  description?: string;
  emails: string[];
  phones: string[];
  linkedin: string[]; // company + people URLs
  instagram?: string;
  facebook?: string;
  text: string; // cleaned text from the pages, for research
  pages: string[];
};

// Contact / about / team pages in English, Finnish, Swedish, German, Spanish, French, Dutch, etc.
const INTERESTING =
  /contact|kontakt|yhteys|yhteystied|ota-yhteytt|about|meist|yritys|team|tiimi|henkil|people|staff|impressum|quienes|nosotros|equipe|contacto|over-ons|om-oss|medarbet/i;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/gi;
const BAD_EMAIL = /\.(png|jpe?g|gif|webp|svg|css|js)$|@(sentry|wixpress|example|domain|email|yourdomain|sentry-next)\.|^(u00|x22)/i;

function decodeCf(hex: string): string {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

async function get(url: string): Promise<{ status: number; html: string; url: string } | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": `Mozilla/5.0 (compatible; ${UA})`, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    });
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("html")) return { status: res.status, html: "", url: res.url };
    const html = (await res.text()).slice(0, 800_000);
    return { status: res.status, html, url: res.url };
  } catch {
    return null;
  }
}

export async function crawlSite(website: string, maxPages = 4): Promise<CrawlResult> {
  const start = /^https?:\/\//i.test(website) ? website : `https://${website}`;
  const result: CrawlResult = { ok: false, emails: [], phones: [], linkedin: [], text: "", pages: [] };
  const emails = new Set<string>();
  const phones = new Set<string>();
  const linkedin = new Set<string>();
  const texts: string[] = [];

  const home = await get(start);
  if (!home) return result;
  result.status = home.status;
  result.finalUrl = home.url;
  result.ok = home.status < 400;
  if (!result.ok || !home.html) return result;

  const queue: string[] = [];
  const seen = new Set<string>([home.url]);
  const origin = new URL(home.url).origin;

  const absorb = (html: string, url: string, isHome: boolean) => {
    const $ = cheerio.load(html);
    result.pages.push(url);
    if (isHome) {
      result.title = $("title").first().text().trim().slice(0, 200);
      result.description = ($('meta[name="description"]').attr("content") || $('meta[property="og:description"]').attr("content") || "").trim().slice(0, 500);
    }
    $("[data-cfemail]").each((_, el) => {
      const v = $(el).attr("data-cfemail");
      if (v) emails.add(decodeCf(v));
    });
    $("a[href]").each((_, el) => {
      const href = ($(el).attr("href") || "").trim();
      if (href.startsWith("mailto:")) emails.add(decodeURIComponent(href.slice(7).split("?")[0]));
      else if (href.startsWith("tel:")) phones.add(decodeURIComponent(href.slice(4)).replace(/[^\d+]/g, ""));
      else if (/linkedin\.com\/(company|in|school)\//i.test(href)) linkedin.add(href.split("?")[0].replace(/\/$/, ""));
      else if (/instagram\.com\/[^/]+/i.test(href) && !result.instagram) result.instagram = href.split("?")[0];
      else if (/facebook\.com\/[^/]+/i.test(href) && !/sharer|share\.php/.test(href) && !result.facebook) result.facebook = href.split("?")[0];
      else if (isHome) {
        try {
          const abs = new URL(href, url);
          if (abs.origin === origin && INTERESTING.test(abs.pathname) && !seen.has(abs.href.split("#")[0])) {
            seen.add(abs.href.split("#")[0]);
            queue.push(abs.href.split("#")[0]);
          }
        } catch {
          /* ignore bad href */
        }
      }
    });
    $("script, style, noscript, svg, iframe, nav, footer form").remove();
    const text = $("body").text().replace(/\s+/g, " ").trim();
    for (const m of text.match(EMAIL_RE) ?? []) emails.add(m);
    texts.push(`--- ${new URL(url).pathname} ---\n${text.slice(0, isHome ? 5000 : 3500)}`);
  };

  absorb(home.html, home.url, true);
  for (const url of queue.slice(0, maxPages - 1)) {
    const page = await get(url);
    if (page?.html && page.status < 400) absorb(page.html, page.url, false);
  }

  result.emails = [...emails].map((e) => e.trim().toLowerCase().replace(/^\.+|\.+$/g, "")).filter((e) => !BAD_EMAIL.test(e)).slice(0, 20);
  result.phones = [...phones].filter((p) => p.replace(/\D/g, "").length >= 6).slice(0, 10);
  result.linkedin = [...linkedin].slice(0, 10);
  result.text = texts.join("\n\n").slice(0, 14000);
  return result;
}
