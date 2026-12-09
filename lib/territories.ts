/**
 * Rules that split each country's polygons into the mainland (shown in the
 * floating overview and zoomed view) and territory insets (drawn as side
 * boxes when the country is zoomed, like Alaska/Hawaii on a US map).
 */

/** Separate world-atlas features that belong to an eligible country. */
export const EXTRA_FEATURES: Record<string, string> = {
  "630": "USA", // Puerto Rico
  "850": "USA", // U.S. Virgin Islands
  "663": "FRA", // Saint-Martin
  "248": "FIN", // Åland
};

/** Features sharing an id with an eligible country that we don't want. */
export const SKIP_FEATURE_NAMES = new Set(["Ashmore and Cartier Is."]);

/** Display order of inset boxes (top to bottom). Unlisted insets go last. */
export const INSET_ORDER = [
  "Alaska",
  "Hawaii",
  "Puerto Rico",
  "U.S. Virgin Islands",
  "French Guiana",
  "Guadeloupe",
  "Martinique",
  "Saint-Martin",
  "Réunion",
  "Mayotte",
];

export type PartRole =
  | { kind: "main" }
  | { kind: "drop" }
  /**
   * `inOverview` keeps the part in the floating overview (e.g. Alaska).
   * `overviewScale` enlarges tiny parts there (around their shared centre) so
   * they're visible; zoomed insets stay true to scale.
   */
  | {
      kind: "inset";
      inset: string;
      inOverview: boolean;
      overviewScale?: number;
      /** Extra enlargement around the inset's own centre, on top of `overviewScale`. */
      overviewExtraScale?: number;
    };

const MAIN: PartRole = { kind: "main" };
const DROP: PartRole = { kind: "drop" };
const inset = (
  name: string,
  inOverview = false,
  overviewScale?: number,
  overviewExtraScale?: number,
): PartRole => ({
  kind: "inset",
  inset: name,
  inOverview,
  overviewScale,
  overviewExtraScale,
});

/** Caribbean US territories are only a few pixels wide in the overview. */
const CARIBBEAN_OVERVIEW_SCALE = 5;
/** The US Virgin Islands are much smaller than Puerto Rico, so they get extra. */
const USVI_EXTRA_SCALE = 2.5;

export function classifyPart(
  iso3: string,
  featureId: string,
  [lon, lat]: [number, number],
): PartRole {
  switch (iso3) {
    case "USA":
      if (featureId === "630") return inset("Puerto Rico", true, CARIBBEAN_OVERVIEW_SCALE);
      if (featureId === "850")
        return inset("U.S. Virgin Islands", true, CARIBBEAN_OVERVIEW_SCALE, USVI_EXTRA_SCALE);
      if (lon > 0) return DROP; // Aleutians across the antimeridian
      if (lat < 25 && lon < -150) return inset("Hawaii");
      if (lat > 50 && lon < -129) return inset("Alaska", true);
      return MAIN;
    case "FRA":
      if (featureId === "663") return inset("Saint-Martin");
      if (lat > 40 && lon > -6 && lon < 11) return MAIN;
      if (lon < -50 && lat < 10) return inset("French Guiana");
      if (lat > 15.7 && lat < 16.7) return inset("Guadeloupe");
      if (lat > 14 && lat < 15) return inset("Martinique");
      if (lon > 54) return inset("Réunion");
      if (lon > 44 && lon < 46) return inset("Mayotte");
      return DROP;
    case "ESP":
      return lat < 30 ? inset("Canary Islands") : MAIN;
    case "PRT":
      if (lon < -20) return inset("Azores");
      if (lat < 34) return inset("Madeira");
      return MAIN;
    case "NLD":
      return lon < -30 ? DROP : MAIN; // Caribbean Netherlands is outside the EU
    case "NOR":
      if (lon < 0) return DROP; // Jan Mayen
      if (lat > 73.5) return inset("Svalbard");
      return MAIN;
    case "NZL":
      return lon < 0 || lat < -48 ? DROP : MAIN; // Chatham, Tokelau, sub-Antarctic
    case "AUS":
      return lat < -50 ? DROP : MAIN;
    default:
      return MAIN;
  }
}
