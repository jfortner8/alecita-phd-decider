/**
 * Screen-space pin clustering and "spider" fan-out, in view coordinates
 * (the SVG's 1600×900 viewBox), so it adapts to whatever zoom is showing.
 */

export type Point = { x: number; y: number };

export type PinGroup<T> = {
  /** Stable while the group's best member stays the same. */
  key: string;
  /** Members, best-ranked first. */
  items: T[];
  /** Where the group is drawn: the mean of its members' positions. */
  x: number;
  y: number;
};

/**
 * Greedy clustering: items are taken best first; each joins the first group
 * whose seed (its best member's position) is within `radius`, else starts a
 * new group. Best-ranked universities therefore anchor the clusters.
 */
export function clusterPins<T>(
  items: T[],
  pos: (item: T) => Point,
  keyOf: (item: T) => string,
  rank: (item: T) => number,
  radius: number,
): PinGroup<T>[] {
  const sorted = [...items].sort((a, b) => rank(a) - rank(b));
  const groups: (PinGroup<T> & { seed: Point; sx: number; sy: number })[] = [];
  for (const item of sorted) {
    const p = pos(item);
    const g = groups.find((g) => Math.hypot(g.seed.x - p.x, g.seed.y - p.y) < radius);
    if (g) {
      g.items.push(item);
      g.sx += p.x;
      g.sy += p.y;
    } else {
      groups.push({ key: keyOf(item), items: [item], seed: p, sx: p.x, sy: p.y, x: 0, y: 0 });
    }
  }
  return groups.map(({ key, items, sx, sy }) => ({
    key,
    items,
    x: sx / items.length,
    y: sy / items.length,
  }));
}

/**
 * Offsets that fan `n` markers out around a point: a circle for a few, an
 * outward spiral for many (as in Leaflet.markercluster). `spacing` is the
 * distance wanted between neighbouring markers.
 */
export function spiderOffsets(n: number, spacing: number): Point[] {
  if (n <= 8) {
    const r = Math.max((spacing * n) / (2 * Math.PI), spacing * 0.9);
    return Array.from({ length: n }, (_, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return { x: r * Math.cos(a), y: r * Math.sin(a) };
    });
  }
  const out: Point[] = [];
  let leg = spacing * 1.1;
  let angle = 0;
  for (let i = 0; i < n; i++) {
    angle += spacing / leg + i * 0.0005;
    out.push({ x: leg * Math.cos(angle), y: leg * Math.sin(angle) });
    leg += (spacing * 0.9) / angle;
  }
  return out;
}

export type Area = { x0: number; y0: number; x1: number; y1: number };

/** A marker's extent around its anchor point (a pin's tip sits at 0, 0). */
export type Extent = { left: number; right: number; top: number; bottom: number };

/**
 * Where to draw a fanned-out cluster so every marker stays inside `area`
 * (the visible part of the map). A spiral/circle around the spot is
 * preferred, nudged inward if it pokes out. When it can't fit at all, the
 * markers go in a grid instead, scaled down if needed (`scale` < 1).
 * Positions are absolute; best-ranked first, as given.
 */
export function fitSpread(
  n: number,
  spot: Point,
  spacing: number,
  extent: Extent,
  area: Area,
): { points: Point[]; scale: number; grid: boolean } {
  const w = area.x1 - area.x0;
  const h = area.y1 - area.y0;

  // Slide a set of points (with their markers' extent at `s`) into the area.
  const place = (pts: Point[], s: number) => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x - extent.left * s);
      maxX = Math.max(maxX, p.x + extent.right * s);
      minY = Math.min(minY, p.y - extent.top * s);
      maxY = Math.max(maxY, p.y + extent.bottom * s);
    }
    if (maxX - minX > w + 0.5 || maxY - minY > h + 0.5) return null;
    const dx = minX < area.x0 ? area.x0 - minX : maxX > area.x1 ? area.x1 - maxX : 0;
    const dy = minY < area.y0 ? area.y0 - minY : maxY > area.y1 ? area.y1 - maxY : 0;
    return pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  };

  const spiral = place(
    spiderOffsets(n, spacing).map((o) => ({ x: spot.x + o.x, y: spot.y + o.y })),
    1,
  );
  if (spiral) return { points: spiral, scale: 1, grid: false };

  // Grid: the largest scale at which some column count fits the area.
  const cellW = (extent.left + extent.right) * 1.15;
  const cellH = (extent.top + extent.bottom) * 1.08;
  let best: { s: number; cols: number } | null = null;
  for (let s = 1; s >= 0.3; s -= 0.02) {
    const maxCols = Math.floor(w / (cellW * s));
    if (maxCols < 1) continue;
    // Fewest columns that still fit in height: keeps the grid compact.
    for (let cols = 1; cols <= Math.min(maxCols, n); cols++) {
      if (Math.ceil(n / cols) * cellH * s <= h) {
        best = { s, cols };
        break;
      }
    }
    if (best) break;
  }
  const s = best?.s ?? 0.3;
  const cols = best?.cols ?? Math.max(1, Math.floor(w / (cellW * s)));
  const rows = Math.ceil(n / cols);
  const gw = cols * cellW * s;
  const gh = rows * cellH * s;
  // Centre the grid on the spot; `place` then pulls it inside the area.
  const left = spot.x - gw / 2;
  const top = spot.y - gh / 2;
  const pts = Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols);
    // The last row is centred when it's short.
    const inRow = r === rows - 1 ? n - r * cols : cols;
    const c = i % cols;
    const rowLeft = left + ((cols - inRow) * cellW * s) / 2;
    return {
      x: rowLeft + (c + 0.5) * cellW * s + ((extent.left - extent.right) * s) / 2,
      y: top + r * cellH * s + extent.top * s + ((cellH - extent.top - extent.bottom) * s) / 2,
    };
  });
  return { points: place(pts, s) ?? pts, scale: s, grid: true };
}
