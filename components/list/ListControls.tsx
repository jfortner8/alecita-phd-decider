"use client";

import { COUNTRY_BY_ISO3 } from "@/data/countries";
import type { University } from "@/data/universities";
import { BASIS_OPTIONS, DEFAULT_VIEW, SORTS, SORT_BY_KEY, isFiltered, setView, useView, type View } from "./listView";

const GROUPS = [...new Set(SORTS.map((s) => s.group))];

const field =
  "h-9 rounded-lg border border-line bg-panel px-2.5 text-sm outline-none transition focus:border-foreground/40";

function Select<K extends keyof View>({
  label,
  name,
  options,
}: {
  label: string;
  name: K;
  options: { value: string; label: string }[];
}) {
  const view = useView();
  const value = String(view[name]);
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-medium tracking-wide text-muted uppercase">{label}</span>
      <select
        value={value}
        onChange={(e) => setView({ [name]: e.target.value } as Partial<View>)}
        className={`${field} ${value ? "border-foreground/30 font-medium" : ""}`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Search, sort and filters above the list. Remembered on this device. */
export function ListControls({
  universities,
  shown,
  hidden,
}: {
  universities: University[];
  shown: number;
  hidden: number;
}) {
  const view = useView();
  const sort = SORT_BY_KEY[view.sort] ?? SORTS[0];
  const countries = [...new Set(universities.map((u) => u.countryIso3))]
    .map((iso3) => ({ value: iso3, label: COUNTRY_BY_ISO3[iso3]?.name ?? iso3 }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const flipLabel = view.dir === sort.dir ? "Reverse order" : "Back to default order";

  return (
    <div className="sticky top-0 z-10 -mx-4 mt-4 border-b border-line bg-background/90 px-4 pt-3 pb-3 backdrop-blur sm:-mx-8 sm:px-8">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-40 flex-1 flex-col gap-1">
          <span className="text-[11px] font-medium tracking-wide text-muted uppercase">Search</span>
          <input
            type="search"
            value={view.search}
            onChange={(e) => setView({ search: e.target.value })}
            placeholder="School, city or country"
            className={field}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-[11px] font-medium tracking-wide text-muted uppercase">Sort by</span>
          <div className="flex gap-1">
            <select
              value={sort.key}
              onChange={(e) => setView({ sort: e.target.value, dir: SORT_BY_KEY[e.target.value].dir })}
              className={`${field} max-w-56`}
            >
              {GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {SORTS.filter((s) => s.group === g).map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setView({ dir: view.dir === "asc" ? "desc" : "asc" })}
              title={flipLabel}
              aria-label={`${flipLabel} (now ${view.dir === "asc" ? "lowest first" : "highest first"})`}
              className={`${field} flex w-9 items-center justify-center px-0 hover:bg-foreground/5`}
            >
              <svg viewBox="0 0 24 24" className={`size-4 transition ${view.dir === "desc" ? "rotate-180" : ""}`} aria-hidden>
                <path d="M12 5v14m-6-6 6 6 6-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </label>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Select label="Country" name="country" options={[{ value: "", label: "All countries" }, ...countries]} />
        <Select
          label="How she'd qualify"
          name="basis"
          options={[{ value: "", label: "Any" }, ...BASIS_OPTIONS.map((b) => ({ value: b.key, label: b.label }))]}
        />
        <Select
          label="Type"
          name="control"
          options={[
            { value: "", label: "Public or private" },
            { value: "public", label: "Public" },
            { value: "private", label: "Private" },
          ]}
        />
        <Select
          label="Setting"
          name="setting"
          options={[
            { value: "", label: "Any setting" },
            { value: "urban", label: "Urban" },
            { value: "suburban", label: "Suburban" },
            { value: "town", label: "Town" },
            { value: "rural", label: "Rural" },
          ]}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={view.englishOrSpanish}
            onChange={(e) => setView({ englishOrSpanish: e.target.checked })}
            className="size-4 accent-[var(--basis-eu)]"
          />
          PhD possible in English or Spanish
        </label>
        <span className="ml-auto text-sm text-muted tabular-nums">
          {isFiltered(view) ? (
            <>
              <span className="font-medium text-foreground">{shown}</span> {shown === 1 ? "school matches" : "schools match"} your filters
              {hidden > 0 && ` · ${hidden} hidden`}
            </>
          ) : (
            <>
              Showing <span className="font-medium text-foreground">{shown}</span> {shown === 1 ? "school" : "schools"}
              {hidden > 0 && ` · ${hidden} hidden`}
            </>
          )}
        </span>
        {(isFiltered(view) || view.sort !== DEFAULT_VIEW.sort || view.dir !== DEFAULT_VIEW.dir) && (
          <button
            type="button"
            onClick={() => setView(DEFAULT_VIEW)}
            className="text-xs font-medium text-[var(--basis-eu)] hover:underline"
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );
}
