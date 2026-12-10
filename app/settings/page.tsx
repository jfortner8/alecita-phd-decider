import type { Metadata } from "next";
import ThemeSwitcher from "@/components/theme/ThemeSwitcher";

export const metadata: Metadata = { title: "Settings · Alecita PhD Tracker" };

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <section className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-panel p-5">
        <div>
          <div className="font-medium">Appearance</div>
          <div className="text-sm text-muted">Light, dark, or follow your system.</div>
        </div>
        <ThemeSwitcher />
      </section>
    </div>
  );
}
