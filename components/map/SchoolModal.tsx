"use client";

import { useEffect, useRef } from "react";
import { RANKING_SOURCES, REGIONAL_SOURCES, formatRank } from "@/data/universities";
import type { MapPin } from "@/lib/geo";
import { FavoriteButton, Notes, RuleOut } from "@/components/choices/SchoolActions";
import { SchoolFacts } from "@/components/choices/SchoolFacts";

/**
 * A school's full window, opened by clicking its pin: every detail on the
 * left, her decisions (rule out, notes) on the right. On a phone it's a sheet
 * rising from the bottom. Esc is handled by the map, which closes this first.
 */
export function SchoolModal({ pin, onClose }: { pin: MapPin; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, [pin.universityId]);

  return (
    <div className="school-modal fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div className="school-modal-backdrop absolute inset-0 bg-black/40" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="school-modal-title"
        className="school-modal-panel relative flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-background shadow-2xl sm:max-h-[min(85dvh,52rem)] sm:max-w-3xl sm:rounded-2xl outline-none"
      >
        <header className="flex items-start gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id="school-modal-title" className="text-lg leading-snug font-semibold">
              {pin.name}
            </h2>
            <div className="text-sm text-muted">{pin.city}</div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
              {RANKING_SOURCES.map((s) => (
                <span key={s.key} className="whitespace-nowrap">
                  <span className="text-muted">{s.label}</span> {formatRank(pin.rankings[s.key])}
                </span>
              ))}
              {REGIONAL_SOURCES.filter((s) => pin.rankings[s.key]).map((s) => (
                <span key={s.key} className="whitespace-nowrap">
                  <span className="text-muted">{s.label}</span> {formatRank(pin.rankings[s.key])}
                </span>
              ))}
            </div>
          </div>
          <FavoriteButton id={pin.universityId} />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-muted transition hover:bg-foreground/5 hover:text-foreground"
          >
            <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[1fr_17rem]">
          <div className="px-5 py-5 sm:px-6">
            <SchoolFacts website={pin.website} facts={pin.facts} />
          </div>
          <aside className="space-y-4 border-t border-line px-5 py-5 sm:px-6 md:border-t-0 md:border-l">
            <h3 className="text-[11px] font-semibold tracking-wide text-muted uppercase">Your call</h3>
            <RuleOut id={pin.universityId} />
            <Notes key={pin.universityId} id={pin.universityId} />
          </aside>
        </div>
      </div>
    </div>
  );
}
