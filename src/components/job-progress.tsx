"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, Loader2, XCircle } from "lucide-react";
import type { Job } from "@/db/schema";
import { cx } from "./ui";

type J = Omit<Job, "createdAt" | "updatedAt"> & { createdAt: string | Date; updatedAt: string | Date };

export function JobProgress({ job: initial }: { job: J }) {
  const [job, setJob] = useState(initial);
  const [open, setOpen] = useState(initial.status === "running" || initial.status === "queued");
  const router = useRouter();
  const lastProgress = useRef(initial.progress);
  const active = job.status === "running" || job.status === "queued";

  useEffect(() => {
    setJob(initial);
  }, [initial]);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/jobs/${job.id}`, { cache: "no-store" });
      if (!res.ok) return;
      const j = (await res.json()) as J;
      setJob(j);
      if (j.progress !== lastProgress.current || j.status !== "running") {
        lastProgress.current = j.progress;
        router.refresh();
      }
    }, 2500);
    return () => clearInterval(t);
  }, [active, job.id, router]);

  const pct = job.total ? Math.round((job.progress / job.total) * 100) : 0;
  return (
    <div className="card p-5">
      <div className="flex items-center gap-3">
        {active ? (
          <Loader2 size={20} className="animate-spin text-[var(--color-accent)]" />
        ) : job.status === "failed" ? (
          <XCircle size={20} className="text-[var(--color-red)]" />
        ) : (
          <CheckCircle2 size={20} className="text-[var(--color-green)]" />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{active ? job.phase : job.status === "failed" ? "Stopped with an error" : "Leads ready"}</div>
          <div className="text-[12.5px] text-[var(--color-secondary)]">
            {job.progress} of {job.total} qualified leads{job.error ? ` · ${job.error}` : ""}
          </div>
        </div>
        <button onClick={() => setOpen((o) => !o)} className="btn btn-secondary btn-sm">
          Log <ChevronDown size={13} className={cx("transition-transform", open && "rotate-180")} />
        </button>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[var(--color-fill-2)]">
        <div className={cx("h-full rounded-full transition-all duration-700", job.status === "failed" ? "bg-[var(--color-red)]" : "bg-[var(--color-accent)]")} style={{ width: `${Math.max(active ? 3 : 0, pct)}%` }} />
      </div>
      {open && (
        <div className="scroll-thin mt-4 max-h-56 overflow-y-auto rounded-[12px] bg-[var(--color-fill-2)] p-3 font-mono text-[12px] leading-relaxed">
          {job.log.length === 0 && <div className="text-[var(--color-tertiary)]">Starting…</div>}
          {[...job.log].reverse().map((l, i) => (
            <div key={i} className={cx(l.level === "error" && "text-[var(--color-red)]", l.level === "warn" && "text-[var(--color-orange)]")}>
              <span className="text-[var(--color-tertiary)]">{new Date(l.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span> {l.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
