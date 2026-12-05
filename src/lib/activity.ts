import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";

export async function logActivity(a: {
  workspaceId: string;
  leadId?: string | null;
  type: string;
  summary: string;
  meta?: Record<string, unknown>;
}) {
  const db = await getDb();
  await db.insert(schema.activities).values({ ...a, leadId: a.leadId ?? null });
  if (a.leadId) await db.update(schema.leads).set({ lastActivityAt: new Date() }).where(eq(schema.leads.id, a.leadId));
}
