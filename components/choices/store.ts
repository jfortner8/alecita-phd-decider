"use client";

import { useSyncExternalStore } from "react";
import { OUTSIDE_TOP } from "@/data/universities";
import { AUTO_REASON, EMPTY_CHOICE, KEPT, type Choice, type ChoiceMap, type ChoicePatch } from "@/lib/choices";

/**
 * Client-side copy of her choices. Loaded once from /api/choices (and
 * localStorage, so it paints instantly), refreshed whenever the tab regains
 * focus so edits from another device show up, and updated optimistically.
 */

type State = { map: ChoiceMap; ready: boolean; loadError: boolean; saveError: boolean };

const CACHE_KEY = "choices-v1";
const SERVER_STATE: State = { map: {}, ready: false, loadError: false, saveError: false };

let state: State = SERVER_STATE;
let started = false;
const listeners = new Set<() => void>();
/** Bumped on every write, so a fetch that raced a write doesn't clobber it. */
let writeSeq = 0;
let inFlight = 0;

function set(next: Partial<State>) {
  state = { ...state, ...next };
  if (next.map) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(state.map));
    } catch {}
  }
  for (const l of listeners) l();
}

async function refresh() {
  const seq = writeSeq;
  try {
    const res = await fetch("/api/choices", { cache: "no-store" });
    if (res.status === 401) {
      // Outside React, so no router; a full load also re-runs the proxy.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = `/unlock?next=${encodeURIComponent(window.location.pathname)}`;
      return;
    }
    if (!res.ok) throw new Error(String(res.status));
    const map = (await res.json()) as ChoiceMap;
    if (seq === writeSeq && inFlight === 0) set({ map, ready: true, loadError: false });
  } catch {
    set({ ready: true, loadError: true });
  }
}

function start() {
  // Before the passcode there's nothing to load (and a 401 would loop back here).
  if (started || window.location.pathname.startsWith("/unlock")) return;
  started = true;
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) state = { ...state, map: JSON.parse(cached), ready: true };
  } catch {}
  void refresh();
  window.addEventListener("focus", () => void refresh());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refresh();
  });
}

function subscribe(cb: () => void) {
  start();
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Saves a change. Resolves true once the server has it. */
export async function updateChoice(id: string, patch: ChoicePatch) {
  writeSeq++;
  inFlight++;
  set({ map: { ...state.map, [id]: { ...EMPTY_CHOICE, ...state.map[id], ...patch } } });
  try {
    const res = await fetch(`/api/choices/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(String(res.status));
    set({ saveError: false });
    return true;
  } catch {
    set({ saveError: true });
    return false;
  } finally {
    inFlight--;
    // On failure, the server's copy is the truth again.
    if (inFlight === 0 && state.saveError) void refresh();
  }
}

/**
 * A school's choice as the app shows it: schools outside every top 500 are
 * ruled out as "Just not good enough" unless she restored them (stored as KEPT).
 */
export function choiceFor(map: ChoiceMap, id: string): Choice {
  const c = map[id] ?? EMPTY_CHOICE;
  if (c.ruledOut === KEPT) return { ...c, ruledOut: null };
  if (!c.ruledOut && OUTSIDE_TOP.has(id)) return { ...c, ruledOut: AUTO_REASON };
  return c;
}

/** What "Restore" saves: schools outside the top 500 need KEPT to stay in. */
export const restoredValue = (id: string) => (OUTSIDE_TOP.has(id) ? KEPT : null);

export function useChoices() {
  const s = useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
  return {
    choices: s.map,
    ready: s.ready,
    error: s.saveError
      ? "Couldn't save that change. Check your connection and try again."
      : s.loadError
        ? "Couldn't load your saved choices."
        : null,
    get: (id: string): Choice => choiceFor(s.map, id),
  };
}
