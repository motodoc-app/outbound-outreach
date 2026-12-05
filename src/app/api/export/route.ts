import { currentWorkspace } from "@/lib/workspace";
import { searchLeads, type LeadFilter } from "@/lib/queries";

const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const stage = new URL(req.url).searchParams.get("stage") || undefined;
  const w = await currentWorkspace();
  const rows = await searchLeads(w.id, { stage: stage as LeadFilter["stage"], limit: 10000 });
  const head = ["company", "stage", "score", "contact", "email", "email_status", "phone", "website", "linkedin", "city", "country", "category", "rating", "reviews", "summary"];
  const lines = rows.map(({ lead: l, contactName, contactEmail, emailStatus }) =>
    [l.companyName, l.stage, l.score, contactName, contactEmail, emailStatus, l.phone, l.website, l.linkedinUrl, l.city, l.country, l.category, l.rating, l.reviewCount, l.research?.summary]
      .map(esc)
      .join(","),
  );
  return new Response([head.join(","), ...lines].join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
