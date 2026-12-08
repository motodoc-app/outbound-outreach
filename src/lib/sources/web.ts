import "server-only";
import { z } from "zod";
import { aiProvider, generateObject, webResearch } from "../ai";
import { domainOf, isPlatformDomain, type RawBusiness } from "./types";

/**
 * AI web search as a lead source: finds companies that maps don't list well
 * (agencies, SaaS, online businesses, B2B services, creators) by searching the web
 * and directories, then extracts them into structured rows.
 */

const Extracted = z.object({
  companies: z.array(
    z.object({
      name: z.string(),
      website: z.string().nullable(),
      city: z.string().nullable(),
      country: z.string().nullable().describe("ISO-2 code"),
      phone: z.string().nullable(),
      email: z.string().nullable(),
      category: z.string().nullable(),
    }),
  ),
});

export async function searchWeb(
  opts: { niche: string; location: string; criteria?: string; country?: string | null },
  want: number,
  log: (t: string) => Promise<void>,
): Promise<RawBusiness[]> {
  if (!aiProvider()) return [];
  const out = new Map<string, RawBusiness>();
  const rounds = Math.min(4, Math.max(1, Math.ceil(want / 25)));
  for (let r = 0; r < rounds && out.size < want; r++) {
    const known = [...out.values()].map((b) => b.name).slice(-150);
    let notes: string;
    try {
      notes = await webResearch({
        system:
          "You are a B2B lead researcher. You search the web, directories, associations, review sites, marketplaces and lists to find real, currently operating companies. Never invent companies; include only ones you saw in search results, each with its official website when you can find it.",
        prompt: `Find up to 30 real companies that match: "${opts.niche}" in ${opts.location}.${opts.criteria ? `\nCriteria: ${opts.criteria}` : ""}
For each give: company name, official website, city, country, and a public phone or email if shown.
${known.length ? `Skip these, already found: ${known.join("; ")}.\nSearch different sources or sub-types than before.` : "Use several different searches (synonyms, local-language terms, directories)."}
List them one per line.`,
      });
    } catch (e) {
      await log(`Web search error: ${(e as Error).message}`);
      break;
    }
    let rows: z.infer<typeof Extracted>["companies"] = [];
    try {
      rows = (
        await generateObject({
          schema: Extracted,
          effort: "low",
          system: "Extract companies from research notes. Copy only what is written; use null for anything missing.",
          prompt: notes.slice(0, 30000),
        })
      ).companies;
    } catch (e) {
      await log(`Web search parse error: ${(e as Error).message}`);
      break;
    }
    let added = 0;
    for (const c of rows) {
      const website = c.website && /\./.test(c.website) ? (c.website.startsWith("http") ? c.website : `https://${c.website}`) : null;
      const domain = website ? domainOf(website) : null;
      const key = domain && !isPlatformDomain(domain) ? domain : c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (out.has(key)) continue;
      out.set(key, {
        source: "web",
        sourceId: key,
        name: c.name,
        website,
        phone: c.phone,
        email: c.email,
        address: null,
        city: c.city,
        country: c.country?.toUpperCase().slice(0, 2) || opts.country || null,
        category: c.category,
        mapsUrl: null,
      });
      added++;
    }
    await log(`Web search round ${r + 1}: ${added} new companies`);
    if (!added) break;
  }
  return [...out.values()];
}
