import type { Metadata } from "next";
import Image from "next/image";
import { COUNTRY_BY_ISO3 } from "@/data/countries";
import { UNIVERSITIES, type University } from "@/data/universities";

export const metadata: Metadata = { title: "List · Alecita PhD Tracker" };

export default function ListPage() {
  const byCountry = new Map<string, University[]>();
  for (const u of UNIVERSITIES) {
    byCountry.set(u.countryIso3, [...(byCountry.get(u.countryIso3) ?? []), u]);
  }
  const groups = [...byCountry.entries()].sort(([a], [b]) =>
    (COUNTRY_BY_ISO3[a]?.name ?? a).localeCompare(COUNTRY_BY_ISO3[b]?.name ?? b),
  );

  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Universities</h1>
      <p className="mt-1 text-sm text-muted">
        {UNIVERSITIES.length} {UNIVERSITIES.length === 1 ? "university" : "universities"} across{" "}
        {groups.length} {groups.length === 1 ? "country" : "countries"}.
      </p>

      {groups.length === 0 && (
        <p className="mt-10 rounded-xl border border-dashed border-line p-8 text-center text-muted">
          No universities yet.
        </p>
      )}

      {groups.map(([iso3, list]) => (
        <section key={iso3} className="mt-8">
          <h2 className="mb-3 text-xs font-medium tracking-wider text-muted uppercase">
            {COUNTRY_BY_ISO3[iso3]?.name ?? iso3}
          </h2>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {list.map((u) => (
              <li key={u.id} className="flex items-center gap-4 px-4 py-3">
                <Image src={u.logo} alt="" width={40} height={40} className="size-10" />
                <div>
                  <div className="font-medium">{u.name}</div>
                  <div className="text-sm text-muted">{u.city}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
