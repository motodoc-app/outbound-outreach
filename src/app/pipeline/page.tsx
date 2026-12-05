import { currentWorkspace } from "@/lib/workspace";
import { searchLeads } from "@/lib/queries";
import { PageHeader } from "@/components/ui";
import { Kanban } from "@/components/kanban";

export default async function Pipeline() {
  const w = await currentWorkspace();
  const rows = await searchLeads(w.id, { stage: "all", limit: 1000 });
  const cards = rows
    .filter((r) => r.lead.stage !== "disqualified" && r.lead.stage !== "new")
    .map((r) => ({
      id: r.lead.id, company: r.lead.companyName, city: r.lead.city, stage: r.lead.stage, score: r.lead.score,
      contact: r.contactName, value: r.lead.dealValue, nextDue: r.nextDue,
    }));
  return (
    <>
      <PageHeader title="Pipeline" subtitle="Drag a lead to move it. Moving to Replied, Meeting, Won or Lost stops its follow-ups." />
      <Kanban cards={cards} />
    </>
  );
}
