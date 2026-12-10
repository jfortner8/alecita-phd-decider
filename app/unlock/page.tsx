import type { Metadata } from "next";
import UnlockForm from "./UnlockForm";

export const metadata: Metadata = { title: "Unlock · Alecita PhD Tracker" };

export default function UnlockPage() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="w-full max-w-xs rounded-xl border border-line bg-panel p-6">
        <h1 className="text-lg font-semibold tracking-tight">Hi Alecita</h1>
        <p className="mt-1 text-sm text-muted">
          Enter the passcode once and this device will remember it.
        </p>
        <UnlockForm />
      </div>
    </div>
  );
}
