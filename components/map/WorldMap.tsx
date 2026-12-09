"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { BASIS_INFO, type Basis } from "@/data/countries";
import type { MapCountry, MapData, MapPin } from "@/lib/geo";
import { BASIS_COLOR } from "./basis";

const VIEW_W = 1600;
const VIEW_H = 900;
const ZOOM_MS = 750;
const MAX_ZOOM = 40;

// Map pin: a circular head holding the logo, tapering to a point at (0, 0).
const PIN_HEAD_R = 32;
const PIN_HEAD_Y = 50; // head centre above the tip
const PIN_LOGO_R = 26;
const PIN_PATH = (() => {
  // Tangent points where the sides leave the circle toward the tip.
  const d = PIN_HEAD_Y;
  const r = PIN_HEAD_R;
  const a = Math.asin(r / d);
  const tx = r * Math.cos(a);
  const ty = -d + r * Math.sin(a);
  return `M0 0 L${-tx} ${ty} A${r} ${r} 0 1 1 ${tx} ${ty} Z`;
})();

type Transform = { k: number; tx: number; ty: number };
const IDENTITY: Transform = { k: 1, tx: 0, ty: 0 };

function zoomTo(c: MapCountry): Transform {
  const [[x0, y0], [x1, y1]] = c.bounds;
  const bw = Math.max(x1 - x0, 0.01);
  const bh = Math.max(y1 - y0, 0.01);
  const a = c.zoomArea;
  const k = Math.min(a.w / bw, a.h / bh, MAX_ZOOM);
  return {
    k,
    tx: a.x + (a.w - bw * k) / 2 - x0 * k,
    ty: a.y + (a.h - bh * k) / 2 - y0 * k,
  };
}

function sizeOf(c: MapCountry) {
  const [[x0, y0], [x1, y1]] = c.bounds;
  return Math.max(x1 - x0, y1 - y0);
}

/** Small countries pop more so they're readable on hover. */
function popScale(c: MapCountry) {
  const s = sizeOf(c);
  if (s < 12) return 2.4;
  if (s < 30) return 1.5;
  if (s < 80) return 1.22;
  return 1.08;
}

export default function WorldMap({ data }: { data: MapData }) {
  const { countries, pins } = data;
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; w: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const byIso = useMemo(
    () => Object.fromEntries(countries.map((c) => [c.iso3, c])),
    [countries],
  );
  const sel = selected ? byIso[selected] : null;
  const hov = hovered && !selected ? byIso[hovered] : null;
  const t = sel ? zoomTo(sel) : IDENTITY;
  const pinsVisible = settled !== null && settled === selected;

  const counts = useMemo(() => {
    const out: Partial<Record<Basis, number>> = {};
    for (const c of countries) out[c.basis] = (out[c.basis] ?? 0) + 1;
    return out;
  }, [countries]);

  const selPins = sel ? pins.filter((p) => p.countryIso3 === sel.iso3) : [];

  // Show pins once the zoom transition has finished.
  useEffect(() => {
    if (!selected) return;
    const id = window.setTimeout(() => setSettled(selected), ZOOM_MS);
    return () => window.clearTimeout(id);
  }, [selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function select(iso3: string) {
    setHovered(null);
    setTip(null);
    setSettled(null);
    setSelected(iso3);
  }

  function moveTip(e: React.MouseEvent) {
    const r = wrapRef.current?.getBoundingClientRect();
    if (r) setTip({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width });
  }

  function pinXY(p: MapPin) {
    return p.space === "view"
      ? { x: p.x, y: p.y }
      : { x: p.x * t.k + t.tx, y: p.y * t.k + t.ty };
  }

  return (
    <div ref={wrapRef} className="map-canvas relative h-full w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="xMidYMid meet"
        className="absolute inset-0 h-full w-full"
        onClick={() => selected && setSelected(null)}
        role="img"
        aria-label="Map of eligible countries"
      >
        <g
          className="map-zoom"
          style={{ transform: `translate(${t.tx}px, ${t.ty}px) scale(${t.k})` }}
        >
          {countries.map((c) => {
            const isSel = c.iso3 === selected;
            const faded = selected !== null && !isSel;
            const tiny = sizeOf(c) < 10;
            return (
              <g
                key={c.iso3}
                className="country"
                data-faded={faded || undefined}
                data-selected={isSel || undefined}
                data-hovered={c.iso3 === hovered && !selected ? true : undefined}
                style={{ "--fill": BASIS_COLOR[c.basis] } as CSSProperties}
                onMouseEnter={(e) => {
                  if (selected) return;
                  setHovered(c.iso3);
                  moveTip(e);
                }}
                onMouseMove={(e) => !selected && moveTip(e)}
                onMouseLeave={() => {
                  setHovered((h) => (h === c.iso3 ? null : h));
                  setTip(null);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!selected) select(c.iso3);
                }}
              >
                <path d={c.d} />
                {c.dOverviewOnly && <path d={c.dOverviewOnly} className="overview-only" />}
                {tiny && (
                  <circle cx={c.centroid[0]} cy={c.centroid[1]} r={8} className="hit" />
                )}
              </g>
            );
          })}

          {hov && (
            <g
              key={hov.iso3}
              className="hover-pop"
              style={
                {
                  "--fill": BASIS_COLOR[hov.basis],
                  "--pop": popScale(hov),
                  transformOrigin: `${(hov.bounds[0][0] + hov.bounds[1][0]) / 2}px ${
                    (hov.bounds[0][1] + hov.bounds[1][1]) / 2
                  }px`,
                } as CSSProperties
              }
            >
              <path d={hov.d} />
              {hov.dOverviewOnly && <path d={hov.dOverviewOnly} />}
            </g>
          )}
        </g>

        {sel &&
          sel.insets.map((inset, i) => (
            <g
              key={`${sel.iso3}-${inset.name}`}
              className="inset"
              style={
                {
                  "--fill": BASIS_COLOR[sel.basis],
                  animationDelay: `${ZOOM_MS * 0.5 + i * 60}ms`,
                } as CSSProperties
              }
              onClick={(e) => e.stopPropagation()}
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
              <path d={inset.d} />
            </g>
          ))}

        <defs>
          {/* userSpaceOnUse: resolved in each pin's own (translated) coordinates. */}
          <clipPath id="pin-logo-clip" clipPathUnits="userSpaceOnUse">
            <circle cx={0} cy={-PIN_HEAD_Y} r={PIN_LOGO_R} />
          </clipPath>
        </defs>

        {pinsVisible &&
          selPins.map((p, i) => {
            const { x, y } = pinXY(p);
            return (
              <g
                key={p.universityId}
                className="pin"
                transform={`translate(${x} ${y})`}
                style={{ animationDelay: `${i * 90}ms` }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Tip sits exactly on the university's location. */}
                <g className="pin-body">
                  <path d={PIN_PATH} className="pin-shape" />
                  <image
                    href={p.logo}
                    x={-PIN_LOGO_R}
                    y={-PIN_HEAD_Y - PIN_LOGO_R}
                    width={PIN_LOGO_R * 2}
                    height={PIN_LOGO_R * 2}
                    clipPath="url(#pin-logo-clip)"
                    preserveAspectRatio="xMidYMid slice"
                  />
                  <text y={-PIN_HEAD_Y - PIN_HEAD_R - 14} className="pin-label">
                    {p.name}
                  </text>
                </g>
              </g>
            );
          })}
      </svg>

      {/* Tooltip */}
      {hov && tip && (
        <div
          className="pointer-events-none absolute z-20 rounded-lg border border-line bg-panel px-3 py-2 text-sm shadow-lg backdrop-blur"
          style={
            tip.x > tip.w - 220
              ? { right: tip.w - tip.x + 14, top: tip.y + 14 }
              : { left: tip.x + 14, top: tip.y + 14 }
          }
        >
          <div className="font-medium">{hov.name}</div>
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <span
              className="inline-block size-2 rounded-full"
              style={{ background: BASIS_COLOR[hov.basis] }}
            />
            {hov.basisLabel}
          </div>
        </div>
      )}

      {/* Header */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-6">
        {sel ? (
          <div className="pointer-events-auto max-w-xl">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelected(null)}
                className="rounded-full border border-line bg-panel px-3 py-1.5 text-sm shadow-sm backdrop-blur transition hover:bg-foreground/5"
              >
                ← All countries
              </button>
              <h1 className="text-2xl font-semibold tracking-tight">{sel.name}</h1>
            </div>
            <div className="mt-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex items-center gap-1.5 font-medium">
                  <span
                    className="inline-block size-2.5 rounded-full"
                    style={{ background: BASIS_COLOR[sel.basis] }}
                  />
                  {sel.basisLabel}
                </span>
                <span className="text-muted">
                  {selPins.length === 0
                    ? "No universities added here yet"
                    : `${selPins.length} ${selPins.length === 1 ? "university" : "universities"}`}
                </span>
              </div>
              <p className="mt-1.5 text-foreground/85">{sel.studyNote}</p>
              <p className="mt-0.5 text-muted">{sel.workNote}</p>
            </div>
          </div>
        ) : (
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Map</h1>
            <p className="mt-1 text-sm text-muted">
              {countries.length} countries where you can do your PhD and John can work.
            </p>
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="absolute bottom-6 left-6 z-10 max-w-sm">
        {!sel && (
          <ul className="space-y-1.5 rounded-xl border border-line bg-panel p-4 text-sm shadow-sm backdrop-blur">
            {(Object.keys(BASIS_INFO) as Basis[]).map((b) => (
              <li key={b} className="flex items-center gap-2">
                <span
                  className="inline-block size-2.5 rounded-full"
                  style={{ background: BASIS_COLOR[b] }}
                />
                <span>{BASIS_INFO[b].label}</span>
                <span className="text-muted">{counts[b] ?? 0}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
