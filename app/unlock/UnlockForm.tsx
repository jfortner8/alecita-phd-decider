"use client";

import { useActionState } from "react";
import { unlock } from "./actions";

export default function UnlockForm() {
  const [state, action, pending] = useActionState(unlock, undefined);

  return (
    <form action={action} className="mt-6 flex flex-col gap-3">
      <input
        name="passcode"
        type="password"
        autoFocus
        autoComplete="current-password"
        placeholder="Passcode"
        aria-label="Passcode"
        className="rounded-lg border border-line bg-background px-3 py-2 outline-none focus:border-foreground/40"
      />
      {state?.error && <p className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Checking…" : "Unlock"}
      </button>
    </form>
  );
}
