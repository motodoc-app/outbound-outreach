import Link from "next/link";
import { Download, Plus } from "lucide-react";
import { currentWorkspace } from "@/lib/workspace";
import { searchLeads, type LeadFilter } from "@/lib/queries";
import { Card, PageHeader, cx } from "@/components/ui";
import { LeadTable } from "@/components/lead-table";
import { SearchInput } from "@/components/search-input";

const TABS: [string, string][] = [
  ["", "All"],
  ["qualified", "Ready"],
  ["contacted", "Contacted"],
  ["replied", "Replied"],
  ["meeting", "Meetings"],
  ["won", "Won"],
  ["lost", "Lost"],
  ["disqualified", "Filtered out"],
];

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ stage?: string; q?: string; sort?: string }> }) {
  const sp = await searchParams;
  const w = await currentWorkspace();
  const rows = await searchLeads(w.id, { stage: (sp.stage || undefined) as LeadFilter["stage"], q: sp.q, sort: (sp.sort as LeadFilter["sort"]) || "score", limit: 500 });
  const qs = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries({ ...sp, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/leads${u.size ? `?${u}` : ""}`;
  };
  return (
    <>
      <PageHeader
        title="Leads"
        subtitle={`${rows.length} ${sp.stage ? "in this view" : "leads"} · sorted by ${sp.sort === "recent" ? "newest" : sp.sort === "name" ? "name" : "score"}`}
        actions={
          <>
            <a href={`/api/export${sp.stage ? `?stage=${sp.stage}` : ""}`} className="btn btn-secondary"><Download size={14} /> Export</a>
            <Link href="/leads/new" className="btn btn-primary"><Plus size={15} /> Add lead</Link>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap rounded-[10px] bg-[var(--color-fill-2)] p-[3px]">
          {TABS.map(([k, label]) => (
            <Link
              key={k}
              href={qs({ stage: k || undefined })}
              className={cx("rounded-[8px] px-3 py-1 text-[13px] transition-colors", (sp.stage ?? "") === k ? "bg-[var(--color-card)] font-medium shadow-sm" : "text-[var(--color-secondary)] hover:text-[var(--color-label)]")}
            >
              {label}
            </Link>
          ))}
        </div>
        <SearchInput defaultValue={sp.q} />
        <div className="ml-auto flex gap-1 text-[12.5px]">
          {(["score", "recent", "name"] as const).map((s) => (
            <Link key={s} href={qs({ sort: s })} className={cx("rounded-full px-2.5 py-1", (sp.sort ?? "score") === s ? "bg-[var(--color-fill)] font-medium" : "text-[var(--color-secondary)]")}>
              {s === "score" ? "Best" : s === "recent" ? "Newest" : "A–Z"}
            </Link>
          ))}
        </div>
      </div>
      <Card className="!px-0 !pb-2 !pt-2">
        <LeadTable rows={rows} selectable />
      </Card>
    </>
  );
}
