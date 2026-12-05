import "server-only";
import { promises as dns } from "node:dns";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import type { EmailStatus } from "@/db/schema";

const ROLE = /^(info|contact|hello|hei|moi|office|toimisto|admin|sales|myynti|asiakaspalvelu|support|service|mail|post|posti|kontakt|reception|booking|ajanvaraus|enquiries|team|billing|laskutus|jobs|rekry|careers|webmaster|noreply|no-reply)@/i;
const DISPOSABLE = /@(mailinator|guerrillamail|10minutemail|tempmail|yopmail|trashmail|getnada|sharklasers|dispostable|maildrop)\./i;
const FREE = /@(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|aol|proton|protonmail|gmx|luukku|suomi24|kolumbus|elisanet|saunalahti)\./i;
const SYNTAX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export const isRoleEmail = (e: string) => ROLE.test(e);
export const isFreeEmail = (e: string) => FREE.test(e);

const mxCache = new Map<string, Promise<"mx" | "a" | "none" | "error">>();

type DohAnswer = { Status: number; Answer?: { type: number; data: string }[] };
async function doh(name: string, type: "MX" | "A"): Promise<DohAnswer | null> {
  for (const base of ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"]) {
    try {
      const res = await fetch(`${base}?name=${encodeURIComponent(name)}&type=${type}`, {
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return (await res.json()) as DohAnswer;
    } catch {
      /* try next resolver */
    }
  }
  return null;
}

/** DNS-over-HTTPS first (works on serverless and behind proxies), the system resolver as fallback. */
function mxFor(domain: string) {
  if (!mxCache.has(domain)) {
    mxCache.set(
      domain,
      (async () => {
        const mx = await doh(domain, "MX");
        if (mx) {
          if (mx.Status === 3) return "none" as const; // NXDOMAIN
          if (mx.Answer?.some((a) => a.type === 15 && !/^0 \.$/.test(a.data))) return "mx" as const;
          const a = await doh(domain, "A");
          return a?.Answer?.some((x) => x.type === 1) ? ("a" as const) : ("none" as const);
        }
        try {
          const recs = await dns.resolveMx(domain);
          return recs.length ? ("mx" as const) : ("error" as const);
        } catch {
          return "error" as const;
        }
      })(),
    );
  }
  return mxCache.get(domain)!;
}

export type EmailCheck = { status: EmailStatus; reason: string; provider: string };

async function hunterVerify(email: string): Promise<EmailCheck | null> {
  const key = process.env.HUNTER_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`https://api.hunter.io/v2/email-verifier?${new URLSearchParams({ email, api_key: key })}`, {
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return null;
    const { data } = (await res.json()) as { data: { status: string; result: string; score: number } };
    const map: Record<string, EmailStatus> = { valid: "valid", invalid: "invalid", accept_all: "risky", webmail: "valid", disposable: "invalid", unknown: "unknown" };
    return { status: map[data.status] ?? "unknown", reason: `Hunter: ${data.status} (score ${data.score})`, provider: "hunter" };
  } catch {
    return null;
  }
}

/** Layered check: syntax → disposable → DNS/MX → mailbox verification (Hunter, if configured). */
export async function verifyEmail(email: string, opts: { deep?: boolean } = {}): Promise<EmailCheck> {
  const e = email.trim().toLowerCase();
  if (!SYNTAX.test(e)) return { status: "invalid", reason: "Not a valid address", provider: "syntax" };
  if (DISPOSABLE.test(e)) return { status: "invalid", reason: "Disposable address", provider: "syntax" };
  const domain = e.split("@")[1];
  const mx = await mxFor(domain);
  if (mx === "none") return { status: "invalid", reason: "Domain has no mail server", provider: "dns" };
  if (opts.deep !== false) {
    const deep = await hunterVerify(e);
    if (deep) return deep;
  }
  if (mx === "error") return { status: "unknown", reason: "DNS lookup failed", provider: "dns" };
  if (mx === "a") return { status: "risky", reason: "No MX record (A record only)", provider: "dns" };
  return {
    status: "valid",
    reason: ROLE.test(e) ? "Mail server found · shared inbox" : "Mail server found",
    provider: "dns",
  };
}

export type PhoneCheck = { valid: boolean; e164?: string; type?: string; display?: string };

const PHONE_TYPES: Record<string, string> = {
  MOBILE: "Mobile", FIXED_LINE: "Landline", FIXED_LINE_OR_MOBILE: "Phone", UAN: "Business line", VOIP: "VoIP",
  TOLL_FREE: "Toll-free", PREMIUM_RATE: "Premium rate", SHARED_COST: "Shared cost", PERSONAL_NUMBER: "Personal",
};

export function verifyPhone(raw: string, country?: string | null): PhoneCheck {
  const p = parsePhoneNumberFromString(raw, (country?.toUpperCase() as CountryCode) || undefined);
  if (!p) return { valid: false };
  const type = p.getType();
  return {
    valid: p.isValid(),
    e164: p.number,
    type: type ? PHONE_TYPES[type] ?? "Phone" : undefined,
    display: p.formatInternational(),
  };
}

export async function checkWebsite(url: string): Promise<{ ok: boolean; status?: number }> {
  try {
    const res = await fetch(/^https?:/.test(url) ? url : `https://${url}`, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(8000) });
    return { ok: res.status < 400, status: res.status };
  } catch {
    return { ok: false };
  }
}
