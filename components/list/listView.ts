"use client";

import { useSyncExternalStore } from "react";
import { BASIS_INFO, COUNTRY_BY_ISO3, type Basis } from "@/data/countries";
import type { Rank, University } from "@/data/universities";
import { formatPop, km, lakeName } from "@/components/choices/SchoolFacts";

/** A rank's position for sorting: exact rank, or a band's lower bound. Null when not ranked. */
function rankValue(r: Rank | undefined) {
  const m = r?.match(/^(\d+)/);
  return m ? Number(m[1]) : null;
}

type Sort = {
  key: string;
  label: string;
  group: string;
  /** The number to sort by; null sends the school to the bottom (alphabetical). */
  value: (u: University) => number | null;
  /** Which way is first by default. */
  dir: "asc" | "desc";
  /** Shown on each row while sorting by it (rankings already have their own columns). */
  show?: (u: University) => string | null;
};

const f = (u: University) => u.facts;
const c = (u: University) => u.facts?.climate ?? null;
const deg = (n: number) => `${n}°C`;

export const SORTS: Sort[] = [
  { key: "country", label: "Country, best rank first", group: "Rankings", value: (u) => u.bestRank, dir: "asc" },
  { key: "best", label: "Best rank on any list", group: "Rankings", value: (u) => u.bestRank, dir: "asc" },
  { key: "the", label: "THE", group: "Rankings", value: (u) => rankValue(u.rankings.the), dir: "asc" },
  { key: "arwu", label: "ARWU", group: "Rankings", value: (u) => rankValue(u.rankings.arwu), dir: "asc" },
  { key: "usnews", label: "US News", group: "Rankings", value: (u) => rankValue(u.rankings.usnews), dir: "asc" },
  {
    key: "qsLatam",
    label: "QS Latin America",
    group: "Rankings",
    value: (u) => rankValue(u.rankings.qsLatam),
    dir: "asc",
    show: (u) => (u.rankings.qsLatam ? `QS Latin America ${u.rankings.qsLatam}` : null),
  },
  { key: "name", label: "Name", group: "School", value: () => 0, dir: "asc" },
  {
    key: "students",
    label: "Students",
    group: "School",
    value: (u) => f(u)?.students ?? null,
    dir: "desc",
    show: (u) => (f(u)?.students ? `${f(u)!.students!.toLocaleString("en")} students` : null),
  },
  {
    key: "metro",
    label: "Metro population",
    group: "Place",
    value: (u) => f(u)?.setting?.metro?.pop ?? null,
    dir: "desc",
    show: (u) => {
      const m = f(u)?.setting?.metro;
      return m ? `${m.name} metro ${formatPop(m.pop)}${m.km ? `, ${m.km} km away` : ""}` : null;
    },
  },
  {
    key: "coast",
    label: "Distance to coast",
    group: "Place",
    value: (u) => f(u)?.coastKm ?? null,
    dir: "asc",
    show: (u) => (f(u) ? `Coast ${km(f(u)!.coastKm)}` : null),
  },
  {
    key: "lake",
    label: "Distance to a lake",
    group: "Place",
    value: (u) => f(u)?.lake?.km ?? null,
    dir: "asc",
    show: (u) => {
      const l = f(u)?.lake;
      return l ? `${lakeName(l)} ${km(l.km)}` : null;
    },
  },
  {
    key: "warm",
    label: "Warm days (25°C+)",
    group: "Weather",
    value: (u) => c(u)?.warmDays ?? null,
    dir: "desc",
    show: (u) => (c(u) ? `${c(u)!.warmDays} warm days` : null),
  },
  {
    key: "cold",
    label: "Cold days (under 5°C)",
    group: "Weather",
    value: (u) => c(u)?.coldDays ?? null,
    dir: "asc",
    show: (u) => (c(u) ? `${c(u)!.coldDays} cold days` : null),
  },
  {
    key: "hot",
    label: "Hottest month's high",
    group: "Weather",
    value: (u) => c(u)?.hotMonthHigh ?? null,
    dir: "desc",
    show: (u) => (c(u) ? `Summer highs ${deg(c(u)!.hotMonthHigh)}` : null),
  },
  {
    key: "coldLow",
    label: "Coldest month's low",
    group: "Weather",
    value: (u) => c(u)?.coldMonthLow ?? null,
    dir: "desc",
    show: (u) => (c(u) ? `Winter lows ${deg(c(u)!.coldMonthLow)}` : null),
  },
  {
    key: "coldestNight",
    label: "Coldest night",
    group: "Weather",
    value: (u) => c(u)?.coldestNight ?? null,
    dir: "desc",
    show: (u) => (c(u)?.coldestNight != null ? `Coldest night ${deg(c(u)!.coldestNight!)}` : null),
  },
  {
    key: "rain",
    label: "Rain per year",
    group: "Weather",
    value: (u) => c(u)?.rainMm ?? null,
    dir: "asc",
    show: (u) => (c(u)?.rainMm != null ? `${c(u)!.rainMm!.toLocaleString("en")} mm rain` : null),
  },
  {
    key: "rainyDays",
    label: "Rainy days",
    group: "Weather",
    value: (u) => c(u)?.rainyDays ?? null,
    dir: "asc",
    show: (u) => (c(u)?.rainyDays != null ? `${c(u)!.rainyDays} rainy days` : null),
  },
];

export const SORT_BY_KEY = Object.fromEntries(SORTS.map((s) => [s.key, s]));

/**
 * Sorts by `key`; schools with no value for it go last, alphabetically,
 * whichever way the sort runs. Ties go to the better-ranked school.
 */
export function sortUniversities(list: University[], key: string, dir: "asc" | "desc") {
  const s = SORT_BY_KEY[key] ?? SORTS[0];
  const sign = dir === "asc" ? 1 : -1;
  const byName = (a: University, b: University) => a.name.localeCompare(b.name);
  return [...list].sort((a, b) => {
    if (s.key === "name") return sign * byName(a, b);
    const va = s.value(a);
    const vb = s.value(b);
    if (va === null || vb === null) return va === vb ? byName(a, b) : va === null ? 1 : -1;
    return sign * (va - vb) || a.bestRank - b.bestRank || byName(a, b);
  });
}

// ------------------------------------------------------------------ filters

export type View = {
  sort: string;
  dir: "asc" | "desc";
  search: string;
  country: string;
  basis: "" | Basis;
  control: "" | "public" | "private";
  setting: "" | "urban" | "suburban" | "town" | "rural";
  /** Only schools where her PhD could be in English or Spanish. */
  englishOrSpanish: boolean;
};

export const DEFAULT_VIEW: View = {
  sort: "country",
  dir: "asc",
  search: "",
  country: "",
  basis: "",
  control: "",
  setting: "",
  englishOrSpanish: false,
};

export const BASIS_OPTIONS = Object.entries(BASIS_INFO).map(([key, v]) => ({ key: key as Basis, label: v.label }));

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Taught in English or Spanish, or her PhD could be in English there (in some departments at least). */
function phdInEnglishOrSpanish(u: University) {
  const f = u.facts;
  if (!f) return true;
  if (f.languages.every((l) => l === "English" || l === "Spanish")) return true;
  return f.phdLanguage?.verdict === "english" || f.phdLanguage?.verdict === "depends";
}

export function matches(u: University, v: View) {
  if (v.country && u.countryIso3 !== v.country) return false;
  if (v.basis && COUNTRY_BY_ISO3[u.countryIso3]?.basis !== v.basis) return false;
  if (v.control && u.facts?.control !== v.control) return false;
  if (v.setting && u.facts?.setting?.kind !== v.setting) return false;
  if (v.englishOrSpanish && !phdInEnglishOrSpanish(u)) return false;
  if (v.search.trim()) {
    const q = fold(v.search.trim());
    const hay = fold(`${u.name} ${u.city} ${COUNTRY_BY_ISO3[u.countryIso3]?.name ?? ""}`);
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

export const isFiltered = (v: View) =>
  !!(v.search.trim() || v.country || v.basis || v.control || v.setting || v.englishOrSpanish);

// ------------------------------------------------- remembered between visits

const KEY = "list-view-v1";
let view: View = DEFAULT_VIEW;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved && typeof saved === "object") view = { ...DEFAULT_VIEW, ...saved, search: "" };
    if (!SORT_BY_KEY[view.sort]) view = { ...view, sort: DEFAULT_VIEW.sort };
  } catch {}
}

export function setView(patch: Partial<View>) {
  view = { ...view, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(view));
  } catch {}
  for (const l of listeners) l();
}

export function useView() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => (load(), view),
    () => DEFAULT_VIEW,
  );
}
