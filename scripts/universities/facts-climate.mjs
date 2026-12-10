// Facts stage: basic climate stats per university, from the nearest weather
// station with at least MIN_YEARS of daily records in 2013–2024 (station
// records have gaps; stats are per year of data actually recorded).
//
// Temperatures and rainy days: Meteostat bulk daily data (CC BY-NC 4.0,
// https://meteostat.net). Station rain gauges in Meteostat are often
// incomplete, so yearly rainfall comes from WorldClim 2.1 (1970–2000 normals,
// ~4.5 km grid, free for non-commercial use), and a station's rainy-day count
// is only used when its yearly total agrees with WorldClim's.
// Elevations: Open-Meteo elevation API (Copernicus DEM), used so a campus in a
// valley isn't paired with a mountain-top station.
//
// Output: data/raw/facts-climate.json
//   { [id]: { warmDays, coldDays, hotMonthHigh, coldMonthLow, coldestNight,
//             rainMm, rainyDays, station, stationKm } }

import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fromFile } from "geotiff";
import { join } from "node:path";
import { RAW, cachedFetch, pool, writeJson } from "./lib.mjs";
import { FILES, download, haversine, universities } from "./facts-lib.mjs";

const FROM = "2013-01-01";
const TO = "2024-12-31";
/** Years' worth of daily records a station needs. */
const MIN_YEARS = 5;
const MAX_KM = 60;
/** Fallback search radius when nothing within MAX_KM has a usable record. */
const FALLBACK_KM = 120;
/** A station's yearly rain must be within this share of WorldClim's to trust its rainy days. */
const RAIN_AGREE = 0.3;
/** 100 m of height difference counts like 10 km of distance. */
const KM_PER_M = 0.1;
const WARM_C = 25;
const COLD_C = 5;
const RAINY_MM = 1;

const unis = universities();

// ------------------------------------------------------------ elevations
const elev = {};
for (let i = 0; i < unis.length; i += 100) {
  const batch = unis.slice(i, i + 100);
  const lat = batch.map((u) => u.lat.toFixed(4)).join(",");
  const lng = batch.map((u) => u.lng.toFixed(4)).join(",");
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`;
  const json = await cachedFetch("elevation", url, url, { delay: 12000 });
  batch.forEach((u, k) => (elev[u.id] = json.elevation[k]));
}

// ------------------------------------------------------- WorldClim rain
const wcZip = await download("https://geodata.ucdavis.edu/climate/worldclim/2_1/base/wc2.1_2.5m_prec.zip", "wc2.1_2.5m_prec.zip");
const wcDir = join(FILES, "wc2.1_2.5m_prec");
if (!existsSync(wcDir)) execFileSync("unzip", ["-o", "-q", wcZip, "-d", wcDir]);
const months = [];
for (let m = 1; m <= 12; m++) {
  const img = await (await fromFile(join(wcDir, `wc2.1_2.5m_prec_${String(m).padStart(2, "0")}.tif`))).getImage();
  const [data] = await img.readRasters();
  months.push({ data, w: img.getWidth(), h: img.getHeight(), origin: img.getOrigin(), res: img.getResolution() });
}
/** Yearly rainfall (mm) at a point; a coastal point off the grid uses the nearest land cell. */
function worldclimRain(lat, lng) {
  const { w, h, origin, res } = months[0];
  const cx = Math.floor((lng - origin[0]) / res[0]);
  const cy = Math.floor((lat - origin[1]) / res[1]);
  for (let r = 0; r <= 4; r++) {
    let best = null;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const vals = months.map((m) => m.data[y * w + x]);
        if (vals.some((v) => v < 0 || v > 1e5)) continue; // no data
        const d = dx * dx + dy * dy;
        if (!best || d < best.d) best = { d, mm: vals.reduce((a, b) => a + b, 0) };
      }
    }
    if (best) return best.mm;
  }
  return null;
}

// -------------------------------------------------------------- stations
const stations = JSON.parse(
  gunzipSync(readFileSync(await download("https://bulk.meteostat.net/v2/stations/lite.json.gz", "meteostat-stations.json.gz"))),
).filter((s) => s.inventory?.daily?.start && s.inventory.daily.start <= "2019-12-31" && s.inventory.daily.end >= "2018-01-01");
console.log(`${stations.length} stations with daily data over the period`);

const series = new Map();
/** Daily rows for 2015–2024, keyed by date: [tmin, tmax, prcp] (null = missing). */
async function daily(id) {
  if (series.has(id)) return series.get(id);
  const p = (async () => {
    const file = await download(`https://bulk.meteostat.net/v2/daily/${id}.csv.gz`, `meteostat-${id}.csv.gz`);
    if (!file) return null;
    const rows = [];
    for (const line of gunzipSync(readFileSync(file)).toString("utf8").split("\n")) {
      const c = line.split(",");
      if (c[0] < FROM || c[0] > TO) continue;
      const num = (v) => (v === "" || v === undefined ? null : Number(v));
      rows.push({ date: c[0], tmin: num(c[2]), tmax: num(c[3]), prcp: num(c[4]) });
    }
    return rows;
  })();
  series.set(id, p);
  return p;
}

const years = (rows, f) => rows.filter(f).length / 365.25;
const hasTemp = (r) => r.tmin !== null && r.tmax !== null;
const hasRain = (r) => r.prcp !== null;

function tempStats(rows) {
  const t = rows.filter(hasTemp);
  const scale = 365.25 / t.length; // per year of recorded days
  const byMonth = Array.from({ length: 12 }, () => ({ lo: 0, hi: 0, n: 0 }));
  const yearMin = {};
  const yearN = {};
  for (const r of t) {
    const m = byMonth[Number(r.date.slice(5, 7)) - 1];
    m.lo += r.tmin;
    m.hi += r.tmax;
    m.n++;
    const y = r.date.slice(0, 4);
    yearMin[y] = Math.min(yearMin[y] ?? Infinity, r.tmin);
    yearN[y] = (yearN[y] ?? 0) + 1;
  }
  const minima = Object.keys(yearMin).filter((y) => yearN[y] >= 300).map((y) => yearMin[y]);
  const months = byMonth.filter((m) => m.n);
  return {
    warmDays: Math.round(t.filter((r) => r.tmax >= WARM_C).length * scale),
    coldDays: Math.round(t.filter((r) => r.tmin < COLD_C).length * scale),
    hotMonthHigh: Math.round(Math.max(...months.map((m) => m.hi / m.n))),
    coldMonthLow: Math.round(Math.min(...months.map((m) => m.lo / m.n))),
    coldestNight: minima.length ? Math.round(minima.reduce((a, b) => a + b, 0) / minima.length) : null,
  };
}

function rainStats(rows) {
  const p = rows.filter(hasRain);
  const scale = 365.25 / p.length;
  return {
    rainMm: Math.round((p.reduce((s, r) => s + r.prcp, 0) * scale) / 10) * 10,
    rainyDays: Math.round(p.filter((r) => r.prcp >= RAINY_MM).length * scale),
  };
}

/** Nearby stations, best first (distance plus height difference). */
function candidates(u, maxKm) {
  const e = elev[u.id];
  return stations
    .map((s) => {
      const km = haversine(u.lat, u.lng, s.location.latitude, s.location.longitude);
      const dz = e != null && s.location.elevation != null ? Math.abs(e - s.location.elevation) : 0;
      return { s, km, score: km + dz * KM_PER_M };
    })
    .filter((c) => c.km <= maxKm)
    .sort((a, b) => a.score - b.score)
    .slice(0, 12);
}

const out = {};
let done = 0;
await pool(unis, 6, async (u) => {
  const wcMm = worldclimRain(u.lat, u.lng);
  let temp = null;
  let rain = null;
  for (const maxKm of [MAX_KM, FALLBACK_KM]) {
    for (const c of candidates(u, maxKm)) {
      if (temp && rain) break;
      const rows = await daily(c.s.id);
      if (!rows) continue;
      if (!temp && years(rows, hasTemp) >= MIN_YEARS) temp = { c, stats: tempStats(rows) };
      if (!rain && wcMm && years(rows, hasRain) >= MIN_YEARS) {
        const r = rainStats(rows);
        if (Math.abs(r.rainMm - wcMm) <= wcMm * RAIN_AGREE) rain = r;
      }
    }
    if (temp) break;
  }
  out[u.id] = temp
    ? {
        ...temp.stats,
        rainMm: wcMm === null ? null : Math.round(wcMm / 10) * 10,
        rainyDays: rain?.rainyDays ?? null,
        station: temp.c.s.name?.en ?? temp.c.s.id,
        stationKm: Math.round(temp.c.km),
      }
    : null;
  if (++done % 100 === 0) console.log(`  ${done}/${unis.length}`);
});
writeJson(join(RAW, "facts-climate.json"), out);

const missing = unis.filter((u) => !out[u.id]);
const noRain = unis.filter((u) => out[u.id] && out[u.id].rainyDays === null);
console.log(`no temperature: ${missing.length}`, missing.map((u) => `${u.id} (${u.countryIso3})`).join(", "));
console.log(`no rainy-day count: ${noRain.length}`, noRain.slice(0, 40).map((u) => u.id).join(", "));
for (const id of ["emory-university", "university-of-colorado-boulder", "eth-zurich", "university-of-oxford", "complutense-university-of-madrid", "university-of-sydney", "university-of-oulu"]) {
  if (id in out) console.log(id.padEnd(34), JSON.stringify(out[id]));
}
