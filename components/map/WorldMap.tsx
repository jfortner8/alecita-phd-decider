"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { BASIS_INFO, type Basis } from "@/data/countries";
import { RANKING_SOURCES, REGIONAL_SOURCES, formatRank } from "@/data/universities";
import type { MapCountry, MapData, MapInset, MapPin, MapState } from "@/lib/geo";
import { FavoriteButton, Notes, RuleOut, STAR_PATH, StarIcon } from "@/components/choices/SchoolActions";
import { useChoices } from "@/components/choices/store";
import { SchoolFacts, factLines, host, languageFlag } from "@/components/choices/SchoolFacts";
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
/** Where a selected state is fit (view coordinates); insets are hidden then. */
const STATE_AREA = { x: 40, y: 230, w: VIEW_W - 80, h: 640 };
const EMPTY_FILL = "var(--empty)";
/** Hover id for "all of Europe" in the overview, where Europe opens as one. */
const EUROPE_KEY = "region:europe";
/**
 * The Europe view's zoom. Fitting all of Europe barely enlarges it (it's
 * already nearly full-height in the overview), so it zooms further and pans.
 */
const EUROPE_ZOOM = 2;
/** Gap between the map and the screen edges / header in the Europe view. */
const EUROPE_MARGIN = 20;
/** Pointer travel (px) before a press on the Europe view counts as a drag, not a click. */
const DRAG_THRESHOLD = 5;
/**
 * Pins and clusters are sized in view units, so on a phone (where the whole
 * 1600-wide view is ~375px) they'd shrink to specks. Below this many screen
 * pixels per view unit they're scaled up to compensate, by at most UI_MAX.
 */
const UI_MIN_PX = 0.55;
const UI_MAX = 3;
/** Below this map width (px) the school card becomes a sheet along the bottom. */
const NARROW_PX = 640;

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
type Box = { x: number; y: number; w: number; h: number };
type Transform = { k: number; tx: number; ty: number };
const IDENTITY: Transform = { k: 1, tx: 0, ty: 0 };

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
  const { countries, pins } = data;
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
  /** A school's card, opened by clicking its pin (holds favorite / rule out / notes). */
  const [card, setCard] = useState<{ pin: MapPin; x: number; y: number; w: number; h: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  /** Visible map area (view units) when a cluster was opened; its pins stay inside. */
  const [spreadArea, setSpreadArea] = useState<Area | null>(null);
  /** Europe opened as a whole: a zoom level between the overview and a country. */
  const [europe, setEurope] = useState(false);
  /** How far the Europe view has been dragged from its starting spot (view units). */
  const [pan, setPan] = useState({ x: 0, y: 0 });
  /** True while dragging or wheel-scrolling, so the map follows without easing. */
  const [panning, setPanning] = useState(false);
  /** Map and header size on screen (px), for fitting the Europe view. */
  const [screen, setScreen] = useState<{ w: number; h: number; header: number } | null>(null);
  const drag = useRef<{ x: number; y: number; pan: { x: number; y: number }; moved: boolean } | null>(null);
  /** Set right after a drag so the click that ends it doesn't select a country. */
  const suppressClick = useRef(false);
  const panIdle = useRef<number | undefined>(undefined);

  useEffect(() => {
    const wrap = wrapRef.current;
    const header = headerRef.current;
    if (!wrap || !header) return;
    const ro = new ResizeObserver(() =>
      setScreen({ w: wrap.clientWidth, h: wrap.clientHeight, header: header.offsetHeight }),
    );
    ro.observe(wrap);
    ro.observe(header);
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
  const europeBounds = useMemo((): Bounds => {
    const eu = countries.filter((c) => c.region === "europe");
    return [
      [Math.min(...eu.map((c) => c.bounds[0][0])), Math.min(...eu.map((c) => c.bounds[0][1]))],
      [Math.max(...eu.map((c) => c.bounds[1][0])), Math.max(...eu.map((c) => c.bounds[1][1]))],
    ];
  }, [countries]);
  const europeCount = useMemo(() => countries.filter((c) => c.region === "europe").length, [countries]);
  // The Europe view opens centred on Germany: the middle of the dense part.
  const europeFocus = byIso.DEU?.centroid ?? [
    (europeBounds[0][0] + europeBounds[1][0]) / 2,
    (europeBounds[0][1] + europeBounds[1][1]) / 2,
  ];

  /** Screen px per view unit (the SVG letterboxes), and the letterbox margins in view units. */
  const kS = screen ? Math.min(screen.w / VIEW_W, screen.h / VIEW_H) : 1;
  const ox = screen ? (screen.w / kS - VIEW_W) / 2 : 0;
  const oy = screen ? (screen.h / kS - VIEW_H) / 2 : 0;
  /** Pin / cluster size multiplier (1 on desktop, larger on phones). */
  const u = screen ? Math.min(UI_MAX, Math.max(1, UI_MIN_PX / kS)) : 1;
  const narrow = screen !== null && screen.w < NARROW_PX;

  /**
   * On a tall screen (a phone held upright) the 1600×900 view only fills a
   * band across the middle, so a country is fit into the full height below
   * the header instead of into that band.
   */
  function tallArea(a: Box): Box {
    if (!screen || oy <= 0) return a;
    const y0 = Math.max(-oy + EUROPE_MARGIN, screen.header / kS - oy);
    const y1 = VIEW_H + oy - EUROPE_MARGIN;
    return y1 - y0 > a.h ? { x: a.x, y: y0, w: a.w, h: y1 - y0 } : a;
  }

  /**
   * The Europe view's transform for a given pan, and that pan clamped so
   * Europe's edges can be dragged to the screen's edges but no further.
   */
  function europeView(want: { x: number; y: number }) {
    // The on-screen part of the view (the SVG letterboxes), below the header.
    const a = {
      x0: -ox + EUROPE_MARGIN,
      x1: VIEW_W + ox - EUROPE_MARGIN,
      y0: -oy + (screen ? screen.header / kS : 120),
      y1: VIEW_H + oy - EUROPE_MARGIN,
    };
    const [[x0, y0], [x1, y1]] = europeBounds;
    const fitAll = Math.min((a.x1 - a.x0) / (x1 - x0), (a.y1 - a.y0) / (y1 - y0));
    const k = Math.max(fitAll, EUROPE_ZOOM);
    const axis = (lo: number, hi: number, b0: number, b1: number, focus: number, want: number) => {
      const size = (b1 - b0) * k;
      if (size <= hi - lo) return { t: lo + (hi - lo - size) / 2 - b0 * k, pan: 0 };
      const base = (lo + hi) / 2 - focus * k;
      const t = Math.min(lo - b0 * k, Math.max(hi - b1 * k, base + want));
      return { t, pan: t - base };
    };
    const ax = axis(a.x0, a.x1, x0, x1, europeFocus[0], want.x);
    const ay = axis(a.y0, a.y1, y0, y1, europeFocus[1], want.y);
    return { t: { k, tx: ax.t, ty: ay.t }, pan: { x: ax.pan, y: ay.pan }, kScreen: kS };
  }

  const sel = selected ? byIso[selected] : null;
  const selState = sel?.states.find((s) => s.id === selectedState) ?? null;
  const selInset = sel?.insets.find((i) => i.name === selectedInset) ?? null;
  const t = selState
    ? fit(selState.bounds, tallArea(STATE_AREA), STATE_MAX_ZOOM)
    : sel
      ? fit(sel.bounds, tallArea(sel.zoomArea), COUNTRY_MAX_ZOOM)
      : europe
        ? europeView(pan).t
        : IDENTITY;
  const inEuropeView = europe && !selected;
  // Insets are drawn in view coordinates, so this transform is view → view.
  const insetT = selInset ? fit(selInset.bounds, STATE_AREA, INSET_MAX_ZOOM) : IDENTITY;
  const viewKey = `${selected ?? ""}/${selectedState ?? ""}/${selectedInset ?? ""}`;
  const pinsVisible = settled === viewKey && selected !== null;

  // What's under the mouse: a country in the overview, or a state when zoomed.
  const hov: Hover | null = useMemo(() => {
    if (!hovered) return null;
    if (!sel) return byIso[hovered] ? { kind: "country", country: byIso[hovered] } : null;
    if (selState || selInset) return null;
    // Inset states (Alaska…) are hovered in their side box, so no pop on the main map.
    const state = sel.states.find((s) => s.id === hovered && !s.inset);
    return state ? { kind: "state", country: sel, state } : null;
  }, [hovered, sel, selState, selInset, byIso]);

  const counts = useMemo(() => {
    const out: Partial<Record<Basis, number>> = {};
    for (const c of countries) out[c.basis] = (out[c.basis] ?? 0) + 1;
    return out;
  }, [countries]);
  const emptyCount = countries.filter((c) => !remaining.country[c.iso3]).length;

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
    viewPins,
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
    else setEurope(false);
  }

  // Esc goes up one level: card → open cluster → state or inset → country → Europe → overview.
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

  function openEurope() {
    clearHover();
    setPan({ x: 0, y: 0 });
    setEurope(true);
  }

  /** Brief "follow the pointer" mode for wheel/trackpad panning. */
  function panFor(ms: number) {
    setPanning(true);
    window.clearTimeout(panIdle.current);
    panIdle.current = window.setTimeout(() => setPanning(false), ms);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!inEuropeView || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, pan, moved: false };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = ev.clientX - d.x;
      const dy = ev.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!d.moved) {
        d.moved = true;
        clearHover();
        setPanning(true);
      }
      const { kScreen } = europeView(d.pan);
      setPan(europeView({ x: d.pan.x + dx / kScreen, y: d.pan.y + dy / kScreen }).pan);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (drag.current?.moved) {
        // The click that ends a drag fires right after this; swallow it.
        suppressClick.current = true;
        window.setTimeout(() => (suppressClick.current = false), 0);
        setPanning(false);
      }
      drag.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function onWheel(e: React.WheelEvent) {
    if (!inEuropeView) return;
    const { kScreen } = europeView(pan);
    // Trackpads scroll in both axes; a mouse wheel scrolls Europe up and down.
    setPan(europeView({ x: pan.x - e.deltaX / kScreen, y: pan.y - e.deltaY / kScreen }).pan);
    panFor(150);
  }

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
    if (selInset && p.inset) {
      return { x: p.inset.x * insetT.k + insetT.tx, y: p.inset.y * insetT.k + insetT.ty };
    }
    if (!selState && p.inset) return p.inset;
    return { x: p.x * t.k + t.tx, y: p.y * t.k + t.ty };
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
          const r = wrapRef.current?.getBoundingClientRect();
          if (!r) return;
          clearHover();
          setCard({ pin: p, x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height });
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
        data-pannable={inEuropeView || undefined}
        data-panning={panning || undefined}
        onPointerDown={onPointerDown}
        onWheel={onWheel}
        onClick={() => {
          // A click on open sea goes up from a country, but not out of the
          // Europe view, where water between countries is easy to hit.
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
          style={{ transform: `translate(${t.tx}px, ${t.ty}px) scale(${t.k})` }}
        >
          {countries.map((c) => {
            const isSel = c.iso3 === selected;
            const isEurope = c.region === "europe";
            // Europe view: only Europe stays. Overview: Europe hovers and opens as one.
            const faded = (selected !== null && !isSel) || (inEuropeView && !isEurope);
            const asEurope = isEurope && !europe && !selected;
            const showStates = isSel && c.states.length > 0;
            return (
              <g
                key={c.iso3}
                className="country"
                data-faded={faded || undefined}
                data-selected={isSel || undefined}
                data-has-states={showStates || undefined}
                data-hovered={
                  !selected && (c.iso3 === hovered || (asEurope && hovered === EUROPE_KEY))
                    ? true
                    : undefined
                }
                style={{ "--fill": countryFill(c) } as CSSProperties}
                {...(selected ? {} : hoverHandlers(asEurope ? EUROPE_KEY : c.iso3))}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressClick.current || selected) return;
                  if (asEurope) openEurope();
                  else selectCountry(c.iso3);
                }}
              >
                <path d={c.d} className="country-shape" />
                {c.dOverviewOnly && <path d={c.dOverviewOnly} className="overview-only" />}
                {!selected && sizeOf(c.bounds) * t.k < 10 * u && (
                  <circle cx={c.centroid[0]} cy={c.centroid[1]} r={(8 * u) / t.k} className="hit" />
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
                        {!selectedState && sizeOf(s.bounds) * t.k < 10 * u && (
                          <circle
                            cx={s.centroid[0]}
                            cy={s.centroid[1]}
                            r={(8 * u) / t.k}
                            className="hit"
                          />
                        )}
                      </g>
                    );
                  })}
              </g>
            );
          })}

          {hov && (
            <g
              key={hov.kind === "state" ? hov.state.id : hov.country.iso3}
              className="hover-pop"
              style={
                {
                  "--fill":
                    hov.kind === "state"
                      ? stateFill(hov.country, hov.state)
                      : countryFill(hov.country),
                  "--pop": popScale(
                    sizeOf(hov.kind === "state" ? hov.state.bounds : hov.country.bounds) * t.k,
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
            if (selInset && !isSel) return null;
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
                    transform: `translate(${insetT.tx}px, ${insetT.ty}px) scale(${insetT.k})`,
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
        (hoveredPin || hoveredGroup || hov || hovered === EUROPE_KEY || (sel && !selState && hovered)) && (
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
              {languageFlag(hoveredPin.facts) && (
                <div className="mt-1.5 rounded bg-[var(--star)]/15 px-1.5 py-0.5 text-xs font-medium">
                  Courses mainly in {languageFlag(hoveredPin.facts)}
                </div>
              )}
              <div className="mt-1.5 space-y-0.5 text-xs tabular-nums">
                {factLines(hoveredPin.facts).map((l) => (
                  <div key={l}>{l}</div>
                ))}
                {hoveredPin.website && <div className="text-muted">{host(hoveredPin.website)}</div>}
              </div>
              <div className="mt-1 text-xs text-muted">Click for website, details, favorite, rule out &amp; notes</div>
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
          ) : hovered === EUROPE_KEY ? (
            <>
              <div className="font-medium">Europe</div>
              <div className="text-xs text-muted">
                {europeCount} countries ·{" "}
                {plural(
                  countries
                    .filter((c) => c.region === "europe")
                    .reduce((n, c) => n + (remaining.country[c.iso3] ?? 0), 0),
                )}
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

      {card && (
        <div
          className={`absolute z-30 overflow-y-auto rounded-xl border border-line bg-panel p-4 text-sm shadow-xl backdrop-blur ${
            narrow ? "inset-x-2 bottom-2 max-h-[75%]" : "w-80"
          }`}
          style={
            narrow
              ? undefined
              : {
                  left: Math.max(8, Math.min(card.x - 160, card.w - 328)),
                  // Opens away from the pin, and scrolls if it's taller than the room left.
                  ...(card.y > card.h / 2
                    ? { bottom: card.h - card.y + 16, maxHeight: card.y - 24 }
                    : { top: card.y + 16, maxHeight: card.h - card.y - 24 }),
                }
          }
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{card.pin.name}</div>
              <div className="text-xs text-muted">{card.pin.city}</div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs tabular-nums">
                {RANKING_SOURCES.map((s) => (
                  <span key={s.key} className="whitespace-nowrap">
                    <span className="text-muted">{s.label}</span> {formatRank(card.pin.rankings[s.key])}
                  </span>
                ))}
              </div>
            </div>
            <FavoriteButton id={card.pin.universityId} />
            <button
              type="button"
              onClick={() => setCard(null)}
              aria-label="Close"
              className="rounded-md p-1.5 text-muted transition hover:bg-foreground/5 hover:text-foreground"
            >
              ✕
            </button>
          </div>
          <div className="mt-3 border-t border-line pt-3">
            <SchoolFacts website={card.pin.website} facts={card.pin.facts} />
          </div>
          <div className="mt-3">
            <RuleOut id={card.pin.universityId} />
          </div>
          <div className="mt-3">
            <Notes key={card.pin.universityId} id={card.pin.universityId} />
          </div>
        </div>
      )}

      {/* Header */}
      <div
        ref={headerRef}
        className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4 sm:p-6"
      >
        {sel ? (
          <div className="pointer-events-auto max-w-xl">
            <div className="flex items-center gap-3">
              <button
                onClick={goUp}
                className="rounded-full border border-line bg-panel px-3 py-1.5 text-sm shadow-sm backdrop-blur transition hover:bg-foreground/5"
              >
                ← {selState || selInset ? sel.name : europe ? "Europe" : "All countries"}
              </button>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                {selInset ? selInset.name : selState ? selState.name : sel.name}
              </h1>
            </div>
            <div className="mt-2 text-[13px] sm:mt-3 sm:text-sm">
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
              <p className="mt-1.5 text-foreground/85">{sel.studyNote}</p>
              <p className="mt-0.5 text-muted">{sel.workNote}</p>
            </div>
          </div>
        ) : europe ? (
          <div className="pointer-events-auto">
            <div className="flex items-center gap-3">
              <button
                onClick={goUp}
                className="rounded-full border border-line bg-panel px-3 py-1.5 text-sm shadow-sm backdrop-blur transition hover:bg-foreground/5"
              >
                ← All countries
              </button>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Europe</h1>
            </div>
            <p className="mt-2 text-sm text-muted">
              {europeCount} countries. Drag to move around, pick a country to zoom in.
            </p>
          </div>
        ) : (
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Map</h1>
            <p className="mt-1 text-sm text-muted">
              {countries.length} countries where you can do your PhD and John can work.
            </p>
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="absolute inset-x-4 bottom-4 z-10 sm:inset-x-auto sm:bottom-6 sm:left-6 sm:max-w-sm">
        {/* Hidden in the Europe view, where it would sit on Spain and Portugal. */}
        {!sel && !europe && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 rounded-xl border border-line bg-panel p-3 text-xs shadow-sm backdrop-blur sm:block sm:space-y-1.5 sm:p-4 sm:text-sm">
            {(Object.keys(BASIS_INFO) as Basis[]).map((b) => (
              <li key={b} className="flex items-center gap-1.5 whitespace-nowrap sm:gap-2">
                <span
                  className="inline-block size-2.5 rounded-full"
                  style={{ background: BASIS_COLOR[b] }}
                />
                <span>{BASIS_INFO[b].label}</span>
                <span className="text-muted">{counts[b] ?? 0}</span>
              </li>
            ))}
            <li className="flex items-center gap-1.5 whitespace-nowrap sm:gap-2 sm:border-t sm:border-line sm:pt-1.5">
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
