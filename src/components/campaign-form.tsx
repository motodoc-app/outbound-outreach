"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { cx } from "./ui";

const NICHES = ["Law firms", "Hair salons", "Car repair garages", "Dentists", "Accountants", "Real estate agents", "Restaurants", "Gyms", "Beauty salons", "Physiotherapists", "Construction companies", "Marketing agencies"];

export function NicheField() {
  const [v, setV] = useState("");
  return (
    <div>
      <label className="label" htmlFor="niche">Who do you want to sell to?</label>
      <input id="niche" name="niche" required value={v} onChange={(e) => setV(e.target.value)} className="input !text-[16px]" placeholder="e.g. law firms, hair salons, car repair garages" />
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {NICHES.map((n) => (
          <button
            type="button"
            key={n}
            onClick={() => setV(n.toLowerCase())}
            className={cx("rounded-full px-3 py-1 text-[12.5px] transition-colors", v === n.toLowerCase() ? "bg-[var(--color-accent)] text-white" : "bg-[var(--color-fill-2)] text-[var(--color-secondary)] hover:bg-[var(--color-fill)]")}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SubmitButton({ label = "Find leads" }: { label?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-primary" disabled={pending}>
      {pending && <Loader2 size={15} className="animate-spin" />} {pending ? "Starting…" : label}
    </button>
  );
}
