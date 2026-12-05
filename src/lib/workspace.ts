import "server-only";
import { cookies } from "next/headers";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { SequenceStep, Workspace } from "@/db/schema";

export const DEFAULT_SEQUENCE: SequenceStep[] = [
  { day: 0, channel: "email", goal: "First email: open with a specific hook about them, one clear low-friction ask" },
  { day: 1, channel: "linkedin_connect", goal: "Connect with a short personal note" },
  { day: 3, channel: "call", goal: "Call to start a conversation and book a meeting" },
  { day: 4, channel: "email", goal: "Follow-up with a new angle or a short proof point" },
  { day: 7, channel: "linkedin_dm", goal: "Short message after connecting, one question" },
  { day: 11, channel: "email", goal: "Polite break-up email that leaves the door open" },
];

export const WS_COOKIE = "ws";

export async function listWorkspaces(): Promise<Workspace[]> {
  const db = await getDb();
  return db.select().from(schema.workspaces).orderBy(asc(schema.workspaces.createdAt));
}

/** The workspace selected in the sidebar (cookie), or the first one. Creates a starter workspace on first run. */
export async function currentWorkspace(): Promise<Workspace> {
  const db = await getDb();
  const all = await listWorkspaces();
  if (!all.length) {
    const [w] = await db
      .insert(schema.workspaces)
      .values({ name: "My Business", offer: "", senderName: "" })
      .returning();
    return w;
  }
  const id = (await cookies()).get(WS_COOKIE)?.value;
  return all.find((w) => w.id === id) ?? all[0];
}

export async function getWorkspace(id: string) {
  const db = await getDb();
  const [w] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, id));
  return w ?? null;
}
