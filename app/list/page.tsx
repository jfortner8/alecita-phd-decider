import type { Metadata } from "next";
import UniversityList from "@/components/list/UniversityList";
import { OUTSIDE_TOP, UNIVERSITIES } from "@/data/universities";

export const metadata: Metadata = { title: "List · Alecita PhD Tracker" };

export default function ListPage() {
  const countryCount = new Set(UNIVERSITIES.map((u) => u.countryIso3)).size;

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Universities</h1>
      <p className="mt-1 text-sm text-muted">
        {UNIVERSITIES.length} {UNIVERSITIES.length === 1 ? "university" : "universities"} across{" "}
        {countryCount} {countryCount === 1 ? "country" : "countries"}: everything in the top
        1,500 of THE 2027 or US News 2026–27, or in ARWU 2026 (which only publishes 1,000). A dash
        means not on that list. None of the three ranks any Dominican university, so for the
        Dominican Republic we
        list every university in QS Latin America &amp; The Caribbean 2027 or in THE&apos;s data
        (&ldquo;unranked&rdquo;: it sent THE data but wasn&apos;t ranked). A few are hand-picked
        past the cutoff, like the University of Liechtenstein, the country&apos;s only university.
        {" "}The {OUTSIDE_TOP.size} that aren&apos;t in the top 500 of any of these lists start out
        ruled out as &ldquo;just not good enough&rdquo;; restore any of them to bring it back. Star a school to pin it to
        the top; rule one out and it moves to Hidden too.
      </p>

      {UNIVERSITIES.length === 0 ? (
        <p className="mt-10 rounded-xl border border-dashed border-line p-8 text-center text-muted">
          No universities yet.
        </p>
      ) : (
        <UniversityList universities={UNIVERSITIES} />
      )}

      <p className="mt-12 text-xs text-muted">
        Enrollment and public/private status from Wikidata. Setting, water, weather and language sources: GHSL Degree of Urbanisation, population and
        Functional Urban Areas (European Commission JRC, CC BY 4.0); Natural Earth coastline;
        HydroLAKES (CC BY 4.0) with lake names from Wikidata; daily weather from Meteostat (CC BY-NC
        4.0) and yearly rainfall from WorldClim 2.1; elevations from Open-Meteo. Lakes are those of
        10 km² or more, as a stand-in for &ldquo;big enough to swim in&rdquo;. Teaching language is
        the local default by country and region, not a guarantee for any one program.
      </p>
    </div>
  );
}
