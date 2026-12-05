import { checkReplies, sendDueEmails } from "./outreach";
import { resumeJobs } from "./prospect";

const g = globalThis as unknown as { __sched?: boolean; __tickBusy?: boolean };

/** One pass of background work: send due emails, then look for replies. */
export async function tick() {
  if (g.__tickBusy) return { skipped: true };
  g.__tickBusy = true;
  try {
    const replies = await checkReplies().catch((e) => (console.error("[replies]", e.message), 0));
    const sent = await sendDueEmails().catch((e) => (console.error("[send]", e.message), 0));
    return { sent, replies };
  } finally {
    g.__tickBusy = false;
  }
}

/** Long-running servers (npm start, Docker, Railway, Render, Fly): runs every few minutes. */
export function startScheduler() {
  if (g.__sched || process.env.DISABLE_SCHEDULER === "1") return;
  g.__sched = true;
  const minutes = Number(process.env.SCHEDULER_MINUTES || 5);
  setTimeout(() => void resumeJobs().catch(() => {}), 3000);
  setInterval(() => void tick(), minutes * 60_000);
}
