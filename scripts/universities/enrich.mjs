// Stage 2: coordinates, city, and logo candidates from Wikidata.
//
// Coordinates: Wikidata P625 (usually the main campus). If it is missing, or
// lands outside the university's country or far from its ROR city, we fall
// back to the ROR (GeoNames) city centre and report it.
//
// Input:  data/raw/matched.json
// Output: data/raw/enriched.json

import { join } from "node:path";
import { createRequire } from "node:module";
import { geoContains, geoDistance } from "d3-geo";
import { feature } from "topojson-client";
import { COUNTRIES, RAW, cachedFetch, readJson, writeJson } from "./lib.mjs";

const require = createRequire(import.meta.url);
const world = require("world-atlas/countries-50m.json");
const shapes = feature(world, world.objects.countries).features;
const shapeOf = Object.fromEntries(
  COUNTRIES.map((c) => [c.iso3, shapes.find((f) => f.id === c.id)]),
);

/** Max distance (km) between the Wikidata point and the ROR city centre. */
const MAX_KM = 80;
const EARTH_KM = 6371;

const unis = readJson(join(RAW, "matched.json"));
const qids = [...new Set(unis.map((u) => u.qid).filter(Boolean))];

// ------------------------------------------------------------------ SPARQL

const wd = {};
for (let i = 0; i < qids.length; i += 150) {
  const chunk = qids.slice(i, i + 150);
  const query = `
    SELECT ?item ?coord ?logo ?seal ?article WHERE {
      VALUES ?item { ${chunk.map((q) => `wd:${q}`).join(" ")} }
      OPTIONAL { ?item wdt:P625 ?coord }
      OPTIONAL { ?item wdt:P154 ?logo }
      OPTIONAL { ?item wdt:P158 ?seal }
      OPTIONAL { ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> }
    }`;
  const url = "https://query.wikidata.org/sparql?format=json";
  const json = await cachedFetch("sparql", query, url, {
    method: "POST",
    body: new URLSearchParams({ query }),
    headers: { Accept: "application/sparql-results+json" },
    delay: 1000,
  });
  for (const b of json.results.bindings) {
    const q = b.item.value.split("/").pop();
    const e = (wd[q] ??= { coords: [], logos: [], seals: [] });
    if (b.coord) {
      const [lng, lat] = b.coord.value.match(/-?[\d.]+/g).map(Number);
      if (!e.coords.some((c) => c[0] === lng && c[1] === lat)) e.coords.push([lng, lat]);
    }
    const file = (v) => decodeURIComponent(v.split("/").pop());
    if (b.logo && !e.logos.includes(file(b.logo.value))) e.logos.push(file(b.logo.value));
    if (b.seal && !e.seals.includes(file(b.seal.value))) e.seals.push(file(b.seal.value));
    if (b.article) e.article = decodeURIComponent(b.article.value.split("/wiki/").pop());
  }
  console.log(`  wikidata ${Math.min(i + 150, qids.length)}/${qids.length}`);
}

// ------------------------------------------------------------ coordinates

/** True if any point ~15 km around `p` is inside `shape`. */
function nearOutline(shape, [lng, lat]) {
  const d = 15 / 111; // degrees of latitude
  const dx = d / Math.cos((lat * Math.PI) / 180);
  for (const [ox, oy] of [[dx, 0], [-dx, 0], [0, d], [0, -d], [dx, d], [-dx, d], [dx, -d], [-dx, -d]]) {
    if (geoContains(shape, [lng + ox, lat + oy])) return true;
  }
  return false;
}

const REGION_SUFFIX = new Set(["USA", "CAN", "AUS"]);
const flagged = [];

for (const u of unis) {
  const e = wd[u.qid] ?? { coords: [], logos: [], seals: [] };
  const city = [u.rorLng, u.rorLat];
  const shape = shapeOf[u.iso3];
  // The ROR city is already known to be in the right country, so "near the
  // city" is the test. (A point-in-outline test wrongly rejects coastal
  // campuses, since the 1:50m outlines are simplified.)
  const ok = (p) => geoDistance(p, city) * EARTH_KM <= MAX_KM;
  // Of several Wikidata points, take the valid one nearest the ROR city.
  const best = e.coords
    .filter(ok)
    .sort((a, b) => geoDistance(a, city) - geoDistance(b, city))[0];
  if (best) {
    [u.lng, u.lat] = best;
    u.coordSource = "wikidata";
  } else {
    [u.lng, u.lat] = city;
    u.coordSource = "ror-city";
    flagged.push(`${u.name} (${u.iso3}): ${e.coords.length ? "wikidata point rejected" : "no wikidata point"}`);
  }
  // Far outside the outline means a wrong point, not just a simplified coast.
  if (shape && !geoContains(shape, [u.lng, u.lat]) && !nearOutline(shape, [u.lng, u.lat])) {
    flagged.push(`${u.name} (${u.iso3}): point well outside country outline`);
  }

  const region = REGION_SUFFIX.has(u.iso3) && u.rorRegion ? u.rorRegion.split("-").pop() : null;
  u.city = region ? `${u.rorCity}, ${region}` : u.rorCity;
  u.logoFiles = [...e.logos, ...e.seals];
  u.article = e.article ?? (u.wikipedia ? decodeURIComponent(u.wikipedia.split("/wiki/").pop()) : undefined);
}

writeJson(join(RAW, "enriched.json"), unis);

const n = (f) => unis.filter(f).length;
console.log(`\ncoords: ${n((u) => u.coordSource === "wikidata")} wikidata, ${n((u) => u.coordSource === "ror-city")} city fallback`);
console.log(`logo candidates on Commons: ${n((u) => u.logoFiles.length)} / ${unis.length}`);
console.log(`\nflagged (${flagged.length}):`);
for (const f of flagged) console.log(`  ${f}`);
