import type { Metadata } from "next";
import Image from "next/image";
import { COUNTRY_BY_ISO3 } from "@/data/countries";
import {
  RANKING_SOURCES,
  REGIONAL_SOURCES,
  UNIVERSITIES,
  formatRank,
  type University,
} from "@/data/universities";

export const metadata: Metadata = { title: "List · Alecita PhD Tracker" };

export default function ListPage() {
  const byCountry = new Map<string, University[]>();
  for (const u of UNIVERSITIES) {
    byCountry.set(u.countryIso3, [...(byCountry.get(u.countryIso3) ?? []), u]);
  }
  const groups = [...byCountry.entries()].sort(([a], [b]) =>
    (COUNTRY_BY_ISO3[a]?.name ?? a).localeCompare(COUNTRY_BY_ISO3[b]?.name ?? b),
  );
  for (const [, list] of groups) {
    list.sort((a, b) => a.bestRank - b.bestRank || a.name.localeCompare(b.name));
  }

  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Universities</h1>
      <p className="mt-1 text-sm text-muted">
        {UNIVERSITIES.length} {UNIVERSITIES.length === 1 ? "university" : "universities"} across{" "}
        {groups.length} {groups.length === 1 ? "country" : "countries"}: everything in the top
        1,500 of THE 2027 or US News 2026–27, or in ARWU 2026 (which only publishes 1,000). A dash
        means not on that list. None of the three ranks any Dominican university, so for the
        Dominican Republic we
        list every university in QS Latin America &amp; The Caribbean 2027 or in THE&apos;s data
        (&ldquo;unranked&rdquo;: it sent THE data but wasn&apos;t ranked).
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
                <Image
                  src={u.logo}
                  alt=""
                  width={40}
                  height={40}
                  unoptimized
                  className="size-10 shrink-0 rounded-full bg-white object-contain p-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{u.name}</div>
                  <div className="text-sm text-muted">{u.city}</div>
                  {REGIONAL_SOURCES.filter((s) => u.rankings[s.key]).map((s) => (
                    <div key={s.key} className="text-xs text-muted tabular-nums">
                      {s.label} {formatRank(u.rankings[s.key])}
                    </div>
                  ))}
                </div>
                <dl className="grid shrink-0 grid-cols-3 gap-x-4 text-right text-xs tabular-nums">
                  {RANKING_SOURCES.map((s) => (
                    <div key={s.key}>
                      <dt className="text-muted">{s.label}</dt>
                      <dd>{formatRank(u.rankings[s.key])}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
