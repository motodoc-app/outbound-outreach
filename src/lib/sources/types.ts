export type RawBusiness = {
  source: "google_places" | "osm" | "web" | "manual" | "import";
  sourceId: string;
  name: string;
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null; // ISO-2
  category?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  mapsUrl?: string | null;
  closed?: boolean;
};

export const UA = "OutboundCRM/0.1 (+https://github.com/motodoc-app/outbound-outreach)";

export function domainOf(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return u.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

/** Domains that are listings / platforms, not the business's own site. */
export const PLATFORM_DOMAINS = [
  "facebook.com", "instagram.com", "linkedin.com", "google.com", "goo.gl", "yelp.com", "tripadvisor.com",
  "booksy.com", "fresha.com", "timma.fi", "vagaro.com", "wix.com", "linktr.ee", "tiktok.com", "x.com", "twitter.com",
  "youtube.com", "business.site", "sites.google.com",
];

export function isPlatformDomain(d?: string | null) {
  return !!d && PLATFORM_DOMAINS.some((p) => d === p || d.endsWith("." + p));
}
