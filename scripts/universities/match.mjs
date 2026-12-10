// Stage 1: combine the three rankings into one list of institutions.
//
// Every ranking row from an eligible country is resolved to a ROR record
// (Research Organization Registry, CC0) with ROR's affiliation matcher, and
// rows are merged on the ROR id. ROR also gives us the Wikidata id, website,
// and Wikipedia link used by the later stages.
//
// A university is kept when it is in the top 1,000 of ANY of the rankings.
// Hand fixes go in data/university-overrides.json.
//
// Input:  data/raw/{the-2027.json, arwu-2026.json, usnews-2026.tsv}
// Output: data/raw/matched.json, plus a report on stdout.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COUNTRIES,
  COUNTRY_NAME,
  ROOT,
  RAW,
  cachedFetch,
  iso2Of,
  iso3Of,
  normRank,
  pool,
  rankLow,
  readJson,
  writeJson,
} from "./lib.mjs";

const overrides = readJson(join(ROOT, "data/university-overrides.json"));

// ------------------------------------------------------------ load sources

/**
 * Countries where none of the three rankings ranks anyone, so we also take:
 *   - THE "reporters" (submitted data, not ranked), as rank "reporter"
 *   - QS Latin America & The Caribbean 2027 (data/raw/qs-latam-2027-dom.tsv,
 *     copied from topuniversities.com), as source "qsLatam"
 */
const EXTRA_COUNTRIES = new Set(["DOM"]);

/** @type {{src: "the"|"arwu"|"usnews"|"qsLatam", name: string, iso3: string, rank: string}[]} */
const rows = [];

for (const i of readJson(join(RAW, "the-2027.json")).institutions) {
  const iso3 = iso3Of(i.country);
  const rank =
    normRank(i.results?.[0]?.rank?.display) ?? (EXTRA_COUNTRIES.has(iso3) ? "reporter" : undefined);
  if (rank && iso3) rows.push({ src: "the", name: i.name, iso3, rank });
}
for (const line of readFileSync(join(RAW, "qs-latam-2027-dom.tsv"), "utf8").trim().split("\n").slice(1)) {
  const [rank, , name] = line.split("\t");
  rows.push({ src: "qsLatam", name, iso3: "DOM", rank: normRank(rank) });
}
for (const r of readJson(join(RAW, "arwu-2026.json")).data.rankings) {
  const iso3 = iso3Of(r.region);
  if (iso3) rows.push({ src: "arwu", name: r.univNameEn, iso3, rank: normRank(r.ranking) });
}
for (const line of readFileSync(join(RAW, "usnews-2026.tsv"), "utf8").trim().split("\n").slice(1)) {
  const [rank, country, name] = line.split("\t");
  const iso3 = iso3Of(country);
  // "University of California--Berkeley" -> "University of California, Berkeley"
  if (iso3) rows.push({ src: "usnews", name: name.replace(/--/g, ", "), iso3, rank: normRank(rank) });
}

// Hand-added universities that no ranking lists (overrides.manual: ROR id -> ISO3).
for (const [ror, iso3] of Object.entries(overrides.manual ?? {})) {
  rows.push({ src: "manual", name: ror, iso3, rank: undefined, ror });
}

const count = (src) => rows.filter((r) => r.src === src).length;
console.log(`rows in eligible countries: THE ${count("the")}, ARWU ${count("arwu")}, US News ${count("usnews")}, QS LatAm (DR) ${count("qsLatam")}`);

// --------------------------------------------------------------- ROR match

const rorName = (o) =>
  o.names.find((n) => n.lang === "en" && n.types.includes("label"))?.value ??
  o.names.find((n) => n.types.includes("ror_display")).value;

function pickRor(items, iso3) {
  // ROR files US territories under their own codes (Puerto Rico is "PR").
  const ccs = iso3 === "USA" ? ["US", "PR", "VI"] : [iso2Of(iso3)];
  const inCountry = (it) =>
    it.organization.locations.some((l) => ccs.includes(l.geonames_details.country_code));
  const chosen = items.find((it) => it.chosen && inCountry(it));
  if (chosen) return chosen.organization;
  // Not "chosen": accept a confident, single education match in the right country.
  const good = items.filter(
    (it) => it.score >= 0.9 && inCountry(it) && it.organization.types.includes("education"),
  );
  return good.length === 1 ? good[0].organization : null;
}

/** Variants of a ranking's name that ROR is more likely to recognise. */
function nameVariants(name) {
  const v = [name];
  const clean = name
    .replace(/\s*\([^)]*\)/g, "") // "(NYU)", "(USA)"
    .replace(/\s+[–-]\s+/g, " ") // "University of Texas – Austin"
    .replace(/\bUniversite\b/g, "Université")
    .trim();
  if (clean !== name) v.push(clean);
  return v;
}

async function affiliation(q, iso3) {
  const url = `https://api.ror.org/v2/organizations?affiliation=${encodeURIComponent(q)}`;
  const json = await cachedFetch("ror-affil", q, url, { delay: 160 });
  return json ? pickRor(json.items ?? [], iso3) : null;
}

/** Last resort: ROR's free-text search, restricted to education orgs in the country. */
async function search(q, iso3) {
  const filter = `country.country_code:${iso2Of(iso3)},types:education`;
  const url = `https://api.ror.org/v2/organizations?query=${encodeURIComponent(q)}&filter=${filter}`;
  const json = await cachedFetch("ror-search", `${q}|${filter}`, url, { delay: 160 });
  return json?.items?.[0] ?? null;
}

const rorCache = new Map();
const viaSearch = [];
async function lookupRor(name, iso3) {
  const key = `${name}|${iso3}`;
  if (rorCache.has(key)) return rorCache.get(key);
  let org = null;
  for (const v of nameVariants(name)) {
    org = await affiliation(`${v}, ${COUNTRY_NAME[iso3]}`, iso3);
    if (org) break;
  }
  if (!org) {
    org = await search(nameVariants(name).at(-1), iso3);
    if (org) viaSearch.push(`${name} (${iso3}) -> ${rorName(org)} [${org.id.split("/").pop()}]`);
  }
  rorCache.set(key, org);
  return org;
}

async function getRor(id) {
  const url = `https://api.ror.org/v2/organizations/${id}`;
  return cachedFetch("ror-id", id, url, { delay: 160 });
}

let done = 0;
await pool(rows, 2, async (row) => {
  const key = `${row.src}:${row.name}`;
  if (row.src === "manual") {
    row.org = await getRor(row.ror);
  } else if (key in overrides.ror) {
    const id = overrides.ror[key];
    row.org = id ? await getRor(id) : null;
    row.excluded = !id;
  } else {
    row.org = await lookupRor(row.name, row.iso3);
  }
  if (++done % 200 === 0) console.log(`  matched ${done}/${rows.length}`);
});

// ------------------------------------------------------------------ merge

const byKey = new Map();
const unmatched = [];
const collisions = [];
for (const row of rows) {
  if (row.excluded) continue;
  if (!row.org) {
    unmatched.push(row);
    continue;
  }
  const id = row.org.id.replace("https://ror.org/", "");
  if (overrides.exclude.includes(id)) continue;
  let u = byKey.get(id);
  if (!u) {
    const o = row.org;
    const loc = o.locations[0].geonames_details;
    const link = (t) => o.links.find((l) => l.type === t)?.value;
    u = {
      ror: id,
      qid: o.external_ids.find((e) => e.type === "wikidata")?.preferred ??
        o.external_ids.find((e) => e.type === "wikidata")?.all[0],
      name: overrides.names[id] ?? rorName(o),
      iso3: row.iso3,
      rorCity: loc.name,
      rorRegion: loc.country_subdivision_code,
      rorLat: loc.lat,
      rorLng: loc.lng,
      website: link("website"),
      wikipedia: link("wikipedia"),
      rankings: {},
      sourceNames: {},
    };
    byKey.set(id, u);
  }
  if (row.src === "manual") {
    u.manual = true;
    continue;
  }
  // Two rows of one source on the same ROR id usually means a bad match
  // (e.g. a campus matched to its university system). Keep the better rank.
  if (u.rankings[row.src]) {
    collisions.push(`${row.src}: "${u.sourceNames[row.src]}" and "${row.name}" -> ${u.name} [${id}]`);
  }
  if (!u.rankings[row.src] || rankLow(row.rank) < rankLow(u.rankings[row.src])) {
    u.rankings[row.src] = row.rank;
    u.sourceNames[row.src] = row.name;
  }
}

/**
 * Keep universities ranked within the top TOP_N of any ranking. (A THE band
 * counts by its lower bound, so "1401–1600" is in. ARWU only publishes 1,000;
 * the US News capture goes to 1,500.)
 */
const TOP_N = 1500;
const GLOBAL = ["the", "arwu", "usnews"];
/** Hand-picked "src:name" rows kept whatever their rank (overrides.include). */
const INCLUDE = new Set(overrides.include ?? []);
const keep = (u) =>
  rankLow(u.rankings.the) <= TOP_N ||
  u.rankings.arwu != null ||
  rankLow(u.rankings.usnews) <= TOP_N ||
  (EXTRA_COUNTRIES.has(u.iso3) && (u.rankings.qsLatam != null || u.rankings.the === "reporter")) ||
  Object.entries(u.sourceNames).some(([src, name]) => INCLUDE.has(`${src}:${name}`)) ||
  u.manual;
const kept = [...byKey.values()].filter(keep);
for (const u of kept) {
  // Dominican universities: use the local (Spanish) name with its acronym, as
  // QS writes it, rather than ROR's English translation.
  if (u.sourceNames.qsLatam && !overrides.names[u.ror]) {
    u.name = u.sourceNames.qsLatam.replace(/\s+-\s+([A-Z]+)$/, " ($1)").replace(/\.$/, "");
  }
  // Best global rank; universities with none sort after everything else,
  // ordered by their regional rank.
  const best = Math.min(...GLOBAL.map((s) => rankLow(u.rankings[s])));
  const regional = rankLow(u.rankings.qsLatam);
  u.bestRank = Number.isFinite(best) ? best : 10000 + (Number.isFinite(regional) ? regional : 9999);
}
kept.sort((a, b) => a.bestRank - b.bestRank || a.name.localeCompare(b.name));

writeJson(join(RAW, "matched.json"), kept);

// ----------------------------------------------------------------- report

console.log(`\nmatched by free-text search (${viaSearch.length}) — check these:`);
for (const s of viaSearch) console.log(`  ${s}`);

console.log(`\nsame-source collisions (${collisions.length}) — fix in overrides.ror:`);
for (const c of collisions) console.log(`  ${c}`);

const topUnmatched = unmatched.filter((r) => rankLow(r.rank) <= TOP_N);
console.log(`\nunmatched top-${TOP_N} rows (${topUnmatched.length}) — add to overrides.ror:`);
for (const r of topUnmatched) console.log(`  "${r.src}:${r.name}"  (${r.iso3}, #${r.rank})`);

console.log(`\n${kept.length} universities kept\n`);
const per = Object.fromEntries(COUNTRIES.map((c) => [c.iso3, 0]));
for (const u of kept) per[u.iso3]++;
for (const c of [...COUNTRIES].sort((a, b) => per[b.iso3] - per[a.iso3])) {
  console.log(`  ${c.name.padEnd(20)} ${per[c.iso3]}`);
}
