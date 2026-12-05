import { tick } from "@/lib/scheduler";

/** For serverless hosting: call this every 5–10 minutes (e.g. Vercel Cron) with "Authorization: Bearer $CRON_SECRET". */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  return Response.json(await tick());
}
