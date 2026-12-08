import { desc } from "drizzle-orm";
import { CheckCircle2, Circle } from "lucide-react";
import { getDb, schema } from "@/db";
import { currentWorkspace, listWorkspaces } from "@/lib/workspace";
import { integrations } from "@/lib/integrations";
import { Badge, Card, PageHeader } from "@/components/ui";
import { BusinessForm, DangerZone, SuppressionList, TestMailbox } from "@/components/settings-forms";

export default async function Settings() {
  const [w, all] = await Promise.all([currentWorkspace(), listWorkspaces()]);
  const db = await getDb();
  const supp = await db.select().from(schema.suppressions).orderBy(desc(schema.suppressions.createdAt)).limit(200);
  const ints = integrations();
  return (
    <>
      <PageHeader title="Settings" subtitle="What this workspace sells, and to whom, drives every piece of research and every message." />
      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Card title={`Workspace · ${w.name}`}>
          <BusinessForm w={w} />
        </Card>
        <div className="space-y-4">
          <Card title="Integrations" className="scroll-mt-6" >
            <div id="integrations" />
            <ul className="space-y-4">
              {ints.map((i) => (
                <li key={i.key} className="flex gap-3">
                  {i.connected ? <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-[var(--color-green)]" /> : <Circle size={19} className="mt-0.5 shrink-0 text-[var(--color-tertiary)]" />}
                  <div className="min-w-0 text-[13.5px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{i.name}</span>
                      {i.required && !i.connected && <Badge tone="orange">Required</Badge>}
                      {!i.required && !i.connected && <Badge>Optional</Badge>}
                      {i.detail && <span className="text-[12px] text-[var(--color-tertiary)]">{i.detail}</span>}
                    </div>
                    <p className="mt-0.5 text-[var(--color-secondary)]">{i.what}</p>
                    {!i.connected && <p className="mt-1 text-[12.5px] text-[var(--color-tertiary)]">{i.how}</p>}
                    {i.key === "smtp" && i.connected && <TestMailbox />}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-5 rounded-[12px] bg-[var(--color-fill-2)] px-3.5 py-2.5 text-[12.5px] text-[var(--color-secondary)]">
              Keys live in the app's environment variables (Railway → Variables when hosted, or the <code className="font-mono">.env</code> file locally). Redeploy after changing them.
              LinkedIn has no outreach API, so LinkedIn steps open the profile with the message copied for you.
            </p>
          </Card>
          <Card title="Do not contact">
            <SuppressionList items={supp.map((s) => ({ id: s.id, value: s.value, reason: s.reason }))} />
          </Card>
          {all.length > 1 && (
            <Card title="Remove workspace">
              <DangerZone name={w.name} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
