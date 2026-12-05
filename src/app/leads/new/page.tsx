import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { addLeadManually } from "@/app/actions";
import { currentWorkspace } from "@/lib/workspace";
import { Card, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/campaign-form";

export default async function NewLead() {
  const w = await currentWorkspace();
  const db = await getDb();
  const campaigns = await db.select().from(schema.campaigns).where(eq(schema.campaigns.workspaceId, w.id)).orderBy(desc(schema.campaigns.createdAt));
  return (
    <>
      <PageHeader title="Add a lead" subtitle="A referral or a business you already know. It's researched and verified like the rest." />
      <Card className="max-w-2xl">
        <form action={addLeadManually} className="space-y-4">
          <div>
            <label className="label">Company name</label>
            <input name="companyName" required className="input" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label">Website</label><input name="website" className="input" placeholder="example.com" /></div>
            <div><label className="label">Email</label><input name="email" type="email" className="input" /></div>
            <div><label className="label">Phone</label><input name="phone" className="input" /></div>
            <div><label className="label">City</label><input name="city" className="input" /></div>
            <div><label className="label">Country (2-letter code)</label><input name="country" maxLength={2} className="input" placeholder="FI" /></div>
            <div>
              <label className="label">Campaign (for the follow-up sequence)</label>
              <select name="campaignId" className="input">
                <option value="">None</option>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end pt-2"><SubmitButton label="Add & research" /></div>
        </form>
      </Card>
    </>
  );
}
