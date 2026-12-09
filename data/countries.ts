export type Region = "americas" | "europe" | "oceania";

export type Basis =
  | "eu-free-movement"
  | "spanish-family"
  | "phd-dependant-visa"
  | "citizenship";

export type EligibleCountry = {
  /** ISO 3166-1 numeric code, as used by world-atlas feature ids. */
  id: string;
  iso3: string;
  name: string;
  region: Region;
  basis: Basis;
  /** How the spouse (US citizen) gets the right to work here. */
  workNote: string;
};

export const BASIS_INFO: Record<
  Basis,
  { label: string; description: string }
> = {
  "eu-free-movement": {
    label: "EU free movement",
    description:
      "Alecita moves here as a Spanish (EU) citizen student. As her spouse you get a family-member residence card, which includes the right to work.",
  },
  "spanish-family": {
    label: "Spouse of a Spaniard",
    description:
      "Spain gives spouses of Spanish citizens a family residence card with work authorization.",
  },
  "phd-dependant-visa": {
    label: "PhD dependant visa",
    description:
      "Partners of doctoral students get a visa with work rights. These rules change often, so check the current official guidance before committing.",
  },
  citizenship: {
    label: "Citizenship",
    description:
      "One of you is a citizen here; the other can get residency through marriage.",
  },
};

const EU_NOTE = BASIS_INFO["eu-free-movement"].description;

function eu(id: string, iso3: string, name: string, workNote = EU_NOTE): EligibleCountry {
  return { id, iso3, name, region: "europe", basis: "eu-free-movement", workNote };
}

export const COUNTRIES: EligibleCountry[] = [
  // EU member states (other than Spain)
  eu("040", "AUT", "Austria"),
  eu("056", "BEL", "Belgium"),
  eu("100", "BGR", "Bulgaria"),
  eu("191", "HRV", "Croatia"),
  eu("196", "CYP", "Cyprus"),
  eu("203", "CZE", "Czechia"),
  eu("208", "DNK", "Denmark"),
  eu("233", "EST", "Estonia"),
  eu("246", "FIN", "Finland"),
  eu(
    "250",
    "FRA",
    "France",
    `${EU_NOTE} This also covers France's overseas regions (French Guiana, Guadeloupe, Martinique, Réunion, Mayotte), which are part of the EU.`,
  ),
  eu("276", "DEU", "Germany"),
  eu("300", "GRC", "Greece"),
  eu("348", "HUN", "Hungary"),
  eu("372", "IRL", "Ireland"),
  eu("380", "ITA", "Italy"),
  eu("428", "LVA", "Latvia"),
  eu("440", "LTU", "Lithuania"),
  eu("442", "LUX", "Luxembourg"),
  eu("470", "MLT", "Malta"),
  eu("528", "NLD", "Netherlands"),
  eu("616", "POL", "Poland"),
  eu("620", "PRT", "Portugal"),
  eu("642", "ROU", "Romania"),
  eu("703", "SVK", "Slovakia"),
  eu("705", "SVN", "Slovenia"),
  eu("752", "SWE", "Sweden"),
  // EEA + Switzerland
  eu("352", "ISL", "Iceland"),
  eu(
    "438",
    "LIE",
    "Liechtenstein",
    `${EU_NOTE} Note: Liechtenstein caps residence permits even for EU citizens, and it has only one university.`,
  ),
  eu("578", "NOR", "Norway"),
  eu(
    "756",
    "CHE",
    "Switzerland",
    "Covered by the EU–Swiss free movement agreement. As the spouse of an EU-citizen student you get a residence permit that allows work.",
  ),
  // Spain
  {
    id: "724",
    iso3: "ESP",
    name: "Spain",
    region: "europe",
    basis: "spanish-family",
    workNote: BASIS_INFO["spanish-family"].description,
  },
  // PhD dependant visas
  {
    id: "826",
    iso3: "GBR",
    name: "United Kingdom",
    region: "europe",
    basis: "phd-dependant-visa",
    workNote:
      "Her Spanish passport gives no special rights after Brexit, so she would need a Student visa. Since 2024 only research degrees such as a PhD can bring a dependant spouse, and that spouse can work.",
  },
  {
    id: "124",
    iso3: "CAN",
    name: "Canada",
    region: "americas",
    basis: "phd-dependant-visa",
    workNote:
      "Spouses of doctoral students qualify for an open work permit. Since 2024 this has been limited to spouses of master's and PhD students.",
  },
  {
    id: "036",
    iso3: "AUS",
    name: "Australia",
    region: "oceania",
    basis: "phd-dependant-visa",
    workNote:
      "Partners of postgraduate research students on a Student visa (subclass 500) can work with no hours cap.",
  },
  {
    id: "554",
    iso3: "NZL",
    name: "New Zealand",
    region: "oceania",
    basis: "phd-dependant-visa",
    workNote: "Partners of doctoral students can get an open partner work visa.",
  },
  // Citizenship
  {
    id: "840",
    iso3: "USA",
    name: "United States",
    region: "americas",
    basis: "citizenship",
    workNote:
      "You're a US citizen, and Alecita can get residency through marriage. This includes Puerto Rico and the US Virgin Islands.",
  },
  {
    id: "214",
    iso3: "DOM",
    name: "Dominican Republic",
    region: "americas",
    basis: "citizenship",
    workNote:
      "Alecita is a Dominican citizen. As her spouse you can get residency with the right to work.",
  },
];

export const COUNTRY_BY_ISO3: Record<string, EligibleCountry> = Object.fromEntries(
  COUNTRIES.map((c) => [c.iso3, c]),
);
