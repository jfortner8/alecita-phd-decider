export type Region = "americas" | "europe" | "oceania";

export type Basis = "eu-rights" | "her-citizenship" | "phd-visa" | "johns-citizenship";

export type EligibleCountry = {
  /** ISO 3166-1 numeric code, as used by world-atlas feature ids. */
  id: string;
  iso3: string;
  name: string;
  region: Region;
  basis: Basis;
  /** Why Alecita can study here, addressed to her. */
  studyNote: string;
  /** Why John can work here, in the third person. */
  workNote: string;
};

/** Legend order follows key order. */
export const BASIS_INFO: Record<Basis, { label: string }> = {
  "eu-rights": { label: "EU citizen rights" },
  "her-citizenship": { label: "Citizen" },
  "phd-visa": { label: "PhD student visa" },
  "johns-citizenship": { label: "John's citizenship" },
};

const EU_STUDY =
  "As a Spanish citizen, you can live and study here with the same rights as any EU citizen. You just need health insurance and enough money to live on.";
const EU_WORK =
  "As the spouse of an EU-citizen student, John gets a family residence card that includes the right to work.";

function eu(
  id: string,
  iso3: string,
  name: string,
  notes: Partial<Pick<EligibleCountry, "studyNote" | "workNote">> = {},
): EligibleCountry {
  return {
    id,
    iso3,
    name,
    region: "europe",
    basis: "eu-rights",
    studyNote: notes.studyNote ?? EU_STUDY,
    workNote: notes.workNote ?? EU_WORK,
  };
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
  eu("250", "FRA", "France", {
    studyNote: `${EU_STUDY} This includes France's overseas regions, which are part of the EU.`,
  }),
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
  eu("352", "ISL", "Iceland", {
    studyNote:
      "As a Spanish citizen, you have EU free-movement rights here through the EEA, so you can live and study here.",
  }),
  eu("438", "LIE", "Liechtenstein", {
    studyNote:
      "As a Spanish citizen, you have EEA free-movement rights here, though Liechtenstein caps residence permits even for EU citizens. It has only one university.",
  }),
  eu("578", "NOR", "Norway", {
    studyNote:
      "As a Spanish citizen, you have EU free-movement rights here through the EEA, so you can live and study here.",
  }),
  eu("756", "CHE", "Switzerland", {
    studyNote:
      "As a Spanish citizen, you can live and study here under the EU–Swiss free movement agreement.",
    workNote:
      "As the spouse of an EU-citizen student, John gets a Swiss residence permit that allows him to work.",
  }),
  // Her citizenships
  {
    id: "724",
    iso3: "ESP",
    name: "Spain",
    region: "europe",
    basis: "her-citizenship",
    studyNote: "You're a Spanish citizen, so you can study here like anyone else.",
    workNote:
      "As the spouse of a Spanish citizen, John gets a family residence card that lets him work.",
  },
  {
    id: "214",
    iso3: "DOM",
    name: "Dominican Republic",
    region: "americas",
    basis: "her-citizenship",
    studyNote: "You're a Dominican citizen, so you can study here like anyone else.",
    workNote:
      "As the spouse of a Dominican citizen, John can get residency with the right to work.",
  },
  // PhD student visas
  {
    id: "826",
    iso3: "GBR",
    name: "United Kingdom",
    region: "europe",
    basis: "phd-visa",
    studyNote:
      "Your Spanish passport gives no special rights here since Brexit, so you'd study on a UK Student visa.",
    workNote:
      "Since 2024 only PhD and other research students can bring a spouse. As your dependant, John can work. These rules change often, so check before committing.",
  },
  {
    id: "124",
    iso3: "CAN",
    name: "Canada",
    region: "americas",
    basis: "phd-visa",
    studyNote: "You'd study here on a Canadian study permit.",
    workNote:
      "As the spouse of a PhD student, John qualifies for an open work permit. Since 2024 this has been limited to spouses of master's and doctoral students.",
  },
  {
    id: "036",
    iso3: "AUS",
    name: "Australia",
    region: "oceania",
    basis: "phd-visa",
    studyNote: "You'd study here on an Australian Student visa (subclass 500).",
    workNote:
      "As the partner of a research student, John can work with no hours cap. These rules change often, so check before committing.",
  },
  {
    id: "554",
    iso3: "NZL",
    name: "New Zealand",
    region: "oceania",
    basis: "phd-visa",
    studyNote: "You'd study here on a New Zealand student visa.",
    workNote: "As the partner of a doctoral student, John can get an open work visa.",
  },
  // John's citizenship
  {
    id: "840",
    iso3: "USA",
    name: "United States",
    region: "americas",
    basis: "johns-citizenship",
    studyNote:
      "You can study here on an F-1 visa again, like you did for your undergrad and master's, or on a green card as John's spouse. This includes Puerto Rico and the US Virgin Islands.",
    workNote: "John is a US citizen, so he can work here.",
  },
];

export const COUNTRY_BY_ISO3: Record<string, EligibleCountry> = Object.fromEntries(
  COUNTRIES.map((c) => [c.iso3, c]),
);
