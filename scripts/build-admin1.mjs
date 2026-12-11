// Builds data/admin1.json: simplified state/province boundaries for the
// countries that show clickable subdivisions on the map.
//
// Source: Natural Earth 1:10m admin-1 states & provinces, with large lakes cut out
// (public domain), so Great Lakes states like Michigan keep their real shape
//   https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces_lakes.geojson
//
// Usage: node scripts/build-admin1.mjs <path-to-ne_10m_admin_1_states_provinces_lakes.geojson>

import { readFileSync, writeFileSync } from "node:fs";
import { merge, quantize } from "topojson-client";
import { topology } from "topojson-server";
import {
  filter,
  filterWeight,
  presimplify,
  quantile,
  simplify,
  sphericalRingArea,
  sphericalTriangleArea,
} from "topojson-simplify";

/** Fraction of points (highest weight first) to keep. */
const KEEP = 0.15;
/** Rings smaller than this (steradians) are dropped: tiny islets. */
const MIN_RING_AREA = 2e-7;

const src = process.argv[2];
if (!src) {
  console.error("Usage: node scripts/build-admin1.mjs <ne_10m_admin_1_states_provinces_lakes.geojson>");
  process.exit(1);
}

/**
 * How each country's Natural Earth admin-1 units are grouped into the
 * subdivisions that have their own government.
 */
const COUNTRIES = {
  USA: (p) => p.name,
  CAN: (p) => p.name,
  AUS: (p) => p.name,
  DEU: (p) => p.name,
  AUT: (p) => p.name,
  CHE: (p) => p.name,
  BEL: (p) => p.region, // provinces → Flemish / Walloon / Brussels regions
  ESP: (p) => p.region, // provinces → autonomous communities
  ITA: (p) => p.region, // provinces → regions
  GBR: (p) => p.geonunit, // councils → England / Scotland / Wales / N. Ireland
};

const DISPLAY_NAMES = {
  "BEL:Flemish": "Flanders",
  "BEL:Walloon": "Wallonia",
  "BEL:Capital Region": "Brussels",
  "ESP:Canary Is.": "Canary Islands",
  "ESP:Valenciana": "Valencia",
  "ESP:Foral de Navarra": "Navarra",
  "ESP:Islas Baleares": "Balearic Islands",
  "ESP:Cataluña": "Catalonia",
  "ESP:País Vasco": "Basque Country",
  "ITA:Sicily": "Sicilia",
  "ITA:Apulia": "Puglia",
};

const fc = JSON.parse(readFileSync(src, "utf8"));
const features = fc.features.filter((f) => f.properties.adm0_a3 in COUNTRIES && f.geometry);

// Build one topology so shared borders merge cleanly, then dissolve groups.
const topo = topology({ units: { type: "FeatureCollection", features } }, 1e6);
const groups = new Map();
topo.objects.units.geometries.forEach((g, i) => {
  const p = features[i].properties;
  const key = `${p.adm0_a3}:${COUNTRIES[p.adm0_a3](p)}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(g);
});

const merged = [...groups.entries()].map(([key, geoms]) => {
  const [iso3, raw] = key.split(/:(.*)/s);
  return {
    type: "Feature",
    id: `${iso3}-${raw}`.replace(/\s+/g, "_"),
    properties: { iso3, name: DISPLAY_NAMES[key] ?? raw },
    geometry: merge(topo, geoms),
  };
});

// Simplify to roughly world-atlas 50m detail, drop tiny islands, quantize.
let out = topology({ states: { type: "FeatureCollection", features: merged } });
out = presimplify(out, sphericalTriangleArea);
out = simplify(out, quantile(out, KEEP));
out = filter(out, filterWeight(out, MIN_RING_AREA, sphericalRingArea));
out = quantize(out, 1e5);

writeFileSync("data/admin1.json", JSON.stringify(out));
const counts = {};
for (const f of merged) counts[f.properties.iso3] = (counts[f.properties.iso3] ?? 0) + 1;
const points = out.arcs.reduce((s, a) => s + a.length, 0);
console.log("Wrote data/admin1.json", { points, ...counts });
