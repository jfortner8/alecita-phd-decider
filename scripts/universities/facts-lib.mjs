// Shared helpers for the "facts" stages (water, climate, setting).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CACHE, ROOT, RAW, readJson, sleep } from "./lib.mjs";

export const FILES = join(CACHE, "files");
mkdirSync(FILES, { recursive: true });

/** Download `url` to the file cache once; returns the local path. */
export async function download(url, name = url.split("/").pop()) {
  const file = join(FILES, name);
  if (existsSync(file)) return file;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": "university-map-data-builder/1.0 (personal, non-commercial)" } });
    if (res.status === 404) return null;
    if (res.ok) {
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      return file;
    }
    if (attempt >= 3) throw new Error(`${url}: HTTP ${res.status}`);
    await sleep(1000 * 2 ** attempt);
  }
}

/** Universities, with ROR's region code (e.g. "CT" for Catalonia) joined in. */
export function universities() {
  const list = readJson(join(ROOT, "data/universities.json"));
  const region = new Map(readJson(join(RAW, "matched.json")).map((m) => [m.ror, m.rorRegion]));
  return list.map((u) => ({ ...u, region: region.get(u.ror) ?? null }));
}

export const R_EARTH = 6371.0088;
const rad = (d) => (d * Math.PI) / 180;

export function haversine(lat1, lng1, lat2, lng2) {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(a));
}

/**
 * Distance (km) from a point to the polylines in `lines` ([[lng, lat], ...][]),
 * using a local flat projection around the point. Accurate to well under 1%
 * at the few-hundred-km range that matters here.
 */
export function distToLines(lat, lng, lines, maxKm = Infinity) {
  return nearestOnLines(lat, lng, lines, maxKm).km;
}

/** Like distToLines, also returning the nearest point ([lng, lat]). */
export function nearestOnLines(lat, lng, lines, maxKm = Infinity) {
  const kx = R_EARTH * Math.cos(rad(lat)) * (Math.PI / 180);
  const ky = R_EARTH * (Math.PI / 180);
  let best = Infinity;
  let at = null;
  for (const line of lines) {
    if (line.bbox) {
      // Cheap reject: bbox distance (degrees → km) already beyond best.
      const [x0, y0, x1, y1] = line.bbox;
      const dx = Math.max(x0 - lng, 0, lng - x1) * kx;
      const dy = Math.max(y0 - lat, 0, lat - y1) * ky;
      if (Math.hypot(dx, dy) > Math.min(best, maxKm)) continue;
    }
    const pts = line.pts ?? line;
    for (let i = 1; i < pts.length; i++) {
      const ax = (pts[i - 1][0] - lng) * kx, ay = (pts[i - 1][1] - lat) * ky;
      const bx = (pts[i][0] - lng) * kx, by = (pts[i][1] - lat) * ky;
      const vx = bx - ax, vy = by - ay;
      const len = vx * vx + vy * vy;
      const t = len ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / len)) : 0;
      const px = ax + t * vx, py = ay + t * vy;
      const d = Math.hypot(px, py);
      if (d < best) {
        best = d;
        at = [lng + px / kx, lat + py / ky];
      }
    }
  }
  return { km: best, at };
}

export const withBbox = (pts) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { pts, bbox: [x0, y0, x1, y1] };
};

export const readGeoJson = (file) => JSON.parse(readFileSync(file, "utf8"));
