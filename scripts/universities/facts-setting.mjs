// Facts stage: is each campus urban, suburban, in a town, or rural, and which
// metro area is it in (or near)?
//
// GHSL (European Commission JRC, CC BY 4.0):
//   - GHS-SMOD 2025, 1 km: the UN-endorsed "Degree of Urbanisation" class of
//     the campus's cell (urban centre / suburban / town / rural)
//   - GHS-POP 2025, 1 km: people per cell, for a town's population
//   - GHS-FUA 2015: Functional Urban Areas, i.e. metro areas (a city plus
//     its commuting zone) with names and populations
//
// Output: data/raw/facts-setting.json
//   { [id]: { kind: "urban"|"suburban"|"town"|"rural",
//             metro: { name, pop, km } | null, townPop } }

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { fromFile } from "geotiff";
import { RAW, pool, writeJson } from "./lib.mjs";
import { FILES, download, universities } from "./facts-lib.mjs";

const GHSL = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL";
const SOURCES = {
  smod: (r, c) =>
    `${GHSL}/GHS_SMOD_GLOBE_R2023A/GHS_SMOD_E2025_GLOBE_R2023A_54009_1000/V2-0/tiles/GHS_SMOD_E2025_GLOBE_R2023A_54009_1000_V2_0_R${r}_C${c}.zip`,
  pop: (r, c) =>
    `${GHSL}/GHS_POP_GLOBE_R2023A/GHS_POP_E2025_GLOBE_R2023A_54009_1000/V1-0/tiles/GHS_POP_E2025_GLOBE_R2023A_54009_1000_V1_0_R${r}_C${c}.zip`,
};
/** Mollweide grid origin (ESRI:54009) and 1 km cells, 1000×1000 per tile. */
const X0 = -18041000;
const Y0 = 9000000;
const CELL = 1000;
const TILE = 1000;
/** A campus outside every metro area names the nearest one within this distance. */
const METRO_SEARCH_KM = 40;

// SMOD classes
const URBAN_CENTRE = 30;
const TOWN = new Set([22, 23]); // dense / semi-dense urban cluster
const SUBURBAN = 21;
const WATER = 10;

/** WGS84 → Mollweide metres (sphere with WGS84's semi-major axis, as ESRI:54009). */
function mollweide(lat, lng) {
  const R = 6378137;
  const phi = (lat * Math.PI) / 180;
  let t = phi;
  for (let i = 0; i < 50; i++) {
    const d = -(2 * t + Math.sin(2 * t) - Math.PI * Math.sin(phi)) / (2 + 2 * Math.cos(2 * t));
    t += d;
    if (Math.abs(d) < 1e-12) break;
  }
  return [((2 * Math.SQRT2) / Math.PI) * R * ((lng * Math.PI) / 180) * Math.cos(t), Math.SQRT2 * R * Math.sin(t)];
}

const tiles = new Map();
/** A tile's raster (Int/Float array, row-major) or null where there's no land. */
async function tile(kind, r, c) {
  const key = `${kind}|${r}|${c}`;
  if (!tiles.has(key)) {
    tiles.set(key, (async () => {
      const zip = await download(SOURCES[kind](r, c), `ghsl-${kind}-R${r}_C${c}.zip`);
      if (!zip) return null;
      const dir = join(FILES, `ghsl-${kind}-R${r}_C${c}`);
      if (!existsSync(dir)) execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
      const tif = readdirSync(dir).find((f) => f.endsWith(".tif"));
      const img = await (await fromFile(join(dir, tif))).getImage();
      const [ox, oy] = img.getOrigin();
      const [data] = await img.readRasters();
      return { data, w: img.getWidth(), h: img.getHeight(), gx0: Math.round((ox - X0) / CELL), gy0: Math.round((Y0 - oy) / CELL) };
    })());
  }
  return tiles.get(key);
}

/** Value at a global cell (gx, gy); tiles are 1000 cells wide, starting at R1/C1. */
async function at(kind, gx, gy) {
  const t = await tile(kind, Math.floor(gy / TILE) + 1, Math.floor(gx / TILE) + 1);
  if (!t) return kind === "smod" ? WATER : 0;
  const x = gx - t.gx0, y = gy - t.gy0;
  if (x < 0 || y < 0 || x >= t.w || y >= t.h) return kind === "smod" ? WATER : 0;
  const v = t.data[y * t.w + x];
  return kind === "pop" ? Math.max(0, v) : v;
}

/** Sum of population over the 4-connected region of cells matching `ok`. */
const regionCache = new Map();
async function region(gx, gy, ok, tag) {
  const seedKey = `${tag}|${gx}|${gy}`;
  if (regionCache.has(seedKey)) return regionCache.get(seedKey);
  const seen = new Set([`${gx},${gy}`]);
  const stack = [[gx, gy]];
  let pop = 0;
  while (stack.length) {
    const [x, y] = stack.pop();
    pop += await at("pop", x, y);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const k = `${nx},${ny}`;
      if (seen.has(k) || !ok(await at("smod", nx, ny))) continue;
      seen.add(k);
      stack.push([nx, ny]);
    }
  }
  // Every cell of the region gives the same answer.
  for (const k of seen) regionCache.set(`${tag}|${k.replace(",", "|")}`, pop);
  return pop;
}

/** Nearest cell within `km` whose class passes `ok`: { gx, gy, km } or null. */
async function nearestCell(gx, gy, km, ok) {
  let best = null;
  for (let dy = -km; dy <= km; dy++) {
    for (let dx = -km; dx <= km; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > km || (best && d >= best.km)) continue;
      if (ok(await at("smod", gx + dx, gy + dy))) best = { gx: gx + dx, gy: gy + dy, km: d };
    }
  }
  return best;
}

// ------------------------------------------------- functional urban areas
const fuaZip = await download(
  `${GHSL}/GHS_FUA_UCDB2015_GLOBE_R2019A/V1-0/GHS_FUA_UCDB2015_GLOBE_R2019A_54009_1K_V1_0.zip`,
  "ghsl-fua.zip",
);
const fuaDir = join(FILES, "fua");
if (!existsSync(fuaDir)) execFileSync("unzip", ["-o", "-q", fuaZip, "-d", fuaDir]);

/** GeoPackage geometry blob → polygons as rings of [x, y] (Mollweide metres). */
function gpkgPolygons(blob) {
  const b = Buffer.from(blob);
  const env = [0, 32, 48, 48, 64][(b[3] >> 1) & 7];
  let o = 8 + env;
  const polys = [];
  const readGeom = () => {
    const le = b[o] === 1;
    o += 1;
    const type = (le ? b.readUInt32LE(o) : b.readUInt32BE(o)) % 1000;
    o += 4;
    const u32 = () => ((o += 4), le ? b.readUInt32LE(o - 4) : b.readUInt32BE(o - 4));
    const f64 = () => ((o += 8), le ? b.readDoubleLE(o - 8) : b.readDoubleBE(o - 8));
    if (type === 3) {
      const rings = [];
      for (let r = u32(); r > 0; r--) {
        const pts = [];
        for (let n = u32(); n > 0; n--) pts.push([f64(), f64()]);
        rings.push(pts);
      }
      polys.push(rings);
    } else if (type === 6) {
      for (let n = u32(); n > 0; n--) readGeom();
    } else throw new Error(`geometry type ${type}`);
  };
  readGeom();
  return polys;
}

const db = new DatabaseSync(join(fuaDir, "GHS_FUA_UCDB2015_GLOBE_R2019A_54009_1K_V1_0.gpkg"), { readOnly: true });
const fuas = db
  .prepare("select geom, eFUA_name as name, FUA_p_2015 as pop from GHS_FUA_UCDB2015_GLOBE_R2019A_54009_1K_V1_0")
  .all()
  .map((r) => {
    const rings = gpkgPolygons(r.geom).flat();
    const xs = rings.flat().map((p) => p[0]);
    const ys = rings.flat().map((p) => p[1]);
    return { name: r.name, pop: r.pop, rings, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
console.log(`${fuas.length} functional urban areas`);

function inside(x, y, rings) {
  let inn = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
    }
  }
  return inn;
}
function edgeKm(x, y, rings) {
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
      const vx = bx - ax, vy = by - ay;
      const len = vx * vx + vy * vy;
      const t = len ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len)) : 0;
      best = Math.min(best, Math.hypot(ax + t * vx - x, ay + t * vy - y));
    }
  }
  return best / 1000;
}
/** The metro area containing (x, y), else the nearest within METRO_SEARCH_KM. */
function metroAt(x, y) {
  const m = METRO_SEARCH_KM * 1000;
  let best = null;
  for (const f of fuas) {
    const [x0, y0, x1, y1] = f.bbox;
    if (x < x0 - m || x > x1 + m || y < y0 - m || y > y1 + m) continue;
    if (inside(x, y, f.rings)) return { f, km: 0 };
    const km = edgeKm(x, y, f.rings);
    if (km <= METRO_SEARCH_KM && (!best || km < best.km)) best = { f, km };
  }
  return best;
}

const out = {};
const unis = universities();
let done = 0;
// One at a time per tile is plenty; the work is local after the first download.
await pool(unis, 1, async (u) => {
  const [x, y] = mollweide(u.lat, u.lng);
  const gx = Math.floor((x - X0) / CELL);
  const gy = Math.floor((Y0 - y) / CELL);

  // The campus cell's class; a campus on a river or lakeshore cell takes its
  // nearest land neighbour's.
  let cls = await at("smod", gx, gy);
  let cx = gx, cy = gy;
  if (cls === WATER || cls < 0) {
    const land = await nearestCell(gx, gy, 3, (v) => v > WATER);
    if (land) {
      cx = land.gx;
      cy = land.gy;
      cls = await at("smod", cx, cy);
    }
  }
  const kind = cls === URBAN_CENTRE ? "urban" : cls === SUBURBAN ? "suburban" : TOWN.has(cls) ? "town" : "rural";

  const metro = metroAt(x, y);
  const townPop = kind === "town" ? await region(cx, cy, (v) => TOWN.has(v), "town") : null;

  out[u.id] = {
    kind,
    metro: metro && { name: metro.f.name, pop: Math.round(metro.f.pop), km: Math.round(metro.km) },
    townPop: townPop && Math.round(townPop),
  };
  if (++done % 100 === 0) console.log(`  ${done}/${unis.length} (${tiles.size} tiles)`);
});
writeJson(join(RAW, "facts-setting.json"), out);

const by = {};
for (const v of Object.values(out)) by[v.kind] = (by[v.kind] ?? 0) + 1;
console.log(by);
for (const id of ["emory-university", "stanford-university", "harvard-university", "university-of-oxford", "eth-zurich", "university-of-colorado-boulder", "cornell-university", "complutense-university-of-madrid", "university-of-st-andrews", "dartmouth-college"]) {
  if (out[id]) console.log(id.padEnd(34), JSON.stringify(out[id]));
}
