// Facts stage: distance from each university to the sea and to the nearest
// lake big enough to swim in.
//
// Coast: Natural Earth 1:10m coastline (public domain).
// Lakes: HydroLAKES v1.0 (CC BY 4.0, Messager et al. 2016), every lake and
// reservoir worldwide. "Swimmable" isn't in any dataset, so size stands in for
// it: at least MIN_LAKE_KM2, about the size that has beaches and boating
// (Lake Allatoona near Atlanta is ~48 km²; 2 km² picked up private ponds). Lakes HydroLAKES doesn't name are
// named from Wikidata, looked up near the nearest shore point.
//
// The HydroLAKES shapefile (~1.5 GB unzipped) must be in
// data/raw/cache/files/hydrolakes/: download HydroLAKES_polys_v10_shp.zip
// from https://www.hydrosheds.org/products/hydrolakes and unzip the .shp and
// .dbf there.
//
// Output: data/raw/facts-water.json
//   { [id]: { coastKm, lake: { name, km, areaKm2 } | null } }

import { openSync, readSync, closeSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { RAW, cachedFetch, writeJson } from "./lib.mjs";
import { FILES, download, nearestOnLines, readGeoJson, universities, withBbox, R_EARTH } from "./facts-lib.mjs";

const NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson";
const HL = join(FILES, "hydrolakes", "HydroLAKES_polys_v10");
const MIN_LAKE_KM2 = 10;
/** Lakes farther than this aren't worth naming. */
const MAX_LAKE_KM = 250;

// ---------------------------------------------------------------- coast
const coast = readGeoJson(await download(`${NE}/ne_10m_coastline.geojson`));
const coastLines = [];
for (const f of coast.features) {
  const g = f.geometry;
  for (const p of g.type === "LineString" ? [g.coordinates] : g.coordinates) coastLines.push(withBbox(p));
}

// ---------------------------------------------------------------- lakes
/** dBASE table → array of row objects (only the named fields). */
function readDbf(file, want) {
  const buf = readFileSync(file);
  const n = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  const fields = [];
  for (let off = 32, pos = 1; buf[off] !== 0x0d; off += 32) {
    const name = buf.toString("latin1", off, off + 11).replace(/\0.*$/, "");
    const len = buf[off + 16];
    fields.push({ name, pos, len, type: String.fromCharCode(buf[off + 11]) });
    pos += len;
  }
  const use = fields.filter((f) => want.includes(f.name));
  const rows = new Array(n);
  for (let i = 0; i < n; i++) {
    const base = headerLen + i * recLen;
    const row = {};
    for (const f of use) {
      const raw = buf.toString(f.type === "C" ? "utf8" : "latin1", base + f.pos, base + f.pos + f.len).trim();
      row[f.name] = f.type === "C" ? raw : Number(raw);
    }
    rows[i] = row;
  }
  return rows;
}

const attrs = readDbf(`${HL}.dbf`, ["Hylak_id", "Lake_name", "Lake_area", "Lake_type"]);
console.log(`${attrs.length} HydroLAKES lakes; ${attrs.filter((a) => a.Lake_area >= MIN_LAKE_KM2).length} ≥ ${MIN_LAKE_KM2} km²`);

/** Walk the .shp records in order, reading only polygons of wanted lakes. */
const lakes = [];
{
  const fd = openSync(`${HL}.shp`, "r");
  const size = statSync(`${HL}.shp`).size;
  const head = Buffer.alloc(8);
  let pos = 100;
  let i = 0;
  while (pos < size) {
    readSync(fd, head, 0, 8, pos);
    const len = head.readInt32BE(4) * 2;
    const a = attrs[i];
    if (a.Lake_area >= MIN_LAKE_KM2) {
      const rec = Buffer.alloc(len);
      readSync(fd, rec, 0, len, pos + 8);
      const numParts = rec.readInt32LE(36);
      const numPoints = rec.readInt32LE(40);
      const starts = Array.from({ length: numParts }, (_, k) => rec.readInt32LE(44 + 4 * k));
      const ptBase = 44 + 4 * numParts;
      const rings = starts.map((s, k) => {
        const e = k + 1 < numParts ? starts[k + 1] : numPoints;
        const pts = new Array(e - s);
        for (let j = s; j < e; j++) pts[j - s] = [rec.readDoubleLE(ptBase + 16 * j), rec.readDoubleLE(ptBase + 16 * j + 8)];
        return withBbox(pts);
      });
      lakes.push({ id: a.Hylak_id, name: a.Lake_name || null, area: a.Lake_area, type: a.Lake_type, rings });
    }
    pos += 8 + len;
    i++;
  }
  closeSync(fd);
}
for (const l of lakes) {
  const b = l.rings.map((r) => r.bbox);
  l.bbox = [Math.min(...b.map((x) => x[0])), Math.min(...b.map((x) => x[1])), Math.max(...b.map((x) => x[2])), Math.max(...b.map((x) => x[3]))];
}
console.log(`loaded ${lakes.length} lake polygons`);

function nearestLake(lat, lng) {
  const kx = R_EARTH * Math.cos((lat * Math.PI) / 180) * (Math.PI / 180);
  const ky = R_EARTH * (Math.PI / 180);
  const near = [];
  for (const l of lakes) {
    const [x0, y0, x1, y1] = l.bbox;
    const d = Math.hypot(Math.max(x0 - lng, 0, lng - x1) * kx, Math.max(y0 - lat, 0, lat - y1) * ky);
    if (d <= MAX_LAKE_KM) near.push({ l, d });
  }
  near.sort((a, b) => a.d - b.d);
  let best = null;
  for (const { l, d } of near) {
    if (best && d > best.km) break;
    const r = nearestOnLines(lat, lng, l.rings, best ? best.km : MAX_LAKE_KM);
    if (r.km <= MAX_LAKE_KM && (!best || r.km < best.km)) best = { lake: l, ...r };
  }
  return best;
}

/**
 * A lake's name from Wikidata: the nearest lake or reservoir item to a point
 * on its shore (Wikidata places a lake at its middle, so bigger lakes search wider).
 */
async function wikidataName([lng, lat], areaKm2) {
  const radius = Math.max(3, Math.min(25, Math.sqrt(areaKm2) * 1.5)).toFixed(1);
  const q = `SELECT ?item ?itemLabel ?dist WHERE {
  SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng.toFixed(5)} ${lat.toFixed(5)})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${radius}" . bd:serviceParam wikibase:distance ?dist . }
  VALUES ?cls { wd:Q23397 wd:Q131681 }
  ?item wdt:P31/wdt:P279? ?cls .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,[AUTO_LANGUAGE]" . }
} ORDER BY ?dist LIMIT 1`;
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`;
  const json = await cachedFetch("wikidata-lake", q, url, { delay: 1000, headers: { Accept: "application/sparql-results+json" } });
  const label = json?.results?.bindings?.[0]?.itemLabel?.value;
  return label && !/^Q\d+$/.test(label) ? label : null;
}

const out = {};
const names = new Map();
for (const u of universities()) {
  const coastKm = nearestOnLines(u.lat, u.lng, coastLines).km;
  const near = nearestLake(u.lat, u.lng);
  let lake = null;
  if (near) {
    const l = near.lake;
    if (!l.name && !names.has(l.id)) names.set(l.id, await wikidataName(near.at, l.area));
    lake = { name: l.name ?? names.get(l.id) ?? null, km: Math.round(near.km), areaKm2: Math.round(l.area) };
  }
  out[u.id] = { coastKm: Math.round(coastKm), lake };
}
writeJson(join(RAW, "facts-water.json"), out);

const show = ["emory-university", "university-of-colorado-boulder", "university-of-geneva", "university-of-oxford", "university-of-sydney", "complutense-university-of-madrid", "harvard-university", "university-of-amsterdam"];
for (const id of show) if (out[id]) console.log(id.padEnd(34), JSON.stringify(out[id]));
const vals = Object.values(out);
console.log(`${vals.filter((v) => !v.lake).length} without a lake within ${MAX_LAKE_KM} km; ${vals.filter((v) => v.lake && !v.lake.name).length} unnamed`);
