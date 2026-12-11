import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import {
  geoCentroid,
  geoConicConformal,
  geoConicEqualArea,
  geoContains,
  geoPath,
  geoTransform,
  type GeoProjection,
  type GeoStreamWrapper,
} from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import worldTopo from "world-atlas/countries-50m.json";
import admin1Topo from "@/data/admin1.json";
import { BASIS_INFO, COUNTRIES, type Basis, type Region } from "@/data/countries";
import { UNIVERSITIES, type Rankings, type UniversityFacts } from "@/data/universities";
import {
  classifyPart,
  EXTRA_FEATURES,
  INSET_ORDER,
  SKIP_FEATURE_NAMES,
} from "@/lib/territories";

export const VIEW_W = 1600;
export const VIEW_H = 900;

export type Box = { x: number; y: number; w: number; h: number };
type Bounds = [[number, number], [number, number]];

export type MapInset = {
  name: string;
  /** Path in view coordinates, drawn inside `box` with the inset's own projection. */
  d: string;
  box: Box;
  /** Bounds of `d` (view coordinates), used to zoom the inset to fill the map. */
  bounds: Bounds;
  uniCount: number;
};

export type MapState = {
  id: string;
  name: string;
  /** Path in overview coordinates (same projection as its country). */
  d: string;
  bounds: Bounds;
  centroid: [number, number];
  /** Set for states shown in an inset box in the country view (e.g. Alaska, Hawaii). */
  inset: string | null;
  uniCount: number;
};

export type MapCountry = {
  id: string;
  iso3: string;
  name: string;
  region: Region;
  basis: Basis;
  basisLabel: string;
  /** Why Alecita can study here (addressed to her). */
  studyNote: string;
  /** Why John can work here (third person). */
  workNote: string;
  /** Mainland path in overview coordinates. */
  d: string;
  /** Parts shown only in the overview (e.g. Alaska), hidden when zoomed. */
  dOverviewOnly: string | null;
  /** Bounds of the mainland path in overview coordinates. */
  bounds: Bounds;
  centroid: [number, number];
  /** Where the mainland should fit when this country is zoomed (view coordinates). */
  zoomArea: Box;
  /** Territory boxes drawn when zoomed (view coordinates). */
  insets: MapInset[];
  /** States/provinces with their own government; empty if not subdivided. */
  states: MapState[];
  uniCount: number;
};

export type MapPin = {
  universityId: string;
  name: string;
  city: string;
  logo: string;
  rankings: Rankings;
  bestRank: number;
  website: string | null;
  facts: UniversityFacts | null;
  countryIso3: string;
  stateId: string | null;
  /** Overview coordinates: transformed with the zoom. */
  x: number;
  y: number;
  /** View coordinates inside an inset box, used in the country and inset views. */
  inset: { x: number; y: number } | null;
  /** Name of the inset box this pin sits in (e.g. "Hawaii"). */
  insetName: string | null;
};

export type MapRegion = {
  key: Region;
  label: string;
  /** The region's panel in the overview (view coordinates). */
  box: Box;
  /** Bounds of everything drawn in the panel, for fitting the region view. */
  bounds: Bounds;
};

export type MapData = { countries: MapCountry[]; pins: MapPin[]; regions: MapRegion[] };

/**
 * The overview is three equal panels side by side, one per region. Each
 * opens on its own (zoomed, draggable) before you pick a country.
 */
const CARD = { y: 40, h: 700, w: 512, gap: 32 };
const cardBox = (i: number): Box => ({ x: i * (CARD.w + CARD.gap), y: CARD.y, w: CARD.w, h: CARD.h });
/** Room inside a panel for its label (top) and a margin elsewhere. */
const inner = (b: Box, top = 64, pad = 22): Bounds => [
  [b.x + pad, b.y + top],
  [b.x + b.w - pad, b.y + b.h - pad],
];

export const REGION_CARDS: { key: Region; label: string; box: Box }[] = [
  { key: "americas", label: "North America", box: cardBox(0) },
  { key: "europe", label: "Europe", box: cardBox(1) },
  { key: "oceania", label: "Oceania", box: cardBox(2) },
];
const card = (key: Region) => REGION_CARDS.find((r) => r.key === key)!.box;

/**
 * Floating "islands" inside each panel. Countries that touch share a group
 * (and so a projection and scale); countries that touch nothing float on
 * their own and can be drawn larger than true scale.
 */
const LAYOUT: { iso3: string[]; slot: Bounds; projection: () => GeoProjection }[] = [
  {
    iso3: ["USA", "CAN"],
    slot: (() => {
      // Room on the right for Puerto Rico, drawn enlarged off Florida.
      const [[x0, y0], [x1]] = inner(card("americas"));
      return [[x0, y0], [x1 - 40, y0 + 430]];
    })(),
    projection: () => geoConicEqualArea().parallels([25, 60]).rotate([100, 0]),
  },
  {
    iso3: ["DOM"],
    slot: (() => {
      const b = card("americas");
      return [[b.x + b.w - 200, b.y + b.h - 150], [b.x + b.w - 70, b.y + b.h - 40]];
    })(),
    projection: () => geoConicConformal().parallels([17, 21]).rotate([70, 0]),
  },
  {
    iso3: COUNTRIES.filter((c) => c.region === "europe").map((c) => c.iso3),
    slot: inner(card("europe")),
    projection: () => geoConicConformal().parallels([40, 65]).rotate([-10, 0]),
  },
  {
    // Together, so they keep their true size and position relative to each other.
    iso3: ["AUS", "NZL"],
    slot: inner(card("oceania")),
    projection: () => geoConicEqualArea().parallels([-18, -40]).rotate([-148, 0]),
  },
];

const INSET_COLUMN = { x: 1300, w: 270, top: 80, bottom: 870, gap: 14 };
// Leave room at the top for the country header + info panel.
const ZOOM_TOP = 230;
const ZOOM_BOTTOM = 870;

function multi(polys: Position[][][]): Feature<MultiPolygon> {
  return { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: polys } };
}

function polygonsOf(f: Feature): Position[][][] {
  const g = f.geometry;
  if (g.type === "Polygon") return [(g as Polygon).coordinates];
  if (g.type === "MultiPolygon") return (g as MultiPolygon).coordinates;
  return [];
}

type CountryParts = {
  main: Position[][][];
  overviewOnly: Position[][][];
  /** Overview-only parts drawn enlarged around their shared centre. */
  overviewScaled: {
    scale: number;
    /** Grouped by inset, each with an extra scale around its own centre. */
    groups: Map<string, { polys: Position[][][]; extra: number }>;
  };
  insets: Map<string, Position[][][]>;
};

function splitCountries(): Map<string, CountryParts> {
  const topo = worldTopo as unknown as Topology<{ countries: GeometryCollection }>;
  const fc = feature(topo, topo.objects.countries) as FeatureCollection;
  const iso3ById = new Map(COUNTRIES.map((c) => [c.id, c.iso3]));
  const parts = new Map<string, CountryParts>(
    COUNTRIES.map((c) => [
      c.iso3,
      {
        main: [],
        overviewOnly: [],
        overviewScaled: { scale: 1, groups: new Map() },
        insets: new Map(),
      },
    ]),
  );

  for (const f of fc.features) {
    const id = String(f.id);
    const name = (f.properties as { name?: string } | null)?.name ?? "";
    if (SKIP_FEATURE_NAMES.has(name)) continue;
    const iso3 = iso3ById.get(id) ?? EXTRA_FEATURES[id];
    if (!iso3) continue;
    const target = parts.get(iso3)!;
    for (const poly of polygonsOf(f)) {
      const c = geoCentroid({ type: "Polygon", coordinates: poly }) as [number, number];
      const role = classifyPart(iso3, id, c);
      if (role.kind === "main") target.main.push(poly);
      else if (role.kind === "inset") {
        if (role.inOverview && role.overviewScale) {
          const groups = target.overviewScaled.groups;
          const g = groups.get(role.inset) ?? { polys: [], extra: role.overviewExtraScale ?? 1 };
          g.polys.push(poly);
          groups.set(role.inset, g);
          target.overviewScaled.scale = role.overviewScale;
        } else if (role.inOverview) target.overviewOnly.push(poly);
        const list = target.insets.get(role.inset) ?? [];
        list.push(poly);
        target.insets.set(role.inset, list);
      }
    }
  }
  return parts;
}

function insetProjection(f: Feature, box: Box): GeoProjection {
  const [lon, lat] = geoCentroid(f);
  return geoConicEqualArea()
    .rotate([-lon, 0])
    .parallels([lat - 4, lat + 4])
    .fitExtent(
      [
        [box.x + 14, box.y + 30],
        [box.x + box.w - 14, box.y + box.h - 12],
      ],
      f,
    );
}

/** Overview-only parts, with tiny ones enlarged around their shared projected centre. */
function overviewOnlyPath(p: CountryParts, projection: GeoProjection): string | null {
  const out: string[] = [];
  if (p.overviewOnly.length) out.push(geoPath(projection).digits(2)(multi(p.overviewOnly)) ?? "");
  const { groups, scale } = p.overviewScaled;
  if (groups.size) {
    const plain = geoPath(projection);
    // Scale every group around the shared centre, then each group around its own.
    const [cx, cy] = plain.centroid(multi([...groups.values()].flatMap((g) => g.polys)));
    for (const { polys, extra } of groups.values()) {
      const f = multi(polys);
      const [gx, gy] = plain.centroid(f);
      const nx = cx + (gx - cx) * scale;
      const ny = cy + (gy - cy) * scale;
      const k = scale * extra;
      const enlarge = geoTransform({
        point(x, y) {
          this.stream.point(nx + (x - gx) * k, ny + (y - gy) * k);
        },
      });
      const scaled: GeoStreamWrapper = {
        stream: (s) => projection.stream(enlarge.stream(s)),
      };
      out.push(geoPath(scaled).digits(2)(f) ?? "");
    }
  }
  return out.length ? out.join("") : null;
}

/** Raw (unprojected) state features by country, from data/admin1.json. */
const stateFeatures: Map<string, Feature[]> = (() => {
  const topo = admin1Topo as unknown as Topology<{ states: GeometryCollection }>;
  const fc = feature(topo, topo.objects.states) as FeatureCollection;
  const out = new Map<string, Feature[]>();
  for (const f of fc.features) {
    const iso3 = (f.properties as { iso3: string }).iso3;
    out.set(iso3, [...(out.get(iso3) ?? []), f]);
  }
  return out;
})();

/** Projects a country's states with its overview projection, applying territory rules. */
function projectStates(iso3: string, path: ReturnType<typeof geoPath>): MapState[] {
  const out: MapState[] = [];
  for (const f of stateFeatures.get(iso3) ?? []) {
    const kept: Position[][][] = [];
    let inset: string | null = null;
    let allInset = true;
    for (const poly of polygonsOf(f)) {
      const c = geoCentroid({ type: "Polygon", coordinates: poly }) as [number, number];
      const role = classifyPart(iso3, "", c);
      if (role.kind === "drop") continue;
      kept.push(poly);
      if (role.kind === "inset") inset = role.inset;
      else allInset = false;
    }
    if (!kept.length) continue;
    const g = multi(kept);
    out.push({
      id: String(f.id),
      name: (f.properties as { name: string }).name,
      d: path(g) ?? "",
      bounds: path.bounds(g) as Bounds,
      centroid: path.centroid(g) as [number, number],
      inset: allInset ? inset : null,
      uniCount: 0,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** How far (degrees of latitude, ~15 km) a point may sit outside a shape and still count. */
const NEAR_DEG = 0.135;

/**
 * Index of the shape containing `point`, or failing that one it is just
 * outside of. Coastal campuses and city centres often fall a little outside
 * the simplified outlines (e.g. San Juan on Puerto Rico's coast).
 */
function findShape(shapes: Feature[] | undefined, [lng, lat]: [number, number]): number {
  if (!shapes) return -1;
  const exact = shapes.findIndex((s) => geoContains(s, [lng, lat]));
  if (exact >= 0) return exact;
  const dx = NEAR_DEG / Math.cos((lat * Math.PI) / 180);
  const rings = [0.5, 1].flatMap((f) =>
    [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(
      ([x, y]): [number, number] => [lng + x * dx * f, lat + y * NEAR_DEG * f],
    ),
  );
  for (const p of rings) {
    const i = shapes.findIndex((s) => geoContains(s, p));
    if (i >= 0) return i;
  }
  return -1;
}

let cached: MapData | null = null;

/** Projects all eligible countries and universities. Pure and static, so it runs at build time. */
export function getMapData(): MapData {
  if (cached) return cached;
  const parts = splitCountries();
  const countries: MapCountry[] = [];
  const pins: MapPin[] = [];
  const projections = new Map<string, GeoProjection>();
  const insetProjections = new Map<string, { feature: Feature; projection: GeoProjection }[]>();
  const regionBounds = new Map<Region, Bounds>();

  for (const group of LAYOUT) {
    const groupCountries = COUNTRIES.filter((c) => group.iso3.includes(c.iso3));
    const extent: FeatureCollection = {
      type: "FeatureCollection",
      features: groupCountries.map((c) => {
        const p = parts.get(c.iso3)!;
        return multi([...p.main, ...p.overviewOnly]);
      }),
    };
    const projection = group.projection().fitExtent(group.slot, extent);
    const path = geoPath(projection).digits(2);
    const region = groupCountries[0].region;
    const [[gx0, gy0], [gx1, gy1]] = path.bounds(extent);
    const prev = regionBounds.get(region);
    regionBounds.set(
      region,
      prev
        ? [
            [Math.min(prev[0][0], gx0), Math.min(prev[0][1], gy0)],
            [Math.max(prev[1][0], gx1), Math.max(prev[1][1], gy1)],
          ]
        : [
            [gx0, gy0],
            [gx1, gy1],
          ],
    );

    for (const c of groupCountries) {
      projections.set(c.iso3, projection);
      const p = parts.get(c.iso3)!;
      const mainFeature = multi(p.main);

      const rank = (name: string) => {
        const i = INSET_ORDER.indexOf(name);
        return i === -1 ? INSET_ORDER.length : i;
      };
      const insetNames = [...p.insets.keys()].sort((a, b) => rank(a) - rank(b));
      const n = insetNames.length;
      const insetH =
        n === 0
          ? 0
          : Math.min(
              220,
              (INSET_COLUMN.bottom - INSET_COLUMN.top - INSET_COLUMN.gap * (n - 1)) / n,
            );
      const insets: MapInset[] = [];
      const insetProj: { feature: Feature; projection: GeoProjection }[] = [];
      insetNames.forEach((name, i) => {
        const box: Box = {
          x: INSET_COLUMN.x,
          y: INSET_COLUMN.top + i * (insetH + INSET_COLUMN.gap),
          w: INSET_COLUMN.w,
          h: insetH,
        };
        const f = multi(p.insets.get(name)!);
        const proj = insetProjection(f, box);
        const insetPath = geoPath(proj).digits(2);
        insets.push({
          name,
          d: insetPath(f) ?? "",
          box,
          bounds: insetPath.bounds(f) as Bounds,
          uniCount: 0,
        });
        insetProj.push({ feature: f, projection: proj });
      });
      insetProjections.set(c.iso3, insetProj);

      const states = projectStates(c.iso3, path);

      const zoomRight = n > 0 ? INSET_COLUMN.x - 40 : VIEW_W - 40;
      countries.push({
        id: c.id,
        iso3: c.iso3,
        name: c.name,
        region: c.region,
        basis: c.basis,
        basisLabel: BASIS_INFO[c.basis].label,
        studyNote: c.studyNote,
        workNote: c.workNote,
        d: path(mainFeature) ?? "",
        dOverviewOnly: overviewOnlyPath(p, projection),
        bounds: path.bounds(mainFeature) as Bounds,
        centroid: path.centroid(mainFeature) as [number, number],
        zoomArea: { x: 40, y: ZOOM_TOP, w: zoomRight - 40, h: ZOOM_BOTTOM - ZOOM_TOP },
        insets,
        states,
        uniCount: 0,
      });
    }
  }

  const countryByIso = new Map(countries.map((c) => [c.iso3, c]));
  for (const u of UNIVERSITIES) {
    const country = countryByIso.get(u.countryIso3);
    const projection = projections.get(u.countryIso3);
    const point: [number, number] = [u.lng, u.lat];
    const xy = projection?.(point);
    if (!country || !xy) continue;

    const insetIdx = findShape(insetProjections.get(u.countryIso3)?.map((ip) => ip.feature), point);
    const insetXY =
      insetIdx >= 0 ? insetProjections.get(u.countryIso3)![insetIdx].projection(point) : null;
    const states = stateFeatures.get(u.countryIso3);
    const stateIdx = findShape(states, point);
    const stateId = stateIdx >= 0 ? String(states![stateIdx].id) : null;

    country.uniCount++;
    if (insetIdx >= 0) country.insets[insetIdx].uniCount++;
    const state = country.states.find((s) => s.id === stateId);
    if (state) state.uniCount++;

    pins.push({
      universityId: u.id,
      name: u.name,
      city: u.city,
      logo: u.logo,
      rankings: u.rankings,
      bestRank: u.bestRank,
      website: u.website,
      facts: u.facts,
      countryIso3: u.countryIso3,
      stateId,
      x: xy[0],
      y: xy[1],
      inset: insetXY ? { x: insetXY[0], y: insetXY[1] } : null,
      insetName: insetIdx >= 0 ? country.insets[insetIdx].name : null,
    });
  }

  // Padded a little: enlarged islands (Puerto Rico) reach just past the fitted shapes.
  const regions = REGION_CARDS.map((r) => {
    const [[x0, y0], [x1, y1]] = regionBounds.get(r.key)!;
    const bounds: Bounds = [
      [x0 - 20, y0 - 20],
      [x1 + 20, y1 + 20],
    ];
    return { ...r, bounds };
  });
  cached = { countries, pins, regions };
  return cached;
}
