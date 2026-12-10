// Facts stage: total enrollment and public vs private, from Wikidata (CC0).
//
// Enrollment: "students count" (P2196), the most recent value.
// Public/private: from what the university is an "instance of" (P31) or its
// "legal form" (P1454), e.g. "public research university", "private
// not-for-profit educational institution". Where Wikidata doesn't say, a
// country where universities are public by law (or with very few exceptions,
// which Wikidata does label) defaults to public; elsewhere it's left blank.
//
// Output: data/raw/facts-wikidata.json
//   { [id]: { students, studentsYear, control: "public"|"private"|null } }

import { join } from "node:path";
import { RAW, cachedFetch, writeJson } from "./lib.mjs";
import { universities } from "./facts-lib.mjs";

/** Universities here are public unless Wikidata says otherwise. */
const PUBLIC_BY_DEFAULT = new Set([
  "FRA", "DEU", "AUT", "CHE", "NLD", "BEL", "DNK", "SWE", "NOR", "FIN", "ISL", "IRL", "GBR",
  "GRC", "CZE", "SVK", "SVN", "HRV", "HUN", "EST", "LVA", "LTU", "LUX", "MLT", "BGR", "LIE",
  "AUS", "NZL", "CAN", "ITA", "POL", "ROU", "PRT", "CYP",
]);

/** Hand answers where Wikidata says nothing usable. */
const CONTROL = {
  "cornell-university": "private",
  "australian-catholic-university": "public",
  "mayo-clinic": "private",
  "albert-einstein-college-of-medicine": "private",
  "vita-salute-san-raffaele-university": "private",
  "humanitas-university": "private",
  "egas-moniz-cooperativa-de-ensino-superior-crl": "private",
  "university-of-pittsburgh": "public",
  "university-of-california-santa-cruz": "public",
  "university-of-georgia": "public",
  "indiana-university-indianapolis": "public",
  "university-of-tennessee-health-science-center": "public",
  "augusta-university": "public",
  "university-of-puerto-rico-medical-sciences-campus": "public",
  "university-of-the-basque-country": "public",
  "polytechnic-university-of-catalonia": "public",
  "open-university-of-catalonia": "public",
};

const sparql = async (q) => {
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`;
  const json = await cachedFetch("wikidata-facts", q, url, {
    delay: 2000,
    headers: { Accept: "application/sparql-results+json" },
  });
  return json?.results?.bindings ?? [];
};

const unis = universities().filter((u) => u.wikidata);
const byQid = new Map(unis.map((u) => [u.wikidata, u]));
const students = {};
const kinds = {};

for (let i = 0; i < unis.length; i += 150) {
  const values = unis.slice(i, i + 150).map((u) => `wd:${u.wikidata}`).join(" ");
  // Students, with the year of each figure.
  for (const b of await sparql(`SELECT ?u ?n ?t WHERE {
  VALUES ?u { ${values} }
  ?u p:P2196 ?st . ?st ps:P2196 ?n . FILTER(?st NOT IN (wikibase:DeprecatedRank))
  OPTIONAL { ?st pq:P585 ?t }
}`)) {
    const qid = b.u.value.split("/").pop();
    const n = Math.round(Number(b.n.value));
    const year = b.t ? Number(b.t.value.slice(0, 4)) : 0;
    const cur = students[qid];
    if (n > 0 && (!cur || year > cur.year || (year === cur.year && n > cur.n))) students[qid] = { n, year };
  }
  // English labels of its classes and legal forms.
  for (const b of await sparql(`SELECT ?u ?label WHERE {
  VALUES ?u { ${values} }
  { ?u wdt:P31 ?c } UNION { ?u wdt:P1454 ?c }
  ?c rdfs:label ?label . FILTER(LANG(?label) = "en")
}`)) {
    const qid = b.u.value.split("/").pop();
    (kinds[qid] ??= []).push(b.label.value.toLowerCase());
  }
  console.log(`  ${Math.min(i + 150, unis.length)}/${unis.length}`);
}

function control(u) {
  if (CONTROL[u.id]) return CONTROL[u.id];
  // Every Dominican university on the list is private except the UASD,
  // which Wikidata labels public.
  if (u.countryIso3 === "DOM" && !kinds[u.wikidata]?.some((l) => /public/.test(l))) return "private";
  const labels = kinds[u.wikidata] ?? [];
  const priv = labels.some((l) => /\bprivate\b|for-profit|catholic university|pontifical/.test(l));
  const pub = labels.some((l) => /\bpublic\b|\bstate university\b|\bnational university\b|land-grant|federal university/.test(l));
  if (priv && !pub) return "private";
  if (pub && !priv) return "public";
  if (pub && priv) return null; // conflicting; leave it blank
  return PUBLIC_BY_DEFAULT.has(u.countryIso3) ? "public" : null;
}

const out = {};
for (const u of universities()) {
  const s = u.wikidata ? students[u.wikidata] : null;
  out[u.id] = {
    students: s?.n ?? null,
    studentsYear: s?.year || null,
    control: control(u),
  };
}
writeJson(join(RAW, "facts-wikidata.json"), out);

const vals = Object.values(out);
console.log(`students: ${vals.filter((v) => v.students).length}/${vals.length}`);
console.log(`public ${vals.filter((v) => v.control === "public").length}, private ${vals.filter((v) => v.control === "private").length}, unknown ${vals.filter((v) => !v.control).length}`);
for (const id of ["harvard-university", "emory-university", "georgia-institute-of-technology", "university-of-oxford", "bocconi-university", "university-of-navarra", "complutense-university-of-madrid", "pontificia-universidad-catolica-madre-y-maestra-pucmm", "eth-zurich"]) {
  console.log(id.padEnd(40), JSON.stringify(out[id]), (kinds[byQid.get(universities().find((u) => u.id === id)?.wikidata)?.wikidata] ?? []).slice(0, 4).join("; "));
}
const unknown = universities().filter((u) => !out[u.id].control);
console.log("unknown by country:", JSON.stringify(unknown.reduce((m, u) => ((m[u.countryIso3] = (m[u.countryIso3] ?? 0) + 1), m), {})));
