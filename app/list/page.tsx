import type { Metadata } from "next";
import UniversityList from "@/components/list/UniversityList";
import { UNIVERSITIES } from "@/data/universities";

export const metadata: Metadata = { title: "List · Alecita PhD Tracker" };

export default function ListPage() {
  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Universities</h1>
      <p className="mt-1 text-sm text-muted">
        The universities she&apos;s considering, with rankings from THE, ARWU, US News and QS Latin America.
        Details from Wikidata, ROR, GHSL, Natural Earth, HydroLAKES, Meteostat and WorldClim.
      </p>

      {UNIVERSITIES.length === 0 ? (
        <p className="mt-10 rounded-xl border border-dashed border-line p-8 text-center text-muted">
          No universities yet.
        </p>
      ) : (
        <UniversityList universities={UNIVERSITIES} />
      )}
    </div>
  );
}
