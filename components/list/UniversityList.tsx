"use client";

import Image from "next/image";
import { useState } from "react";
import { COUNTRY_BY_ISO3 } from "@/data/countries";
import { RANKING_SOURCES, REGIONAL_SOURCES, formatRank, type University } from "@/data/universities";
import { RULE_OUT_REASONS, reasonLabel } from "@/lib/choices";
import { FavoriteButton, Notes, RuleOut } from "@/components/choices/SchoolActions";
import { SchoolFacts, host, languageFlag } from "@/components/choices/SchoolFacts";
import { useChoices } from "@/components/choices/store";
import { ListControls } from "./ListControls";
import { SORTS, SORT_BY_KEY, matches, sortUniversities, useView } from "./listView";

const countryName = (iso3: string) => COUNTRY_BY_ISO3[iso3]?.name ?? iso3;

/**
 * Favorites first, then every country, then what she's ruled out (collapsed).
 * Any other sort shows one list in that order; filters apply everywhere.
 */
export default function UniversityList({ universities }: { universities: University[] }) {
  const { get, ready } = useChoices();
  const view = useView();
  const [showHidden, setShowHidden] = useState(false);
  const sort = SORT_BY_KEY[view.sort] ?? SORTS[0];
  const grouped = sort.key === "country";
  const order = (list: University[]) => sortUniversities(list, sort.key, view.dir);
  const metric = grouped ? undefined : sort.show;

  const visible = universities.filter((u) => matches(u, view));
  const favorites: University[] = [];
  const active: University[] = [];
  const hidden = new Map<string, University[]>();
  const byCountry = new Map<string, University[]>();
  for (const u of visible) {
    const c = get(u.id);
    if (c.ruledOut) hidden.set(c.ruledOut, [...(hidden.get(c.ruledOut) ?? []), u]);
    else {
      active.push(u);
      if (c.favorite) favorites.push(u);
      else byCountry.set(u.countryIso3, [...(byCountry.get(u.countryIso3) ?? []), u]);
    }
  }
  const groups = [...byCountry.entries()]
    .sort(([a], [b]) => countryName(a).localeCompare(countryName(b)))
    .map(([iso3, list]) => [iso3, order(list)] as const);
  // Known reasons in their listed order, then any retired ones.
  const known: string[] = RULE_OUT_REASONS.map((r) => r.key);
  const hiddenGroups = [...hidden.entries()]
    .sort(([a], [b]) => (known.indexOf(a) + 1 || 99) - (known.indexOf(b) + 1 || 99))
    .map(([reason, list]) => [reason, order(list)] as const);
  const hiddenCount = hiddenGroups.reduce((n, [, l]) => n + l.length, 0);
  // Only ruling a school out lowers this; filters don't.
  const remaining = universities.filter((u) => !get(u.id).ruledOut).length;

  return (
    <>
      <p className="mt-6 text-3xl font-semibold tracking-tight tabular-nums">
        {ready ? remaining.toLocaleString("en") : "…"} {remaining === 1 ? "school" : "schools"} remaining
      </p>

      <ListControls universities={universities} shown={active.length} hidden={hiddenCount} />

      {active.length === 0 && (
        <p className="mt-8 rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
          No schools match these filters.
        </p>
      )}

      {grouped ? (
        <>
          {favorites.length > 0 && (
            <Section title="★ Favorites">
              {order(favorites).map((u) => (
                <Row key={u.id} u={u} showCountry />
              ))}
            </Section>
          )}
          {groups.map(([iso3, list]) => (
            <Section key={iso3} title={countryName(iso3)}>
              {list.map((u) => (
                <Row key={u.id} u={u} />
              ))}
            </Section>
          ))}
        </>
      ) : (
        active.length > 0 && (
          <Section title={`By ${sort.label.toLowerCase()}`}>
            {order(active).map((u) => (
              <Row key={u.id} u={u} showCountry metric={metric?.(u)} />
            ))}
          </Section>
        )
      )}

      {hiddenCount > 0 && (
        <section className="mt-12 border-t border-line pt-6">
          <button
            type="button"
            onClick={() => setShowHidden((s) => !s)}
            aria-expanded={showHidden}
            className="flex items-center gap-2 text-sm font-medium text-muted transition hover:text-foreground"
          >
            <svg viewBox="0 0 24 24" className={`size-4 transition ${showHidden ? "rotate-90" : ""}`} aria-hidden>
              <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
            </svg>
            Hidden ({hiddenCount})
          </button>
          {showHidden &&
            hiddenGroups.map(([reason, list]) => (
              <Section key={reason} title={reasonLabel(reason)}>
                {list.map((u) => (
                  <Row key={u.id} u={u} showCountry metric={metric?.(u)} />
                ))}
              </Section>
            ))}
        </section>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-xs font-medium tracking-wider text-muted uppercase">{title}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
        {children}
      </ul>
    </section>
  );
}

function Row({ u, showCountry = false, metric }: { u: University; showCountry?: boolean; metric?: string | null }) {
  const { get } = useChoices();
  const [open, setOpen] = useState(false);
  const choice = get(u.id);
  const hasNotes = choice.notes.trim().length > 0;

  return (
    <li className={choice.ruledOut ? "opacity-70" : undefined}>
      <div className="flex items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4">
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
          <div className="text-sm text-muted">
            {u.city}
            {showCountry && `, ${countryName(u.countryIso3)}`}
            {u.website && (
              <>
                {" · "}
                <a
                  href={u.website}
                  target="_blank"
                  rel="noreferrer"
                  className="underline-offset-2 hover:text-foreground hover:underline"
                >
                  {host(u.website)}
                </a>
              </>
            )}
          </div>
          {metric !== undefined && (
            <div className="mt-1 text-xs font-medium tabular-nums">
              {metric ?? <span className="font-normal text-muted">No data</span>}
            </div>
          )}
          {languageFlag(u.facts) && (
            <div className="mt-1 inline-block rounded bg-[var(--star)]/15 px-1.5 py-0.5 text-xs font-medium">
              Courses mainly in {languageFlag(u.facts)}
            </div>
          )}
          {/* Phones: the ranking columns don't fit, so one compact line instead. */}
          <div className="mt-0.5 flex flex-wrap gap-x-2.5 text-xs tabular-nums sm:hidden">
            {RANKING_SOURCES.map((s) => (
              <span key={s.key} className="whitespace-nowrap">
                <span className="text-muted">{s.label}</span> {formatRank(u.rankings[s.key])}
              </span>
            ))}
          </div>
          {REGIONAL_SOURCES.filter((s) => u.rankings[s.key]).map((s) => (
            <div key={s.key} className="text-xs text-muted tabular-nums">
              {s.label} {formatRank(u.rankings[s.key])}
            </div>
          ))}
        </div>
        <dl className="hidden shrink-0 grid-cols-3 gap-x-4 text-right text-xs tabular-nums sm:grid">
          {RANKING_SOURCES.map((s) => (
            <div key={s.key}>
              <dt className="text-muted">{s.label}</dt>
              <dd>{formatRank(u.rankings[s.key])}</dd>
            </div>
          ))}
        </dl>
        <div className="flex shrink-0 items-center">
          <FavoriteButton id={u.id} />
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            title={hasNotes ? "Details, notes & rule out (has notes)" : "Details, notes & rule out"}
            className={`relative rounded-md p-1.5 transition hover:bg-foreground/5 hover:text-foreground ${open ? "text-foreground" : "text-muted"}`}
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
              <path d="m13.5 6.5 4 4" />
            </svg>
            {hasNotes && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-[var(--star)]" />}
            <span className="sr-only">Details, notes and rule out</span>
          </button>
        </div>
      </div>
      {open && (
        <div className="space-y-3 border-t border-line bg-background/40 px-4 py-3">
          <SchoolFacts website={null} facts={u.facts} />
          <RuleOut id={u.id} />
          <Notes id={u.id} />
        </div>
      )}
    </li>
  );
}
