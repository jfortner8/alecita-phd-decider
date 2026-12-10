/**
 * Her per-school decisions: rule out, favorite, notes. Shared by the client
 * store (components/choices/ChoicesProvider) and the API (app/api/choices).
 */

/**
 * Why a school was ruled out. To add one, append it here; the key is what's
 * stored, so never change an existing key (labels are free to change).
 */
export const RULE_OUT_REASONS = [
  { key: "no-program", label: "No proper degree program" },
  { key: "not-good-enough", label: "Just not good enough" },
  { key: "geography", label: "Geographically not good enough" },
  { key: "climate", label: "Climate not good enough" },
] as const;

/** Not a choice she makes: schools outside every top 500 start out hidden with this reason. */
export const AUTO_HIDE = { key: "outside-top-500", label: "Not in the top 500 of any ranking" } as const;

/** Stored when she restores an auto-hidden school, so it stays in the running. */
export const KEPT = "kept";

export type ReasonKey = (typeof RULE_OUT_REASONS)[number]["key"];

/** A reason removed from the list above still hides its schools, shown by key. */
export function reasonLabel(key: string) {
  if (key === AUTO_HIDE.key) return AUTO_HIDE.label;
  return RULE_OUT_REASONS.find((r) => r.key === key)?.label ?? key;
}

export type Choice = {
  favorite: boolean;
  /**
   * Reason key, or null when the school is still in the running. Stored, it
   * can also be KEPT; the store turns that (and auto-hiding) into what to show.
   */
  ruledOut: string | null;
  notes: string;
};

export const EMPTY_CHOICE: Choice = { favorite: false, ruledOut: null, notes: "" };

/** Keyed by University.id; schools she hasn't touched are absent. */
export type ChoiceMap = Record<string, Choice>;

export type ChoicePatch = Partial<Choice>;

export const MAX_NOTES = 20_000;

/** Validates a PATCH body; returns null if it's malformed. */
export function parsePatch(body: unknown): ChoicePatch | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const out: ChoicePatch = {};
  if ("favorite" in b) {
    if (typeof b.favorite !== "boolean") return null;
    out.favorite = b.favorite;
  }
  if ("ruledOut" in b) {
    if (b.ruledOut !== null && b.ruledOut !== KEPT && !RULE_OUT_REASONS.some((r) => r.key === b.ruledOut)) {
      return null;
    }
    out.ruledOut = b.ruledOut as string | null;
  }
  if ("notes" in b) {
    if (typeof b.notes !== "string" || b.notes.length > MAX_NOTES) return null;
    out.notes = b.notes;
  }
  return Object.keys(out).length ? out : null;
}
