import "server-only";
import { z } from "zod";
import { aiProvider, generateObject } from "../ai";
import { UA, type RawBusiness } from "./types";

/**
 * OpenStreetMap: free, no key. Coverage is good in Europe (Finland included) for shops,
 * offices and services, thinner elsewhere. Uses Overpass when a mirror is up and Nominatim otherwise.
 */

const NICHE_TAGS: [RegExp, string[], string[]][] = [
  [/law|legal|attorney|solicitor|lakit|asianaj/i, ["office=lawyer"], ["lawyer", "law firm"]],
  [/salon|hair|barber|kampaam|parturi/i, ["shop=hairdresser", "shop=beauty"], ["hairdresser", "beauty salon", "barber"]],
  [/beauty|nail|spa|kauneu/i, ["shop=beauty", "leisure=spa"], ["beauty salon", "nail salon"]],
  [/garage|mechanic|auto ?repair|car repair|korjaam|autokorj/i, ["shop=car_repair", "shop=tyres"], ["car repair", "garage"]],
  [/car dealer|dealership|autoliike/i, ["shop=car"], ["car dealer"]],
  [/dent|hammas/i, ["amenity=dentist", "healthcare=dentist"], ["dentist"]],
  [/clinic|doctor|medical|lääkär/i, ["amenity=clinic", "amenity=doctors"], ["clinic", "doctors"]],
  [/physio|fysio/i, ["healthcare=physiotherapist"], ["physiotherapist"]],
  [/vet|eläinlääk/i, ["amenity=veterinary"], ["veterinary"]],
  [/account|bookkeep|tilitoim|kirjanp/i, ["office=accountant", "office=tax_advisor"], ["accountant"]],
  [/real estate|realtor|estate agent|kiinteist/i, ["office=estate_agent"], ["estate agent"]],
  [/insurance|vakuut/i, ["office=insurance"], ["insurance"]],
  [/restaurant|ravintol/i, ["amenity=restaurant"], ["restaurant"]],
  [/cafe|coffee|kahvil/i, ["amenity=cafe"], ["cafe"]],
  [/gym|fitness|kuntosal/i, ["leisure=fitness_centre"], ["gym", "fitness centre"]],
  [/hotel|hostel|hotelli/i, ["tourism=hotel", "tourism=guest_house"], ["hotel"]],
  [/plumb|putki/i, ["craft=plumber"], ["plumber"]],
  [/electric|sähkö/i, ["craft=electrician"], ["electrician"]],
  [/architect|arkkiteh/i, ["office=architect"], ["architect"]],
  [/marketing|advertis|mainostoim/i, ["office=advertising_agency"], ["advertising agency"]],
  [/\bit\b|software|ohjelmisto/i, ["office=it", "office=company"], ["it company"]],
  [/bakery|leipomo/i, ["shop=bakery"], ["bakery"]],
  [/florist|kukkakaup/i, ["shop=florist"], ["florist"]],
  [/optic|optikko/i, ["shop=optician"], ["optician"]],
  [/tattoo/i, ["shop=tattoo"], ["tattoo"]],
  [/clean|siivo/i, ["shop=dry_cleaning", "office=company"], ["cleaning company"]],
  [/construct|builder|rakennus/i, ["craft=builder", "office=construction_company"], ["construction company"]],
  [/school|driving school|autokoulu/i, ["amenity=driving_school"], ["driving school"]],
];

async function nicheToTags(niche: string): Promise<{ tags: string[]; keywords: string[] }> {
  const hit = NICHE_TAGS.find(([re]) => re.test(niche));
  if (hit) return { tags: hit[1], keywords: hit[2] };
  if (aiProvider()) {
    try {
      return await generateObject({
        schema: z.object({ tags: z.array(z.string()), keywords: z.array(z.string()) }),
        system: "You map business niches to OpenStreetMap tags.",
        prompt: `Niche: "${niche}". Give up to 3 OpenStreetMap key=value tags that identify these businesses (e.g. "shop=car_repair") and up to 3 short English search keywords Nominatim understands (e.g. "car repair").`,
        effort: "low",
      });
    } catch {
      /* fall through */
    }
  }
  return { tags: [], keywords: [niche] };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Geo = { osmType: string; osmId: number; countryCode: string | null; bbox: [number, number, number, number] | null; name: string };

export async function geocode(location: string): Promise<Geo | null> {
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: location, format: "jsonv2", limit: "1", addressdetails: "1" })}`;
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" } });
  if (!res.ok) return null;
  const [g] = (await res.json()) as {
    osm_type: string; osm_id: number; display_name: string; boundingbox?: string[]; address?: { country_code?: string };
  }[];
  if (!g) return null;
  const b = g.boundingbox?.map(Number);
  return {
    osmType: g.osm_type,
    osmId: g.osm_id,
    countryCode: g.address?.country_code?.toUpperCase() ?? null,
    bbox: b && b.length === 4 ? [b[0], b[2], b[1], b[3]] : null, // south, west, north, east
    name: g.display_name,
  };
}

type Tags = Record<string, string | undefined>;

const prettyCategory = (v?: string) => (v ? (v[0].toUpperCase() + v.slice(1)).replace(/_/g, " ") : null);

function fromTags(id: string, tags: Tags, country: string | null): RawBusiness | null {
  const name = tags.name || tags.brand || tags.operator;
  if (!name) return null;
  const addr = [tags["addr:street"] && `${tags["addr:street"]} ${tags["addr:housenumber"] ?? ""}`.trim(), tags["addr:postcode"], tags["addr:city"]]
    .filter(Boolean)
    .join(", ");
  return {
    source: "osm",
    sourceId: id,
    name,
    website: tags.website || tags["contact:website"] || tags.url || null,
    phone: tags.phone || tags["contact:phone"] || tags["contact:mobile"] || null,
    email: tags.email || tags["contact:email"] || null,
    address: addr || null,
    city: tags["addr:city"] ?? null,
    country,
    category: prettyCategory(tags.shop || tags.office || tags.amenity || tags.craft || tags.healthcare || tags.leisure),
    mapsUrl: `https://www.openstreetmap.org/${id}`,
  };
}

const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

async function overpass(geo: Geo, tags: string[], max: number): Promise<RawBusiness[] | null> {
  if (!tags.length) return null;
  const area =
    geo.osmType === "relation" ? `area(id:${3600000000 + geo.osmId})->.a;` : geo.osmType === "way" ? `area(id:${2400000000 + geo.osmId})->.a;` : null;
  if (!area) return null;
  const parts = tags.map((t) => {
    const [k, v] = t.split("=");
    return `nwr["${k}"="${v}"]["name"](area.a);`;
  });
  const q = `[out:json][timeout:40];${area}(${parts.join("")});out center tags ${Math.min(max * 2, 400)};`;
  for (const ep of OVERPASS) {
    try {
      const res = await fetch(ep, {
        method: "POST",
        headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: q }),
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) continue;
      const data = (await res.json()) as { elements: { type: string; id: number; tags?: Tags }[] };
      return data.elements
        .map((e) => fromTags(`${e.type}/${e.id}`, e.tags ?? {}, geo.countryCode))
        .filter((b): b is RawBusiness => !!b);
    } catch {
      /* try next mirror */
    }
  }
  return null;
}

async function nominatim(geo: Geo, location: string, keywords: string[], max: number): Promise<RawBusiness[]> {
  const out = new Map<string, RawBusiness>();
  for (const kw of keywords) {
    const exclude: number[] = [];
    for (let page = 0; page < 4 && out.size < max; page++) {
      const params = new URLSearchParams({
        q: `${kw} in ${location}`,
        format: "jsonv2",
        limit: "40",
        extratags: "1",
        addressdetails: "1",
        ...(exclude.length ? { exclude_place_ids: exclude.join(",") } : {}),
      });
      if (geo.bbox) {
        const [s, w, n, e] = geo.bbox;
        params.set("viewbox", `${w},${n},${e},${s}`);
        params.set("bounded", "1");
      }
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { headers: { "User-Agent": UA } });
      await sleep(1100); // Nominatim usage policy: max 1 request per second
      if (!res.ok) break;
      const rows = (await res.json()) as {
        place_id: number; osm_type: string; osm_id: number; name: string; category: string; type: string;
        extratags?: Tags; address?: Tags;
      }[];
      if (!rows.length) break;
      for (const r of rows) {
        exclude.push(r.place_id);
        if (["boundary", "place", "highway", "landuse"].includes(r.category)) continue;
        const tags: Tags = {
          ...r.extratags,
          name: r.name,
          [r.category]: r.type,
          "addr:street": r.address?.road,
          "addr:housenumber": r.address?.house_number,
          "addr:postcode": r.address?.postcode,
          "addr:city": r.address?.city ?? r.address?.town ?? r.address?.village,
        };
        const b = fromTags(`${r.osm_type}/${r.osm_id}`, tags, r.address?.country_code?.toUpperCase() ?? geo.countryCode);
        if (b) out.set(b.sourceId, b);
      }
      if (rows.length < 40) break;
    }
  }
  return [...out.values()];
}

export async function searchOSM(niche: string, location: string, max: number): Promise<{ results: RawBusiness[]; note: string }> {
  const geo = await geocode(location);
  if (!geo) return { results: [], note: `Could not find "${location}" on the map.` };
  const { tags, keywords } = await nicheToTags(niche);
  const viaOverpass = await overpass(geo, tags, max);
  if (viaOverpass && viaOverpass.length) return { results: viaOverpass, note: `OpenStreetMap (Overpass): ${viaOverpass.length} found` };
  const viaNominatim = await nominatim(geo, location, keywords, max);
  return { results: viaNominatim, note: `OpenStreetMap (Nominatim): ${viaNominatim.length} found` };
}
