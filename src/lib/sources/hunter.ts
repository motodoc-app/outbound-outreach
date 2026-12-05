import "server-only";

export type HunterPerson = {
  email: string;
  name: string | null;
  title: string | null;
  seniority: string | null;
  linkedin: string | null;
  phone: string | null;
  confidence: number;
  type: "personal" | "generic";
  verified: string | null;
};

export function hunterEnabled() {
  return !!process.env.HUNTER_API_KEY;
}

/** Finds people + emails at a company domain. Costs one Hunter search credit. */
export async function hunterDomainSearch(domain: string): Promise<{ people: HunterPerson[]; linkedin: string | null }> {
  const key = process.env.HUNTER_API_KEY;
  if (!key) return { people: [], linkedin: null };
  const res = await fetch(`https://api.hunter.io/v2/domain-search?${new URLSearchParams({ domain, api_key: key, limit: "10" })}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return { people: [], linkedin: null };
  const { data } = (await res.json()) as {
    data: {
      linkedin?: string | null;
      emails: {
        value: string; type: "personal" | "generic"; confidence: number; first_name: string | null; last_name: string | null;
        position: string | null; seniority: string | null; linkedin: string | null; phone_number: string | null;
        verification?: { status: string | null };
      }[];
    };
  };
  return {
    linkedin: data.linkedin ?? null,
    people: data.emails.map((e) => ({
      email: e.value,
      name: [e.first_name, e.last_name].filter(Boolean).join(" ") || null,
      title: e.position,
      seniority: e.seniority,
      linkedin: e.linkedin,
      phone: e.phone_number,
      confidence: e.confidence,
      type: e.type,
      verified: e.verification?.status ?? null,
    })),
  };
}

/** Guess + verify a specific person's email (one Hunter finder credit). */
export async function hunterFindEmail(domain: string, fullName: string): Promise<{ email: string; score: number } | null> {
  const key = process.env.HUNTER_API_KEY;
  if (!key) return null;
  const res = await fetch(`https://api.hunter.io/v2/email-finder?${new URLSearchParams({ domain, full_name: fullName, api_key: key })}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return null;
  const { data } = (await res.json()) as { data: { email: string | null; score: number } };
  return data.email ? { email: data.email, score: data.score } : null;
}
