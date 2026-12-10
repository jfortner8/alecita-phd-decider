"use client";

import { useEffect, useRef, useState } from "react";
import { AUTO_HIDE, RULE_OUT_REASONS, reasonLabel, MAX_NOTES } from "@/lib/choices";
import { restoredValue, updateChoice, useChoices } from "./store";

const NOTES_DEBOUNCE_MS = 600;

export const STAR_PATH = "m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8L12 3Z";

export function StarIcon({ filled, className = "size-4" }: { filled: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        d={STAR_PATH}
        fill={filled ? "var(--star)" : "none"}
        stroke={filled ? "var(--star)" : "currentColor"}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FavoriteButton({ id, className = "" }: { id: string; className?: string }) {
  const { get } = useChoices();
  const fav = get(id).favorite;
  return (
    <button
      type="button"
      onClick={() => void updateChoice(id, { favorite: !fav })}
      aria-pressed={fav}
      title={fav ? "Unfavorite" : "Favorite"}
      className={`rounded-md p-1.5 text-muted transition hover:bg-foreground/5 hover:text-foreground ${className}`}
    >
      <StarIcon filled={fav} />
      <span className="sr-only">{fav ? "Unfavorite" : "Favorite"}</span>
    </button>
  );
}

/** "Rule out" with a reason, or, once ruled out, the reason and a Restore button. */
export function RuleOut({ id }: { id: string }) {
  const { get } = useChoices();
  const [open, setOpen] = useState(false);
  const ruledOut = get(id).ruledOut;

  if (ruledOut) {
    return (
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">
          {ruledOut === AUTO_HIDE.key ? "Hidden: not in the top 500 of any ranking" : `Ruled out: ${reasonLabel(ruledOut)}`}
        </span>
        <button
          type="button"
          onClick={() => void updateChoice(id, { ruledOut: restoredValue(id) })}
          className="rounded-md border border-line px-2.5 py-1 text-xs font-medium transition hover:bg-foreground/5"
        >
          Restore
        </button>
      </div>
    );
  }
  return (
    <div className="text-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs font-medium transition hover:bg-foreground/5"
      >
        Rule out
        <svg viewBox="0 0 24 24" className={`size-3.5 transition ${open ? "rotate-180" : ""}`} aria-hidden>
          <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-1">
          {RULE_OUT_REASONS.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => {
                setOpen(false);
                void updateChoice(id, { ruledOut: r.key });
              }}
              className="rounded-md px-2.5 py-1.5 text-left text-sm transition hover:bg-foreground/5"
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Free-form notes, saved shortly after she stops typing. */
export function Notes({ id, autoFocus = false }: { id: string; autoFocus?: boolean }) {
  const { get } = useChoices();
  const saved = get(id).notes;
  /** What she's typed but isn't confirmed saved yet; null shows the saved notes. */
  const [draft, setDraft] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<string | null>(null);

  async function save(text: string) {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setStatus("saving");
    const ok = await updateChoice(id, { notes: text });
    // Only settle if nothing newer was typed meanwhile.
    if (latest.current === text) {
      setStatus(ok ? "saved" : "error");
      if (ok) {
        setDraft(null);
        latest.current = null;
      }
    }
  }

  // Save anything pending when the card or row closes.
  useEffect(
    () => () => {
      if (timer.current !== undefined && latest.current !== null) {
        window.clearTimeout(timer.current);
        void updateChoice(id, { notes: latest.current });
      }
    },
    [id],
  );

  return (
    <div>
      <textarea
        value={draft ?? saved}
        autoFocus={autoFocus}
        maxLength={MAX_NOTES}
        rows={4}
        placeholder="Notes…"
        aria-label="Notes"
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          latest.current = text;
          setStatus("idle");
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void save(text), NOTES_DEBOUNCE_MS);
        }}
        onBlur={() => {
          if (timer.current !== undefined && latest.current !== null) void save(latest.current);
        }}
        className="block w-full resize-y rounded-lg border border-line bg-background px-3 py-2 text-sm outline-none focus:border-foreground/40"
      />
      <div className="mt-1 h-4 text-right text-xs text-muted" aria-live="polite">
        {status === "saving" && "Saving…"}
        {status === "saved" && "Saved"}
        {status === "error" && <span className="text-red-600 dark:text-red-400">Not saved</span>}
      </div>
    </div>
  );
}

/** Shows a save/load problem anywhere in the app. */
export function ChoicesStatus() {
  const { error } = useChoices();
  if (!error) return null;
  return (
    <div
      role="alert"
      className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-800 shadow-lg dark:border-red-900 dark:bg-red-950 dark:text-red-200"
    >
      {error}
    </div>
  );
}
