// Facts stage: merge water, climate and setting, add teaching language, and
// write data/university-facts.json (keyed by university id) for the site.
//
// Run the four data stages first (npm run data:facts runs everything).
//
// Teaching language is hand-written below: the main language(s) of courses at
// each university, by country, then region, then a few named exceptions. It's
// the local default, not a promise about any one PhD program.

import { join } from "node:path";
import { ROOT, RAW, readJson, writeJson } from "./lib.mjs";
import { universities } from "./facts-lib.mjs";

const COUNTRY = {
  USA: ["English"], GBR: ["English"], IRL: ["English"], AUS: ["English"], NZL: ["English"],
  CAN: ["English"], MLT: ["English"], DOM: ["Spanish"], ESP: ["Spanish"],
  FRA: ["French"], DEU: ["German"], AUT: ["German"], LIE: ["German"], NLD: ["Dutch"],
  LUX: ["English", "French", "German"], DNK: ["Danish"], SWE: ["Swedish"], NOR: ["Norwegian"],
  FIN: ["Finnish"], ISL: ["Icelandic"], ITA: ["Italian"], GRC: ["Greek"], CYP: ["Greek"],
  PRT: ["Portuguese"], CZE: ["Czech"], POL: ["Polish"], HUN: ["Hungarian"], EST: ["Estonian"],
  LVA: ["Latvian"], LTU: ["Lithuanian"], SVN: ["Slovenian"], HRV: ["Croatian"], ROU: ["Romanian"],
  SVK: ["Slovak"], BGR: ["Bulgarian"],
};

/** Countries where PhDs (and many master's) commonly run in English. */
const ENGLISH_PHD_COMMON = new Set(["NLD", "DNK", "SWE", "NOR", "FIN", "ISL", "DEU", "AUT", "CHE", "BEL", "LUX", "EST", "LIE"]);

/** By ROR region code. */
const REGION = {
  ESP: {
    CT: ["Catalan", "Spanish"], IB: ["Catalan", "Spanish"], VC: ["Valencian (Catalan)", "Spanish"],
    PV: ["Basque", "Spanish"], GA: ["Galician", "Spanish"],
  },
  CAN: { QC: ["French"] },
  BEL: { VLG: ["Dutch"], WAL: ["French"], BRU: ["French"] },
  CHE: {
    ZH: ["German"], BS: ["German"], BE: ["German"], SG: ["German"],
    VD: ["French"], GE: ["French"], NE: ["French"], FR: ["French", "German"], TI: ["Italian"],
  },
};

/** Named exceptions. */
const SCHOOL = {
  "university-of-deusto": ["Spanish", "Basque"],
  "miguel-hernandez-university-of-elche": ["Spanish"],
  "mcgill-university": ["English"],
  "concordia-university": ["English"],
  "university-of-ottawa": ["English", "French"],
  "vrije-universiteit-brussel": ["Dutch", "English"],
  "swiss-federal-institute-of-technology-in-lausanne": ["French", "English"],
  "eth-zurich": ["German", "English"],
  "universita-della-svizzera-italiana": ["Italian", "English"],
  "university-of-helsinki": ["Finnish", "Swedish"],
  "abo-akademi-university": ["Swedish"],
  "aalto-university": ["Finnish", "English"],
  "free-university-of-bozen-bolzano": ["German", "Italian", "English"],
  "bocconi-university": ["English", "Italian"],
  "international-school-for-advanced-studies": ["English"],
  "european-university-institute": ["English"],
  "humanitas-university": ["English", "Italian"],
  "central-european-university": ["English"],
  "constructor-university": ["English"],
  "stockholm-school-of-economics": ["English", "Swedish"],
  "copenhagen-business-school": ["English", "Danish"],
  "bi-norwegian-business-school": ["English", "Norwegian"],
  "university-of-nicosia": ["English"],
  "european-university-cyprus": ["English", "Greek"],
  "babes-bolyai-university": ["Romanian", "Hungarian", "German"],
};

function language(u) {
  if (SCHOOL[u.id]) return SCHOOL[u.id];
  if (/puerto-rico/.test(u.id)) return ["Spanish"];
  return REGION[u.countryIso3]?.[u.region] ?? COUNTRY[u.countryIso3] ?? ["English"];
}

const water = readJson(join(RAW, "facts-water.json"));
const climate = readJson(join(RAW, "facts-climate.json"));
const setting = readJson(join(RAW, "facts-setting.json"));
const wikidata = readJson(join(RAW, "facts-wikidata.json"));

const out = {};
for (const u of universities()) {
  const langs = language(u);
  out[u.id] = {
    ...water[u.id],
    ...wikidata[u.id],
    climate: climate[u.id] ?? null,
    setting: setting[u.id] ?? null,
    languages: langs,
    englishPhdCommon: ENGLISH_PHD_COMMON.has(u.countryIso3) && !langs.includes("English"),
  };
}
writeJson(join(ROOT, "data/university-facts.json"), out);

const flagged = Object.values(out).filter((f) => f.languages.some((l) => l !== "English" && l !== "Spanish")).length;
console.log(`${Object.keys(out).length} universities; ${flagged} taught (partly) in a language other than English or Spanish`);
