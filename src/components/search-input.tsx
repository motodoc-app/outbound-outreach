"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";

export function SearchInput({ defaultValue }: { defaultValue?: string }) {
  const [v, setV] = useState(defaultValue ?? "");
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  useEffect(() => {
    const t = setTimeout(() => {
      if ((sp.get("q") ?? "") === v) return;
      const u = new URLSearchParams(sp);
      if (v) u.set("q", v);
      else u.delete("q");
      router.replace(`${path}${u.size ? `?${u}` : ""}`);
    }, 250);
    return () => clearTimeout(t);
  }, [v, path, router, sp]);
  return (
    <label className="relative block w-full max-w-[260px]">
      <Search size={14} className="absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-tertiary)]" />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Search company, city…" className="input !py-[7px] !pl-8" />
    </label>
  );
}
