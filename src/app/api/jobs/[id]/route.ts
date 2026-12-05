import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const db = await getDb();
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
  if (!job) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ ...job, log: job.log.slice(-40) });
}
