"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";

/** Liste déroulante pilotée par un seul paramètre d'URL (ex. `matiere`),
 * en complément de FilterBar — même principe : l'URL reste la source de
 * vérité, la page Server Component relit le paramètre. */
export function ParamSelect({
  param,
  value,
  options,
  allLabel,
}: {
  param: string;
  value: string;
  options: { value: string; label: string }[];
  /** Si fourni, ajoute une option "tout" (paramètre retiré de l'URL). */
  allLabel?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function onChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set(param, next);
    else params.delete(param);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-md border border-border bg-surface px-2 py-1 text-sm font-medium text-foreground"
    >
      {allLabel !== undefined && <option value="">{allLabel}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
