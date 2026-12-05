import Link from "next/link";
import type React from "react";
import type { ReactNode } from "react";
import { Mail, MessageCircle, Phone, MessageSquare, UserPlus } from "lucide-react";
import type { Channel, EmailStatus, Stage } from "@/db/schema";

type IconProps = { size?: number; className?: string; strokeWidth?: number };
const brand = (d: string) =>
  function BrandIcon({ size = 16, className }: IconProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
        <path d={d} />
      </svg>
    );
  };
export const Linkedin = brand(
  "M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z",
);
export const Instagram = brand(
  "M12 2.16c3.2 0 3.58.01 4.85.07 3.25.15 4.77 1.69 4.92 4.92.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.15 3.23-1.66 4.77-4.92 4.92-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-3.26-.15-4.77-1.7-4.92-4.92-.06-1.27-.07-1.65-.07-4.85s.01-3.58.07-4.85C2.38 3.92 3.9 2.38 7.15 2.23 8.42 2.17 8.8 2.16 12 2.16ZM12 0C8.74 0 8.33.01 7.05.07 2.7.27.27 2.69.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.2 4.36 2.62 6.78 6.98 6.98 1.28.06 1.69.07 4.95.07s3.67-.01 4.95-.07c4.35-.2 6.78-2.62 6.98-6.98.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95C23.73 2.7 21.31.27 16.95.07 15.67.01 15.26 0 12 0Zm0 5.84a6.16 6.16 0 1 0 0 12.32 6.16 6.16 0 0 0 0-12.32ZM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm6.4-11.85a1.44 1.44 0 1 0 0 2.88 1.44 1.44 0 0 0 0-2.88Z",
);
export const Facebook = brand(
  "M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.32l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07Z",
);

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="large-title">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[15px] text-[var(--color-secondary)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ children, className, title, action }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cx("card p-5", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="section-title">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

type Tone = "blue" | "green" | "orange" | "red" | "purple" | "teal" | "gray";
const TONE: Record<Tone, string> = {
  blue: "bg-[var(--color-accent-soft)] text-[var(--color-accent)]",
  green: "bg-[var(--color-green-soft)] text-[var(--color-green)]",
  orange: "bg-[var(--color-orange-soft)] text-[var(--color-orange)]",
  red: "bg-[var(--color-red-soft)] text-[var(--color-red)]",
  purple: "bg-[var(--color-purple-soft)] text-[var(--color-purple)]",
  teal: "bg-[var(--color-teal-soft)] text-[var(--color-teal)]",
  gray: "bg-[var(--color-gray-soft)] text-[var(--color-secondary)]",
};

export function Badge({ tone = "gray", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex h-[22px] items-center gap-1 rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap", TONE[tone], className)}>
      {children}
    </span>
  );
}

export const STAGE_META: Record<Stage, { label: string; tone: Tone }> = {
  new: { label: "New", tone: "gray" },
  qualified: { label: "Qualified", tone: "blue" },
  contacted: { label: "Contacted", tone: "teal" },
  replied: { label: "Replied", tone: "purple" },
  meeting: { label: "Meeting", tone: "orange" },
  won: { label: "Won", tone: "green" },
  lost: { label: "Lost", tone: "red" },
  disqualified: { label: "Disqualified", tone: "gray" },
};

export function StageBadge({ stage }: { stage: Stage }) {
  const m = STAGE_META[stage] ?? STAGE_META.new;
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function EmailBadge({ status }: { status?: EmailStatus | string | null }) {
  if (!status) return null;
  const map: Record<string, [Tone, string]> = {
    valid: ["green", "Verified"],
    risky: ["orange", "Risky"],
    invalid: ["red", "Invalid"],
    unknown: ["gray", "Unverified"],
  };
  const [tone, label] = map[status] ?? map.unknown;
  return <Badge tone={tone}>{label}</Badge>;
}

export function ScoreRing({ score, size = 36 }: { score: number | null | undefined; size?: number }) {
  const s = score ?? 0;
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  const color = s >= 75 ? "var(--color-green)" : s >= 55 ? "var(--color-accent)" : s >= 35 ? "var(--color-orange)" : "var(--color-red)";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`Lead score ${score ?? "–"} / 100`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--color-fill)" strokeWidth="3" fill="none" />
        {score != null && (
          <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="3" fill="none" strokeLinecap="round" strokeDasharray={`${(s / 100) * c} ${c}`} />
        )}
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[11.5px] font-semibold tabular-nums">{score ?? "–"}</span>
    </div>
  );
}

export const CHANNEL_META: Record<Channel, { label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }>; tone: Tone }> = {
  email: { label: "Email", icon: Mail, tone: "blue" },
  linkedin_connect: { label: "LinkedIn invite", icon: UserPlus, tone: "teal" },
  linkedin_dm: { label: "LinkedIn message", icon: Linkedin, tone: "teal" },
  call: { label: "Call", icon: Phone, tone: "green" },
  sms: { label: "SMS", icon: MessageSquare, tone: "purple" },
  whatsapp: { label: "WhatsApp", icon: MessageCircle, tone: "green" },
};

export function ChannelIcon({ channel, size = 30 }: { channel: Channel; size?: number }) {
  const m = CHANNEL_META[channel];
  const Icon = m.icon;
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-[9px]", TONE[m.tone])} style={{ width: size, height: size }} title={m.label}>
      <Icon size={size * 0.5} strokeWidth={2} />
    </span>
  );
}

export function Stat({ label, value, sub, href }: { label: string; value: ReactNode; sub?: ReactNode; href?: string }) {
  const body = (
    <div className="card h-full p-5 transition-transform hover:-translate-y-px">
      <div className="text-[13px] font-medium text-[var(--color-secondary)]">{label}</div>
      <div className="mt-2 text-[30px] font-semibold leading-none tracking-[-0.02em] tabular-nums">{value}</div>
      {sub && <div className="mt-2 text-[12.5px] text-[var(--color-tertiary)]">{sub}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-[var(--color-tertiary)]">{icon}</div>}
      <div className="text-[17px] font-semibold">{title}</div>
      {children && <div className="mt-1.5 max-w-md text-[14px] text-[var(--color-secondary)]">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function timeAgo(d: Date | string | null | undefined) {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  const s = (Date.now() - date.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function dueLabel(d: Date | string | null | undefined) {
  if (!d) return "Not scheduled";
  const date = typeof d === "string" ? new Date(d) : d;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const that = new Date(date);
  that.setHours(0, 0, 0, 0);
  const diff = Math.round((that.getTime() - today.getTime()) / 864e5);
  if (diff < -1) return `${-diff} days overdue`;
  if (diff === -1) return "Yesterday";
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export const linkedinSearchUrl = (company: string, titles = "owner OR CEO OR founder") =>
  `https://www.google.com/search?q=${encodeURIComponent(`site:linkedin.com/in "${company}" ${titles}`)}`;
