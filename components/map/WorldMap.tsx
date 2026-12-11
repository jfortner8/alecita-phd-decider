"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { BASIS_INFO, type Basis, type Region } from "@/data/countries";
import { RANKING_SOURCES, REGIONAL_SOURCES, formatRank } from "@/data/universities";
import type { Box, MapCountry, MapData, MapInset, MapPin, MapRegion, MapState } from "@/lib/geo";
import { STAR_PATH, StarIcon } from "@/components/choices/SchoolActions";
import { useChoices } from "@/components/choices/store";
import { LanguageBadge, briefLines } from "@/components/choices/SchoolFacts";
import { SchoolModal } from "./SchoolModal";
import { BASIS_COLOR } from "./basis";
import { clusterPins, fitSpread, type Area, type PinGroup } from "./clusters";

const VIEW_W = 1600;
const VIEW_H = 900;
const ZOOM_MS = 750;
/** Pins drop in one after another, finishing within this time however many there are. */
const PIN_STAGGER_MS = 90;
const PIN_STAGGER_TOTAL_MS = 1200;
const COUNTRY_MAX_ZOOM = 40;
const STATE_MAX_ZOOM = 400;
/** Inset shapes are already drawn at inset-box size (view coordinates). */
const INSET_MAX_ZOOM = 30;
const insetKey = (name: string) => `inset:${name}`;
const EMPTY_FILL = "var(--empty)";
/** Hover id for a whole region's panel in the overview, where each region opens as one. */
const regionKey = (r: Region) => `region:${r}`;
/**
 * How far past "fits the screen" each region view starts zoomed; you zoom out
 * or drag to see the rest. Europe is dense, so it opens closest.
 */
const REGION_ZOOM: Record<Region, number> = { americas: 1.5, europe: 1.8, oceania: 1.3 };
/** Gap between panels when they're stacked on a tall screen (view units). */
const PANEL_STACK_GAP = 32;
/** The overview's panels can grow on big screens, up to this. */
const OVERVIEW_MAX_ZOOM = 1.6;
/** Gap between the map and the screen edges / header. */
const MARGIN = 20;
/** Smallest panel label on screen (px), so it stays readable on phones. */
const LABEL_MIN_PX = 13;
/** Pointer travel (px) before a press on the map counts as a drag, not a click. */
const DRAG_THRESHOLD = 5;
/** How far you can zoom in past each view's starting fit (scroll, pinch or the + button). */
const USER_MAX_ZOOM = 12;
/** One + / − button press. */
const ZOOM_STEP = 1.6;
/**
 * Once she zooms, the map runs under the header, so it gets a panel behind it.
 * The negative margin keeps the header's size (and so every view's fit) unchanged.
 */
const HEADER_BACKING = "-mx-3 -my-2 rounded-xl bg-panel px-3 py-2 shadow-sm backdrop-blur";
/**
 * Pins and clusters are sized in view units, so on a phone (where the whole
 * 1600-wide view is ~375px) they'd shrink to specks. Below this many screen
 * pixels per view unit they're scaled up to compensate, by at most UI_MAX.
 */
const UI_MIN_PX = 0.55;
const UI_MAX = 3;

// Map pin: a circular head holding the logo, tapering to a point at (0, 0).
const PIN_HEAD_R = 22;
const PIN_HEAD_Y = 35; // head centre above the tip
const PIN_LOGO_R = 18;
/** Pins closer than this (view units) merge into a cluster. */
const CLUSTER_RADIUS = PIN_HEAD_R * 2;
/** Gap between pins when a cluster fans out. */
const SPIDER_SPACING = PIN_HEAD_R * 2.3;
/** Cluster badge radius for `n` members. */
const clusterR = (n: number) => 15 + 3 * Math.log2(n);
/** Names listed in a cluster's tooltip (best-ranked first). */
const CLUSTER_TIP_NAMES = 5;
/** A pin's reach around its tip, including the favorite star badge. */
const PIN_EXTENT = {
  left: PIN_HEAD_R,
  right: PIN_HEAD_R * 1.4,
  top: PIN_HEAD_Y + PIN_HEAD_R * 1.3,
  bottom: 2,
};
/** Gap kept between fanned-out pins and the edges / header / inset boxes. */
const SPREAD_MARGIN = 12;
const PIN_PATH = (() => {
  // Tangent points where the sides leave the circle toward the tip.
  const d = PIN_HEAD_Y;
  const r = PIN_HEAD_R;
  const a = Math.asin(r / d);
  const tx = r * Math.cos(a);
  const ty = -d + r * Math.sin(a);
  return `M0 0 L${-tx} ${ty} A${r} ${r} 0 1 1 ${tx} ${ty} Z`;
})();

type Bounds = MapCountry["bounds"];
type Transform = { k: number; tx: number; ty: number };
const IDENTITY: Transform = { k: 1, tx: 0, ty: 0 };
/**
 * Her own zoom on top of a view's fitted transform, in view units:
 * a point p on the fitted map lands at p × k + (x, y).
 */
type Zoom = { k: number; x: number; y: number };
const NO_ZOOM: Zoom = { k: 1, x: 0, y: 0 };
type Point = { x: number; y: number };

/** `z` scaled by `f` around the view point `p`, which stays put. */
function zoomAt(z: Zoom, p: Point, f: number): Zoom {
  const k = Math.min(USER_MAX_ZOOM, Math.max(1, z.k * f));
  return { k, x: p.x - ((p.x - z.x) * k) / z.k, y: p.y - ((p.y - z.y) * k) / z.k };
}

/** `outer` applied after `inner`. */
const compose = (z: Zoom, t: Transform): Transform => ({
  k: z.k * t.k,
  tx: z.k * t.tx + z.x,
  ty: z.k * t.ty + z.y,
});

function fit([[x0, y0], [x1, y1]]: Bounds, a: Box, maxZoom: number): Transform {
  const bw = Math.max(x1 - x0, 0.01);
  const bh = Math.max(y1 - y0, 0.01);
  const k = Math.min(a.w / bw, a.h / bh, maxZoom);
  return {
    k,
    tx: a.x + (a.w - bw * k) / 2 - x0 * k,
    ty: a.y + (a.h - bh * k) / 2 - y0 * k,
  };
}

function sizeOf([[x0, y0], [x1, y1]]: Bounds) {
  return Math.max(x1 - x0, y1 - y0);
}

/** Small shapes pop more so they're readable on hover (`screen` = on-screen size). */
function popScale(screen: number) {
  if (screen < 12) return 2.4;
  if (screen < 30) return 1.5;
  if (screen < 80) return 1.22;
  if (screen < 250) return 1.1;
  return 1.05;
}

const center = ([[x0, y0], [x1, y1]]: Bounds) => `${(x0 + x1) / 2}px ${(y0 + y1) / 2}px`;
const plural = (n: number) => `${n} ${n === 1 ? "university" : "universities"}`;

type Hover =
  | { kind: "country"; country: MapCountry }
  | { kind: "state"; country: MapCountry; state: MapState };

export default function WorldMap({ data }: { data: MapData }) {
  const { countries, pins, regions } = data;
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedState, setSelectedState] = useState<string | null>(null);
  /** An inset box (Alaska, Puerto Rico, Canary Islands…) expanded to fill the map. */
  const [selectedInset, setSelectedInset] = useState<string | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const [hoveredPin, setHoveredPin] = useState<MapPin | null>(null);
  const [hoveredGroup, setHoveredGroup] = useState<PinGroup<MapPin> | null>(null);
  /** The cluster fanned out, as `${viewKey}|${groupKey}` so a view change closes it. */
  const [spread, setSpread] = useState<string | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; w: number } | null>(null);
  /** A school's window, opened by clicking its pin (all details, favorite / rule out / notes). */
  const [card, setCard] = useState<{ pin: MapPin } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  /** Visible map area (view units) when a cluster was opened; its pins stay inside. */
  const [spreadArea, setSpreadArea] = useState<Area | null>(null);
  /** A region opened as a whole: a zoom level between the overview and a country. */
  const [region, setRegion] = useState<Region | null>(null);
  /** Her zoom and pan, for the view named by `key`; any other view starts fresh. */
  const [userZoom, setUserZoom] = useState<{ key: string; z: Zoom } | null>(null);
  /** True while dragging, pinching or scrolling, so the map follows without easing. */
  const [panning, setPanning] = useState(false);
  /** Map, header and legend size on screen (px), for fitting each view into the free space. */
  const [screen, setScreen] = useState<{ w: number; h: number; header: number; legend: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  /** Fingers / mouse currently pressed on the map (client px), by pointer id. */
  const pointers = useRef(new Map<number, Point>());
  /** The current drag or pinch: where the pointers started and the zoom then. */
  const gesture = useRef<{ start: Map<number, Point>; z0: Zoom; moved: boolean } | null>(null);
  /** Set right after a drag so the click that ends it doesn't select a country. */
  const suppressClick = useRef(false);
  const panIdle = useRef<number | undefined>(undefined);

  useEffect(() => {
    const wrap = wrapRef.current;
    const header = headerRef.current;
    const legend = legendRef.current;
    if (!wrap || !header || !legend) return;
    const ro = new ResizeObserver(() =>
      setScreen({
        w: wrap.clientWidth,
        h: wrap.clientHeight,
        header: header.offsetHeight,
        legend: legend.offsetHeight,
      }),
    );
    ro.observe(wrap);
    ro.observe(header);
    ro.observe(legend);
    return () => ro.disconnect();
  }, []);
  const { choices } = useChoices();
  const isOut = (id: string) => !!choices[id]?.ruledOut;
  const isFav = (id: string) => !!choices[id]?.favorite;

  // Schools still in the running per country / state / inset; areas at 0 turn gray.
  const remaining = useMemo(() => {
    const country: Record<string, number> = {};
    const state: Record<string, number> = {};
    const inset: Record<string, number> = {};
    for (const p of pins) {
      if (choices[p.universityId]?.ruledOut) continue;
      country[p.countryIso3] = (country[p.countryIso3] ?? 0) + 1;
      if (p.stateId) state[p.stateId] = (state[p.stateId] ?? 0) + 1;
      if (p.insetName) inset[`${p.countryIso3}|${p.insetName}`] = (inset[`${p.countryIso3}|${p.insetName}`] ?? 0) + 1;
    }
    return { country, state, inset };
  }, [pins, choices]);

  const byIso = useMemo(
    () => Object.fromEntries(countries.map((c) => [c.iso3, c])),
    [countries],
  );
  const regionByKey = useMemo(
    () => Object.fromEntries(regions.map((r) => [r.key, r])) as Record<Region, MapRegion>,
    [regions],
  );
  const regionCountries = (r: Region) => countries.filter((c) => c.region === r);
  const regionLeft = (r: Region) =>
    regionCountries(r).reduce((n, c) => n + (remaining.country[c.iso3] ?? 0), 0);
  /** Bounds of all three panels, each moved by `off`: what the overview fits on screen. */
  const panelsBounds = (off: (i: number) => { x: number; y: number }): Bounds => {
    const boxes = regions.map((r, i) => ({ ...r.box, x: r.box.x + off(i).x, y: r.box.y + off(i).y }));
    return [
      [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))],
      [Math.max(...boxes.map((b) => b.x + b.w)), Math.max(...boxes.map((b) => b.y + b.h))],
    ];
  };

  /** Screen px per view unit (the SVG letterboxes), and the letterbox margins in view units. */
  const kS = screen ? Math.min(screen.w / VIEW_W, screen.h / VIEW_H) : 1;
  const ox = screen ? (screen.w / kS - VIEW_W) / 2 : 0;
  const oy = screen ? (screen.h / kS - VIEW_H) / 2 : 0;
  /** Pin / cluster size multiplier (1 on desktop, larger on phones). */
  const u = screen ? Math.min(UI_MAX, Math.max(1, UI_MIN_PX / kS)) : 1;

  /**
   * The part of the view that's on screen (the SVG letterboxes, so on a wide
   * or tall screen that's more than 1600×900) and below the header, in view
   * units. Every zoom level is fit into this, so nothing hides under the
   * header on a short phone held sideways or a tall one held upright.
   */
  function freeArea(withLegend = false): Box {
    if (!screen) return { x: MARGIN, y: 140, w: VIEW_W - 2 * MARGIN, h: VIEW_H - 160 };
    const x0 = -ox + MARGIN;
    const x1 = VIEW_W + ox - MARGIN;
    const y0 = -oy + Math.max(MARGIN, screen.header / kS);
    const y1 = VIEW_H + oy - MARGIN - (withLegend ? screen.legend / kS : 0);
    return { x: x0, y: y0, w: x1 - x0, h: Math.max(y1 - y0, 100) };
  }

  /** Where a country's mainland is fit: the free area, left of its territory boxes. */
  function countryArea(c: MapCountry): Box {
    const a = freeArea();
    if (!c.insets.length) return a;
    const right = Math.min(a.x + a.w, Math.min(...c.insets.map((i) => i.box.x)) - 40);
    return { ...a, w: right - a.x };
  }

  const sel = selected ? byIso[selected] : null;
  const selState = sel?.states.find((s) => s.id === selectedState) ?? null;
  const selInset = sel?.insets.find((i) => i.name === selectedInset) ?? null;
  // The overview's panels sit side by side, or stacked when the screen is tall
  // (a phone held upright): whichever shows them bigger.
  const sideBySide = () => ({ x: 0, y: 0 });
  const stacked = (i: number) => ({
    x: regions[0].box.x - regions[i].box.x,
    y: i * (regions[0].box.h + PANEL_STACK_GAP),
  });
  const sideT = fit(panelsBounds(sideBySide), freeArea(true), OVERVIEW_MAX_ZOOM);
  const stackT = fit(panelsBounds(stacked), freeArea(true), OVERVIEW_MAX_ZOOM);
  const stack = stackT.k > sideT.k;
  const overviewT = stack ? stackT : sideT;
  /** Where each region's panel is moved to in the overview (view units). */
  const offsetOf = (r: Region) =>
    stack ? stacked(regions.findIndex((x) => x.key === r)) : sideBySide();
  const t = selState
    ? fit(selState.bounds, freeArea(), STATE_MAX_ZOOM)
    : sel
      ? fit(sel.bounds, countryArea(sel), COUNTRY_MAX_ZOOM)
      : region
        ? fit(regionByKey[region].bounds, freeArea(), Infinity)
        : overviewT;
  const inRegionView = region !== null && !selected;
  /**
   * Each region is drawn moved by its panel offset. Zoomed into a region or
   * country, the map's transform cancels that region's offset, so zooming
   * (and pins, which sit outside the map group) work as if it weren't moved.
   */
  const activeRegion = sel?.region ?? region;
  const activeOff = activeRegion ? offsetOf(activeRegion) : { x: 0, y: 0 };
  const mapT = activeRegion
    ? { k: t.k, tx: t.tx - activeOff.x * t.k, ty: t.ty - activeOff.y * t.k }
    : t;
  const shift = (o: { x: number; y: number }) =>
    o.x || o.y ? `translate(${o.x} ${o.y})` : undefined;
  // Insets are drawn in view coordinates, so this transform is view → view.
  const insetT = selInset ? fit(selInset.bounds, freeArea(), INSET_MAX_ZOOM) : IDENTITY;
  const viewKey = `${selected ?? ""}/${selectedState ?? ""}/${selectedInset ?? ""}`;

  // ---- Her zoom: every view but the overview can be zoomed and dragged.
  /** What the current view shows (fitted-map coordinates via `via`) and where it's fit. */
  const zoomBase: { bounds: Bounds; via: Transform; area: Box } | null = selInset
    ? { bounds: selInset.bounds, via: insetT, area: freeArea() }
    : selState
      ? { bounds: selState.bounds, via: t, area: freeArea() }
      : sel
        ? { bounds: sel.bounds, via: t, area: countryArea(sel) }
        : region
          ? { bounds: regionByKey[region].bounds, via: t, area: freeArea() }
          : null;
  const zoomKey = `${region ?? ""}|${viewKey}`;

  /**
   * Keeps the map on screen: zoomed in, its edges can be dragged to the
   * screen's edges but no further; where it fits, it stays centred.
   */
  function clampZoom(z: Zoom): { z: Zoom; pannable: boolean } {
    if (!zoomBase) return { z: NO_ZOOM, pannable: false };
    const { bounds, via, area } = zoomBase;
    const k = Math.min(USER_MAX_ZOOM, Math.max(1, z.k));
    const axis = (lo: number, size: number, b0: number, b1: number, want: number) => {
      const c0 = b0 * via.k;
      const c1 = b1 * via.k;
      const extent = (c1 - c0) * k;
      if (extent <= size + 0.5) return { v: lo + (size - extent) / 2 - c0 * k, free: false };
      return { v: Math.min(lo - c0 * k, Math.max(lo + size - c1 * k, want)), free: true };
    };
    // Bounds through `via` (its offset folded into the zoom's own offset).
    const ax = axis(area.x, area.w, bounds[0][0], bounds[1][0], z.x + via.tx * k);
    const ay = axis(area.y, area.h, bounds[0][1], bounds[1][1], z.y + via.ty * k);
    return {
      z: { k, x: ax.v - via.tx * k, y: ay.v - via.ty * k },
      pannable: ax.free || ay.free,
    };
  }

  /** Where a view starts: regions open zoomed in on their busiest part. */
  function startZoom(): Zoom {
    if (!inRegionView || !region || !zoomBase) return NO_ZOOM;
    const { area } = zoomBase;
    // Europe opens centred on Germany (the middle of the dense part), North America on the US.
    const FOCUS: Partial<Record<Region, string>> = { europe: "DEU", americas: "USA" };
    const [[x0, y0], [x1, y1]] = regionByKey[region].bounds;
    const [fx, fy] = byIso[FOCUS[region] ?? ""]?.centroid ?? [(x0 + x1) / 2, (y0 + y1) / 2];
    const k = REGION_ZOOM[region];
    return {
      k,
      x: area.x + area.w / 2 - (fx * t.k + t.tx) * k,
      y: area.y + area.h / 2 - (fy * t.k + t.ty) * k,
    };
  }

  const zoomed = userZoom?.key === zoomKey;
  const { z: zoom, pannable: canPan } = clampZoom(zoomed ? userZoom.z : startZoom());
  const zoomable = zoomBase !== null;

  /** Changes the zoom from its latest value (several wheel events can land between renders). */
  function updateZoom(f: (z: Zoom) => Zoom) {
    setSpread(null);
    setUserZoom((prev) => {
      const cur = prev?.key === zoomKey ? prev.z : clampZoom(startZoom()).z;
      return { key: zoomKey, z: clampZoom(f(cur)).z };
    });
  }

  /** Client px → view units. */
  function toView(clientX: number, clientY: number): Point {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: (clientX - r.left) / kS - ox, y: (clientY - r.top) / kS - oy };
  }

  const areaCentre = (): Point =>
    zoomBase
      ? { x: zoomBase.area.x + zoomBase.area.w / 2, y: zoomBase.area.y + zoomBase.area.h / 2 }
      : { x: VIEW_W / 2, y: VIEW_H / 2 };

  // The map with her zoom on top. In an expanded inset it's the inset that zooms.
  const mapZ = selInset ? mapT : compose(zoom, mapT);
  const insetZ = selInset ? compose(zoom, insetT) : insetT;
  /** Zoomed in on a country's main map, which then spreads under its side boxes: hide them. */
  const hideInsets = !!sel && !selState && !selInset && zoom.k > 1.01;
  /** Overall map zoom (view units per map unit), for sizing tap targets. */
  const kk = selInset ? t.k : t.k * zoom.k;
  /** Panel label size (view units, before the overview zoom). */
  const labelSize = Math.max(30, LABEL_MIN_PX / (kS * overviewT.k));
  const pinsVisible = settled === viewKey && selected !== null;

  // What's under the mouse: a country in the overview, or a state when zoomed.
  const hov: Hover | null = (() => {
    if (!hovered) return null;
    if (!sel) return region && byIso[hovered] ? { kind: "country", country: byIso[hovered] } : null;
    if (selState || selInset) return null;
    // Inset states (Alaska…) are hovered in their side box, so no pop on the main map.
    const state = sel.states.find((s) => s.id === hovered && !s.inset);
    return state ? { kind: "state", country: sel, state } : null;
  })();

  const counts = useMemo(() => {
    const out: Partial<Record<Basis, number>> = {};
    for (const c of countries) out[c.basis] = (out[c.basis] ?? 0) + 1;
    return out;
  }, [countries]);
  const emptyCount = countries.filter((c) => !remaining.country[c.iso3]).length;
  const hoveredRegion = regions.find((r) => hovered === regionKey(r.key)) ?? null;
  const openRegionInfo = region ? regionByKey[region] : null;

  const viewPins = sel
    ? pins.filter(
        (p) =>
          p.countryIso3 === sel.iso3 &&
          !isOut(p.universityId) &&
          (!selState || p.stateId === selState.id) &&
          (!selInset || p.insetName === selInset.name),
      )
    : [];
  // Pins that would overlap at this zoom merge into clusters. Drawn in reverse
  // so the best-ranked groups end up on top.
  const groups = clusterPins(
    // Zoomed in on a country, its side boxes (Alaska, Hawaii…) step aside, pins and all.
    hideInsets ? viewPins.filter((p) => !p.inset) : viewPins,
    pinXY,
    (p) => p.universityId,
    (p) => p.bestRank,
    CLUSTER_RADIUS * u,
  ).reverse();
  const spreadKey = spread?.startsWith(`${viewKey}|`) ? spread.slice(viewKey.length + 1) : null;
  const spreadGroup = groups.find((g) => g.key === spreadKey && g.items.length > 1) ?? null;
  const pinStagger = Math.min(PIN_STAGGER_MS, PIN_STAGGER_TOTAL_MS / Math.max(groups.length, 1));

  // Show pins once the zoom transition has finished.
  useEffect(() => {
    if (!selected) return;
    const id = window.setTimeout(() => setSettled(viewKey), ZOOM_MS);
    return () => window.clearTimeout(id);
  }, [selected, viewKey]);

  function clearHover() {
    setHovered(null);
    setHoveredPin(null);
    setHoveredGroup(null);
    setTip(null);
  }

  function goUp() {
    clearHover();
    if (card) setCard(null);
    else if (spreadGroup) setSpread(null);
    else if (selectedInset) setSelectedInset(null);
    else if (selectedState) setSelectedState(null);
    else if (selected) setSelected(null);
    else setRegion(null);
  }

  // Esc goes up one level: card → open cluster → state or inset → country → region → overview.
  const goUpRef = useRef(goUp);
  useEffect(() => {
    goUpRef.current = goUp;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") goUpRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function selectCountry(iso3: string) {
    clearHover();
    setSelectedState(null);
    setSelectedInset(null);
    setSelected(iso3);
  }

  function openRegion(r: Region) {
    clearHover();
    setRegion(r);
  }

  /** Brief "follow the pointer" mode for wheel/trackpad panning. */
  function panFor(ms: number) {
    setPanning(true);
    window.clearTimeout(panIdle.current);
    panIdle.current = window.setTimeout(() => setPanning(false), ms);
  }

  /**
   * Drag to pan (when zoomed in past the screen), two fingers to pinch-zoom.
   * Each press or release restarts the gesture from the current pointers.
   */
  function onPointerDown(e: React.PointerEvent) {
    if (!zoomable || (e.pointerType === "mouse" && e.button !== 0)) return;
    const first = pointers.current.size === 0;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = {
      start: new Map(pointers.current),
      z0: zoom,
      moved: gesture.current?.moved ?? false,
    };
    if (!first) return;
    const move = (ev: PointerEvent) => {
      if (!pointers.current.has(ev.pointerId)) return;
      pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      gestureRef.current();
    };
    const up = (ev: PointerEvent) => {
      pointers.current.delete(ev.pointerId);
      const g = gesture.current;
      if (pointers.current.size) {
        // A finger lifted mid-pinch: carry on from here with the rest.
        if (g) gesture.current = { start: new Map(pointers.current), z0: zoomRef.current, moved: g.moved };
        return;
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (g?.moved) {
        // The click that ends a drag fires right after this; swallow it.
        suppressClick.current = true;
        window.setTimeout(() => (suppressClick.current = false), 0);
        setPanning(false);
      }
      gesture.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  /** Follows the pointers of the current gesture (called on every move). */
  function onGestureMove() {
    const g = gesture.current;
    if (!g) return;
    const ids = [...g.start.keys()].filter((id) => pointers.current.has(id));
    if (ids.length >= 2) {
      const [a0, b0] = [g.start.get(ids[0])!, g.start.get(ids[1])!];
      const [a1, b1] = [pointers.current.get(ids[0])!, pointers.current.get(ids[1])!];
      const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
      const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
      const m0 = toView((a0.x + b0.x) / 2, (a0.y + b0.y) / 2);
      const m1 = toView((a1.x + b1.x) / 2, (a1.y + b1.y) / 2);
      if (!g.moved) {
        g.moved = true;
        clearHover();
        setPanning(true);
      }
      const z = zoomAt(g.z0, m0, d1 / d0);
      updateZoom(() => ({ ...z, x: z.x + m1.x - m0.x, y: z.y + m1.y - m0.y }));
    } else if (ids.length === 1) {
      const p0 = g.start.get(ids[0])!;
      const p1 = pointers.current.get(ids[0])!;
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      if (!g.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!canPan && !g.moved) return; // nothing to drag: leave it a click
      if (!g.moved) {
        g.moved = true;
        clearHover();
        setPanning(true);
      }
      updateZoom(() => ({ ...g.z0, x: g.z0.x + dx / kS, y: g.z0.y + dy / kS }));
    }
  }

  /**
   * A mouse wheel or trackpad pinch zooms around the pointer; a trackpad's
   * two-finger scroll pans.
   */
  function onWheel(e: WheelEvent) {
    if (!zoomable) return;
    e.preventDefault();
    clearHover();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    const mouseWheel = e.deltaMode !== 0 || (dx === 0 && Math.abs(dy) >= 50 && Number.isInteger(dy));
    if (e.ctrlKey || mouseWheel) {
      const p = toView(e.clientX, e.clientY);
      const f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
      updateZoom((z) => zoomAt(z, p, f));
    } else {
      updateZoom((z) => ({ ...z, x: z.x - dx / kS, y: z.y - dy / kS }));
    }
    panFor(150);
  }

  // Window and wheel listeners outlive a render, so they call the latest handlers.
  const gestureRef = useRef(onGestureMove);
  const zoomRef = useRef(zoom);
  const wheelRef = useRef(onWheel);
  useEffect(() => {
    gestureRef.current = onGestureMove;
    zoomRef.current = zoom;
    wheelRef.current = onWheel;
  });
  // Not React's onWheel: that listener is passive, so it can't stop the page zooming.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, []);

  function selectState(id: string) {
    clearHover();
    setSelectedState(id);
  }

  function selectInset(name: string) {
    clearHover();
    setSelectedInset(name);
  }

  /**
   * The part of the 1600×900 view that's actually on screen and free: the SVG
   * letterboxes ("meet"), and the header and inset boxes sit on top of it.
   */
  function visibleArea(): Area {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return { x0: 0, y0: 0, x1: VIEW_W, y1: VIEW_H };
    const k = Math.min(r.width / VIEW_W, r.height / VIEW_H);
    const ox = (r.width / k - VIEW_W) / 2;
    const oy = (r.height / k - VIEW_H) / 2;
    const area = {
      x0: -ox + SPREAD_MARGIN,
      y0: -oy + SPREAD_MARGIN,
      x1: VIEW_W + ox - SPREAD_MARGIN,
      y1: VIEW_H + oy - SPREAD_MARGIN,
    };
    const header = headerRef.current?.getBoundingClientRect();
    if (header) area.y0 = Math.max(area.y0, (header.bottom - r.top) / k - oy);
    if (sel && !selState && !selInset && sel.insets.length) {
      area.x1 = Math.min(area.x1, Math.min(...sel.insets.map((i) => i.box.x)) - SPREAD_MARGIN);
    }
    return area;
  }

  function moveTip(e: React.MouseEvent) {
    const r = wrapRef.current?.getBoundingClientRect();
    if (r) setTip({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width });
  }

  function hoverHandlers(id: string) {
    return {
      onMouseEnter: (e: React.MouseEvent) => {
        setHovered(id);
        moveTip(e);
      },
      onMouseMove: moveTip,
      onMouseLeave: () => {
        setHovered((h) => (h === id ? null : h));
        setTip(null);
      },
    };
  }

  function pinXY(p: MapPin) {
    // Pins inside a territory box sit in that box, or in the box zoomed up.
    // Pins in the side boxes stay put; her zoom moves the main map's pins.
    if (!selState && p.inset && !selInset) return p.inset;
    const base = selInset && p.inset
      ? { x: p.inset.x * insetT.k + insetT.tx, y: p.inset.y * insetT.k + insetT.ty }
      : { x: p.x * t.k + t.tx, y: p.y * t.k + t.ty };
    return { x: base.x * zoom.k + zoom.x, y: base.y * zoom.k + zoom.y };
  }

  function renderPin(p: MapPin, x: number, y: number, delayMs: number, scale = 1, dimmed = false) {
    return (
      <g
        key={p.universityId}
        className="pin"
        data-dimmed={dimmed || undefined}
        data-hovered={hoveredPin?.universityId === p.universityId || undefined}
        transform={`translate(${x} ${y})${scale * u === 1 ? "" : ` scale(${scale * u})`}`}
        style={{ animationDelay: `${delayMs}ms` }}
        onClick={(e) => {
          e.stopPropagation();
          clearHover();
          setCard({ pin: p });
        }}
        onMouseEnter={(e) => {
          setHoveredPin(p);
          moveTip(e);
        }}
        onMouseMove={moveTip}
        onMouseLeave={() => {
          setHoveredPin((h) => (h?.universityId === p.universityId ? null : h));
          setTip(null);
        }}
      >
        {/* Tip sits exactly on the given point. */}
        <g className="pin-body">
          <path d={PIN_PATH} className="pin-shape" />
          {/* Logos are drawn for light backgrounds, so keep them on white in dark mode too. */}
          <circle cy={-PIN_HEAD_Y} r={PIN_LOGO_R + 2} className="pin-logo-bg" />
          <image
            href={p.logo}
            x={-PIN_LOGO_R}
            y={-PIN_HEAD_Y - PIN_LOGO_R}
            width={PIN_LOGO_R * 2}
            height={PIN_LOGO_R * 2}
            clipPath="url(#pin-logo-clip)"
            preserveAspectRatio="xMidYMid meet"
          />
          {isFav(p.universityId) && (
            <g transform={`translate(${PIN_HEAD_R * 0.55} ${-PIN_HEAD_Y - PIN_HEAD_R * 1.25}) scale(0.75)`}>
              <circle cx={12} cy={12} r={11} className="pin-logo-bg" />
              <path d={STAR_PATH} fill="var(--star)" stroke="var(--star)" strokeWidth={1.6} strokeLinejoin="round" />
            </g>
          )}
        </g>
      </g>
    );
  }

  const countryFill = (c: MapCountry) =>
    (remaining.country[c.iso3] ?? 0) > 0 ? BASIS_COLOR[c.basis] : EMPTY_FILL;
  const leftIn = (c: MapCountry, s: MapState | MapInset) =>
    ("id" in s ? remaining.state[s.id] : remaining.inset[`${c.iso3}|${s.name}`]) ?? 0;
  const stateFill = (c: MapCountry, s: MapState | MapInset) =>
    leftIn(c, s) > 0 ? BASIS_COLOR[c.basis] : EMPTY_FILL;

  return (
    <div ref={wrapRef} className="map-canvas relative h-full w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="xMidYMid meet"
        className="absolute inset-0 h-full w-full"
        ref={svgRef}
        data-zoomable={zoomable || undefined}
        data-pannable={canPan || undefined}
        data-panning={panning || undefined}
        data-live={zoomed || undefined}
        onPointerDown={onPointerDown}
        onClick={() => {
          // A click on open sea goes up from a country, but not out of a
          // region view, where water between countries is easy to hit.
          if (suppressClick.current) return;
          if (selected) goUp();
        }}
        role="img"
        aria-label="Map of eligible countries"
      >
        <g
          className="map-zoom"
          data-hidden={selInset ? true : undefined}
          data-panning={panning || undefined}
          style={{ transform: `translate(${mapZ.tx}px, ${mapZ.ty}px) scale(${mapZ.k})` }}
        >
          {regions.map((r) => {
            const left = regionLeft(r.key);
            return (
              <g key={r.key} transform={shift(offsetOf(r.key))}>
              {/* Overview: one panel per region, each opening as a whole. */}
              <g
                key={r.key}
                className="region-card"
                data-hidden={region || selected ? true : undefined}
                data-hovered={hovered === regionKey(r.key) || undefined}
                {...(region || selected ? {} : hoverHandlers(regionKey(r.key)))}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!region && !selected) openRegion(r.key);
                }}
              >
                <rect x={r.box.x} y={r.box.y} width={r.box.w} height={r.box.h} rx={24} className="region-frame" />
                <text x={r.box.x + 24} y={r.box.y + 18 + labelSize} className="region-label" style={{ fontSize: labelSize }}>
                  {r.label}
                </text>
                {/* Dropped when the label is enlarged for a small screen and they'd collide. */}
                {labelSize <= 40 && <text
                  x={r.box.x + r.box.w - 24}
                  y={r.box.y + 18 + labelSize}
                  textAnchor="end"
                  className="region-count"
                  style={{ fontSize: labelSize * 0.72 }}
                >
                  {left} {left === 1 ? "school" : "schools"}
                </text>}
              </g>

          {regionCountries(r.key).map((c) => {
            const isSel = c.iso3 === selected;
            // Region view: only that region stays. Overview: each region hovers and opens as one.
            const faded = (selected !== null && !isSel) || (inRegionView && c.region !== region);
            const asRegion = !region && !selected;
            const showStates = isSel && c.states.length > 0;
            return (
              <g
                key={c.iso3}
                className="country"
                data-faded={faded || undefined}
                data-selected={isSel || undefined}
                data-has-states={showStates || undefined}
                data-hovered={
                  !selected && (c.iso3 === hovered || (asRegion && hovered === regionKey(c.region)))
                    ? true
                    : undefined
                }
                style={{ "--fill": countryFill(c) } as CSSProperties}
                {...(selected ? {} : hoverHandlers(asRegion ? regionKey(c.region) : c.iso3))}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressClick.current || selected) return;
                  if (asRegion) openRegion(c.region);
                  else selectCountry(c.iso3);
                }}
              >
                <path d={c.d} className="country-shape" />
                {c.dOverviewOnly && <path d={c.dOverviewOnly} className="overview-only" />}
                {!selected && sizeOf(c.bounds) * kk < 10 * u && (
                  <circle cx={c.centroid[0]} cy={c.centroid[1]} r={(8 * u) / kk} className="hit" />
                )}

                {showStates &&
                  c.states.map((s) => {
                    const isSelState = s.id === selectedState;
                    // Inset states (Alaska, Hawaii…) live in side boxes in the country view.
                    const hidden = selectedState ? !isSelState : s.inset !== null;
                    return (
                      <g
                        key={s.id}
                        className="state"
                        data-hidden={hidden || undefined}
                        data-selected={isSelState || undefined}
                        data-hovered={s.id === hovered && !selectedState ? true : undefined}
                        style={{ "--fill": stateFill(c, s) } as CSSProperties}
                        {...(selectedState ? {} : hoverHandlers(s.id))}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!selectedState) selectState(s.id);
                        }}
                      >
                        <path d={s.d} />
                        {!selectedState && sizeOf(s.bounds) * kk < 10 * u && (
                          <circle
                            cx={s.centroid[0]}
                            cy={s.centroid[1]}
                            r={(8 * u) / kk}
                            className="hit"
                          />
                        )}
                      </g>
                    );
                  })}
              </g>
            );
          })}
              </g>
            );
          })}

          {hov && (
            <g
              key={hov.kind === "state" ? hov.state.id : hov.country.iso3}
              transform={shift(activeOff)}
              className="hover-pop"
              style={
                {
                  "--fill":
                    hov.kind === "state"
                      ? stateFill(hov.country, hov.state)
                      : countryFill(hov.country),
                  "--pop": popScale(
                    sizeOf(hov.kind === "state" ? hov.state.bounds : hov.country.bounds) * kk,
                  ),
                  transformOrigin: center(
                    hov.kind === "state" ? hov.state.bounds : hov.country.bounds,
                  ),
                } as CSSProperties
              }
            >
              {hov.kind === "state" ? (
                <path d={hov.state.d} />
              ) : (
                <>
                  <path d={hov.country.d} />
                  {hov.country.dOverviewOnly && <path d={hov.country.dOverviewOnly} />}
                </>
              )}
            </g>
          )}
        </g>

        {sel &&
          !selState &&
          sel.insets.map((inset, i) => {
            const isSel = inset === selInset;
            if ((selInset && !isSel) || hideInsets) return null;
            const key = insetKey(inset.name);
            return (
              <g
                key={`${sel.iso3}-${inset.name}`}
                className="inset"
                data-clickable={!selInset || undefined}
                data-selected={isSel || undefined}
                data-hovered={!selInset && hovered === key ? true : undefined}
                style={
                  {
                    "--fill": stateFill(sel, inset),
                    animationDelay: `${ZOOM_MS * 0.5 + i * 60}ms`,
                  } as CSSProperties
                }
                {...(selInset ? {} : hoverHandlers(key))}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!selInset) selectInset(inset.name);
                }}
              >
                <rect
                  x={inset.box.x}
                  y={inset.box.y}
                  width={inset.box.w}
                  height={inset.box.h}
                  rx={14}
                  className="inset-frame"
                />
                <text x={inset.box.x + 14} y={inset.box.y + 21} className="inset-label">
                  {inset.name}
                </text>
                <g
                  className="inset-zoom"
                  style={{
                    transform: `translate(${insetZ.tx}px, ${insetZ.ty}px) scale(${insetZ.k})`,
                  }}
                >
                  <path d={inset.d} />
                </g>
              </g>
            );
          })}

        <defs>
          {/* userSpaceOnUse: resolved in each pin's own (translated) coordinates. */}
          <clipPath id="pin-logo-clip" clipPathUnits="userSpaceOnUse">
            <circle cx={0} cy={-PIN_HEAD_Y} r={PIN_LOGO_R} />
          </clipPath>
        </defs>

        {pinsVisible &&
          groups.map((g, i) => {
            const delay = Math.round(i * pinStagger);
            if (g.items.length === 1) {
              const { x, y } = pinXY(g.items[0]);
              // While a cluster is open, everything else steps back.
              return renderPin(g.items[0], x, y, delay, 1, spreadGroup !== null);
            }
            if (g === spreadGroup) return null; // drawn on top, below
            const r = clusterR(g.items.length);
            return (
              <g
                key={g.key}
                className="cluster"
                data-dimmed={spreadGroup ? true : undefined}
                data-hovered={hoveredGroup?.key === g.key || undefined}
                transform={`translate(${g.x} ${g.y})${u === 1 ? "" : ` scale(${u})`}`}
                style={{ animationDelay: `${delay}ms`, "--fill": sel ? BASIS_COLOR[sel.basis] : undefined } as CSSProperties}
                onClick={(e) => {
                  e.stopPropagation();
                  clearHover();
                  setSpreadArea(visibleArea());
                  setSpread(`${viewKey}|${g.key}`);
                }}
                onMouseEnter={(e) => {
                  setHoveredGroup(g);
                  moveTip(e);
                }}
                onMouseMove={moveTip}
                onMouseLeave={() => {
                  setHoveredGroup((h) => (h?.key === g.key ? null : h));
                  setTip(null);
                }}
              >
                <g className="cluster-body">
                  <circle r={r + 5} className="cluster-halo" />
                  <circle r={r} className="cluster-disc" />
                  <text dy="0.35em" className="cluster-count" style={{ fontSize: r * 0.95 }}>
                    {g.items.length}
                  </text>
                </g>
              </g>
            );
          })}

        {/* An opened cluster: its pins fanned out around it, with legs back to the spot. */}
        {pinsVisible &&
          spreadGroup &&
          (() => {
            const { points, scale, grid } = fitSpread(
              spreadGroup.items.length,
              spreadGroup,
              SPIDER_SPACING * u,
              {
                left: PIN_EXTENT.left * u,
                right: PIN_EXTENT.right * u,
                top: PIN_EXTENT.top * u,
                bottom: PIN_EXTENT.bottom * u,
              },
              spreadArea ?? { x0: 0, y0: 0, x1: VIEW_W, y1: VIEW_H },
            );
            // A grid sits apart from the spot, so legs to it would be a tangle.
            const legs = !grid;
            return (
              <g key={`spread-${spreadGroup.key}`} className="spider">
                {legs &&
                  points.map((pt, i) => (
                    <line
                      key={i}
                      x1={spreadGroup.x}
                      y1={spreadGroup.y}
                      x2={pt.x}
                      y2={pt.y}
                      className="spider-leg"
                    />
                  ))}
                <circle cx={spreadGroup.x} cy={spreadGroup.y} r={4 * u} className="spider-centre" />
                {/* Best-ranked last, so on top. */}
                {spreadGroup.items
                  .map((p, i) => ({ p, pt: points[i] }))
                  .reverse()
                  .map(({ p, pt }, i) => renderPin(p, pt.x, pt.y, i * 15, scale))}
              </g>
            );
          })()}
      </svg>

      {/* Tooltip */}
      {tip &&
        (hoveredPin || hoveredGroup || hov || hoveredRegion || (sel && !selState && hovered)) && (
        <div
          className="hover-tip pointer-events-none absolute z-20 max-w-xs rounded-lg border border-line bg-panel px-3 py-2 text-sm shadow-lg backdrop-blur"
          style={
            tip.x > tip.w - 280
              ? { right: tip.w - tip.x + 14, top: tip.y + 14 }
              : { left: tip.x + 14, top: tip.y + 14 }
          }
        >
          {hoveredPin ? (
            <>
              <div className="flex items-center gap-1 font-medium">
                {isFav(hoveredPin.universityId) && <StarIcon filled className="size-3.5 shrink-0" />}
                {hoveredPin.name}
              </div>
              <div className="text-xs text-muted">{hoveredPin.city}</div>
              <div className="mt-1 flex gap-3 text-xs tabular-nums">
                {RANKING_SOURCES.map((s) => (
                  <span key={s.key}>
                    <span className="text-muted">{s.label}</span>{" "}
                    {formatRank(hoveredPin.rankings[s.key])}
                  </span>
                ))}
              </div>
              {REGIONAL_SOURCES.filter((s) => hoveredPin.rankings[s.key]).map((s) => (
                <div key={s.key} className="text-xs tabular-nums">
                  <span className="text-muted">{s.label}</span>{" "}
                  {formatRank(hoveredPin.rankings[s.key])}
                </div>
              ))}
              <LanguageBadge facts={hoveredPin.facts} className="mt-1.5" />
              <div className="mt-1.5 space-y-0.5 text-xs tabular-nums">
                {briefLines(hoveredPin.facts).map((l) => (
                  <div key={l}>{l}</div>
                ))}
              </div>
              <div className="mt-1 text-xs text-muted">Click for details, weather, rule out &amp; notes</div>
            </>
          ) : hoveredGroup ? (
            <>
              <div className="font-medium">{plural(hoveredGroup.items.length)}</div>
              <ul className="mt-1 space-y-0.5 text-xs">
                {hoveredGroup.items.slice(0, CLUSTER_TIP_NAMES).map((p) => (
                  <li key={p.universityId} className="truncate">
                    {p.name}
                  </li>
                ))}
              </ul>
              <div className="mt-1 text-xs text-muted">
                {hoveredGroup.items.length > CLUSTER_TIP_NAMES &&
                  `+${hoveredGroup.items.length - CLUSTER_TIP_NAMES} more · `}
                Click to spread out
              </div>
            </>
          ) : hoveredRegion ? (
            <>
              <div className="font-medium">{hoveredRegion.label}</div>
              <div className="text-xs text-muted">
                {regionCountries(hoveredRegion.key).length} countries · {plural(regionLeft(hoveredRegion.key))}
              </div>
              <div className="mt-1 text-xs text-muted">Click to zoom in</div>
            </>
          ) : hov?.kind === "country" ? (
            <>
              <div className="font-medium">{hov.country.name}</div>
              <div className="flex items-center gap-1.5 text-xs text-muted">
                <span
                  className="inline-block size-2 rounded-full"
                  style={{ background: BASIS_COLOR[hov.country.basis] }}
                />
                {hov.country.basisLabel}
              </div>
              <div className="text-xs text-muted">
                {!hov.country.uniCount
                  ? "No universities yet"
                  : remaining.country[hov.country.iso3]
                    ? plural(remaining.country[hov.country.iso3])
                    : `All ${hov.country.uniCount} ruled out`}
              </div>
            </>
          ) : (
            (() => {
              const s =
                hov?.kind === "state"
                  ? hov.state
                  : (sel?.insets.find((x) => insetKey(x.name) === hovered) ??
                    sel?.states.find((x) => x.id === hovered));
              if (!s) return null;
              return (
                <>
                  <div className="font-medium">{s.name}</div>
                  <div className="text-xs text-muted">
                    {!s.uniCount
                      ? "No universities yet"
                      : leftIn(sel!, s)
                        ? plural(leftIn(sel!, s))
                        : `All ${s.uniCount} ruled out`}
                  </div>
                </>
              );
            })()
          )}
        </div>
      )}

      {card && <SchoolModal pin={card.pin} onClose={() => setCard(null)} />}

      {/* Header */}
      <div
        ref={headerRef}
        className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4 sm:p-6 short:p-3"
      >
        {sel ? (
          <div className={`pointer-events-auto max-w-xl short:max-w-md ${zoomed ? HEADER_BACKING : ""}`}>
            <div className="flex items-center gap-3">
              <button
                onClick={goUp}
                className="rounded-full border border-line bg-panel px-3 py-1.5 text-sm shadow-sm backdrop-blur transition hover:bg-foreground/5"
              >
                ← {selState || selInset ? sel.name : (openRegionInfo?.label ?? "All regions")}
              </button>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl short:text-lg">
                {selInset ? selInset.name : selState ? selState.name : sel.name}
              </h1>
            </div>
            <div className="mt-2 text-[13px] sm:mt-3 sm:text-sm short:mt-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex items-center gap-1.5 font-medium">
                  <span
                    className="inline-block size-2.5 rounded-full"
                    style={{ background: BASIS_COLOR[sel.basis] }}
                  />
                  {sel.basisLabel}
                </span>
                <span className="text-muted">
                  {viewPins.length === 0 ? "No universities added here yet" : plural(viewPins.length)}
                </span>
              </div>
              {/* No room on a phone held sideways; the basis line above says the gist. */}
              <p className="mt-1.5 text-foreground/85 short:hidden">{sel.studyNote}</p>
              <p className="mt-0.5 text-muted short:hidden">{sel.workNote}</p>
            </div>
          </div>
        ) : openRegionInfo ? (
          <div className={`pointer-events-auto ${zoomed ? HEADER_BACKING : ""}`}>
            <div className="flex items-center gap-3">
              <button
                onClick={goUp}
                className="rounded-full border border-line bg-panel px-3 py-1.5 text-sm shadow-sm backdrop-blur transition hover:bg-foreground/5"
              >
                ← All regions
              </button>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl short:text-lg">{openRegionInfo.label}</h1>
            </div>
            <p className="mt-2 text-sm text-muted short:mt-1">
              {regionCountries(openRegionInfo.key).length} countries.{" "}
              Scroll or pinch to zoom, drag to move. Pick a country to open it.
            </p>
          </div>
        ) : (
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl short:text-lg">Map</h1>
            <p className="mt-1 text-sm text-muted short:hidden">
              {countries.length} countries where you can do your PhD and John can work. Pick a region to zoom in.
            </p>
          </div>
        )}
      </div>

      {/* Legend */}
      {/* Zoom buttons, for a mouse without a wheel (and to get back to the start). */}
      {zoomable && (
        <div className="absolute bottom-4 left-4 z-10 flex flex-col overflow-hidden rounded-xl border border-line bg-panel text-lg leading-none shadow-sm backdrop-blur sm:bottom-6 sm:left-6 short:bottom-3 short:left-3">
          {[
            { label: "Zoom in", text: "+", f: ZOOM_STEP },
            { label: "Zoom out", text: "−", f: 1 / ZOOM_STEP },
          ].map((b) => (
            <button
              key={b.label}
              type="button"
              aria-label={b.label}
              title={b.label}
              onClick={() => {
                clearHover();
                updateZoom((z) => zoomAt(z, areaCentre(), b.f));
              }}
              className="flex size-9 items-center justify-center border-b border-line transition last:border-b-0 hover:bg-foreground/5"
            >
              {b.text}
            </button>
          ))}
          {zoomed && (
            <button
              type="button"
              aria-label="Reset zoom"
              title="Reset zoom"
              onClick={() => setUserZoom(null)}
              className="flex size-9 items-center justify-center text-xs transition hover:bg-foreground/5"
            >
              ⟲
            </button>
          )}
        </div>
      )}

      {/* Legend: a strip under the panels in the overview. The overview is fit above it. */}
      <div ref={legendRef} className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-4 short:px-3 short:pb-2">
        {!sel && !region && (
          <ul className="pointer-events-auto flex flex-wrap justify-center gap-x-4 gap-y-1 rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-sm backdrop-blur sm:text-sm short:py-1.5 short:text-xs">
            {(Object.keys(BASIS_INFO) as Basis[]).map((b) => (
              <li key={b} className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="inline-block size-2.5 rounded-full"
                  style={{ background: BASIS_COLOR[b] }}
                />
                <span>{BASIS_INFO[b].label}</span>
                <span className="text-muted">{counts[b] ?? 0}</span>
              </li>
            ))}
            <li className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block size-2.5 rounded-full"
                style={{ background: EMPTY_FILL }}
              />
              <span>None left (or none yet)</span>
              <span className="text-muted">{emptyCount}</span>
            </li>
          </ul>
        )}
      </div>
    </div>
  );
}
