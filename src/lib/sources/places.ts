import "server-only";
import type { RawBusiness } from "./types";

/** Google Places API (New) text search. Best coverage for local businesses worldwide. */
const FIELDS = [
  "places.id", "places.displayName", "places.formattedAddress", "places.internationalPhoneNumber",
  "places.nationalPhoneNumber", "places.websiteUri", "places.rating", "places.userRatingCount",
  "places.googleMapsUri", "places.primaryTypeDisplayName", "places.businessStatus", "places.addressComponents",
  "nextPageToken",
].join(",");

type Place = {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  primaryTypeDisplayName?: { text: string };
  businessStatus?: string;
  addressComponents?: { longText: string; shortText: string; types: string[] }[];
};

export function placesEnabled() {
  return !!process.env.GOOGLE_PLACES_API_KEY;
}

export async function searchPlaces(query: string, max: number): Promise<RawBusiness[]> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error("GOOGLE_PLACES_API_KEY is not set");
  const out: RawBusiness[] = [];
  let pageToken: string | undefined;
  do {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
      body: JSON.stringify({ textQuery: query, pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
    });
    if (!res.ok) throw new Error(`Google Places ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { places?: Place[]; nextPageToken?: string };
    for (const p of data.places ?? []) {
      const comp = (t: string) => p.addressComponents?.find((c) => c.types.includes(t));
      out.push({
        source: "google_places",
        sourceId: p.id,
        name: p.displayName?.text ?? "Unknown",
        website: p.websiteUri ?? null,
        phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
        address: p.formattedAddress ?? null,
        city: comp("locality")?.longText ?? comp("postal_town")?.longText ?? null,
        country: comp("country")?.shortText ?? null,
        category: p.primaryTypeDisplayName?.text ?? null,
        rating: p.rating ?? null,
        reviewCount: p.userRatingCount ?? null,
        mapsUrl: p.googleMapsUri ?? null,
        closed: p.businessStatus === "CLOSED_PERMANENTLY",
      });
    }
    pageToken = data.nextPageToken;
    if (pageToken) await new Promise((r) => setTimeout(r, 1500)); // token needs a moment to become valid
  } while (pageToken && out.length < max);
  return out;
}
