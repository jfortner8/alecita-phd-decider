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
