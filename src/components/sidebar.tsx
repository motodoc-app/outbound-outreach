"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ChevronsUpDown, Columns3, Home, Inbox, Plus, Settings, Sparkles, Target, Users } from "lucide-react";
import { createWorkspace, switchWorkspace } from "@/app/actions";
import { cx } from "./ui";

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/today", label: "Today", icon: Inbox, badge: true },
  { href: "/leads", label: "Leads", icon: Users },
  { href: "/pipeline", label: "Pipeline", icon: Columns3 },
  { href: "/campaigns", label: "Campaigns", icon: Target },
  { href: "/assistant", label: "Assistant", icon: Sparkles },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar({ workspaces, current, dueCount }: { workspaces: { id: string; name: string }[]; current: string; dueCount: number }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const cur = workspaces.find((w) => w.id === current);

  return (
    <>
      <aside className="material sticky top-0 hidden h-screen w-[244px] shrink-0 flex-col border-r hairline px-3 py-5 md:flex">
        <div className="mb-5 flex items-center gap-2 px-2.5">
          <div className="grid h-7 w-7 place-items-center rounded-[8px] bg-[var(--color-accent)] text-white">
            <Target size={15} strokeWidth={2.4} />
          </div>
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Outbound</span>
        </div>

        <div className="relative mb-4">
          <button
            onClick={() => setOpen((o) => !o)}
            className="flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--color-fill-2)]"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--color-fill)] text-[13px] font-semibold">
              {cur?.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] text-[var(--color-tertiary)]">Workspace</span>
              <span className="block truncate text-[13.5px] font-medium">{pending ? "Switching…" : cur?.name}</span>
            </span>
            <ChevronsUpDown size={14} className="text-[var(--color-tertiary)]" />
          </button>
          {open && (
            <div className="fade-up absolute inset-x-0 top-full z-30 mt-1 rounded-[14px] bg-[var(--color-elevated)] p-1.5 shadow-[var(--shadow-pop)]">
              {workspaces.map((w) => (
                <button
                  key={w.id}
                  onClick={() => {
                    setOpen(false);
                    start(() => switchWorkspace(w.id));
                  }}
                  className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-[13.5px] hover:bg-[var(--color-fill-2)]"
                >
                  <span className="flex-1 truncate">{w.name}</span>
                  {w.id === current && <Check size={14} className="text-[var(--color-accent)]" />}
                </button>
              ))}
              <div className="my-1 border-t hairline" />
              <button
                onClick={() => {
                  const name = prompt("Name this workspace, e.g. \"Law firms · Germany\"");
                  if (name) start(() => createWorkspace(name));
                }}
                className="flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-[13.5px] text-[var(--color-accent)] hover:bg-[var(--color-fill-2)]"
              >
                <Plus size={14} /> New workspace
              </button>
            </div>
          )}
        </div>

        <nav className="flex flex-col gap-0.5">
          {NAV.map(({ href, label, icon: Icon, badge }) => (
            <Link
              key={href}
              href={href}
              className={cx(
                "flex items-center gap-3 rounded-[10px] px-2.5 py-[7px] text-[14px] transition-colors",
                active(href) ? "bg-[var(--color-fill)] font-medium" : "text-[var(--color-label)] hover:bg-[var(--color-fill-2)]",
              )}
            >
              <Icon size={17} strokeWidth={1.9} className={active(href) ? "text-[var(--color-accent)]" : "text-[var(--color-secondary)]"} />
              <span className="flex-1">{label}</span>
              {badge && dueCount > 0 && (
                <span className="min-w-5 rounded-full bg-[var(--color-red)] px-1.5 text-center text-[11px] leading-5 font-semibold text-white tabular-nums">{dueCount}</span>
              )}
            </Link>
          ))}
        </nav>

        <div className="mt-auto px-2.5 text-[11.5px] leading-relaxed text-[var(--color-tertiary)]">
          Press <kbd className="rounded bg-[var(--color-fill)] px-1.5 py-0.5 font-sans">⌘K</kbd> to ask the assistant
        </div>
      </aside>

      {/* Phone: bottom tab bar */}
      <nav className="material fixed inset-x-0 bottom-0 z-30 flex justify-around border-t hairline pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))] md:hidden">
        {NAV.filter((n) => n.href !== "/settings").map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={cx("flex flex-col items-center gap-0.5 px-2 text-[10px]", active(href) ? "text-[var(--color-accent)]" : "text-[var(--color-tertiary)]")}>
            <Icon size={21} strokeWidth={1.8} />
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}
