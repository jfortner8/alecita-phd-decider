// Downloads the raw ranking tables into data/raw/.
//
//   THE World University Rankings 2027  -> data/raw/the-2027.json
//   ShanghaiRanking ARWU 2026           -> data/raw/arwu-2026.json
//
// US News Best Global Universities blocks scripted requests, so it is
// captured by hand in a browser instead. See usnews-extract.js, which writes
// data/raw/usnews-2026.tsv (columns: rank, country, name).
//
// Usage: node scripts/universities/fetch-rankings.mjs

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { RAW, UA } from "./lib.mjs";

const SOURCES = [
  {
    file: "the-2027.json",
    url: "https://www.timeshighereducation.com/cms-academic/ranking-dataset/world-university-rankings/latest/world-ranking/ranking-dataset.json",
    check: (j) => j.ranking?.year === 2027 && j.institutions.length,
  },
  {
    file: "arwu-2026.json",
    url: "https://www.shanghairanking.com/api/pub/v1/arwu/rank?version=2026",
    check: (j) => j.data?.rankings?.length,
  },
];

for (const s of SOURCES) {
  const res = await fetch(s.url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${s.url}: HTTP ${res.status}`);
  const text = await res.text();
  const n = s.check(JSON.parse(text));
  if (!n) throw new Error(`${s.file}: unexpected shape (has the edition changed?)`);
  writeFileSync(join(RAW, s.file), text);
  console.log(`${s.file}: ${n} rows`);
}
