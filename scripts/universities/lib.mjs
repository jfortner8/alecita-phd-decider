// Shared helpers for the university data pipeline (scripts/universities/*).
//
// Raw downloads and per-request caches live in data/raw/ (gitignored), so
// every stage can be re-run without re-hitting the network.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES } from "../../data/countries.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const RAW = join(ROOT, "data/raw");
export const CACHE = join(RAW, "cache");
mkdirSync(CACHE, { recursive: true });

export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
/** Wikimedia asks for an identifying, non-browser UA; keep it generic. */
export const BOT_UA = "university-map-data-builder/1.0 (personal, non-commercial)";

export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
export const writeJson = (p, v) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch() with a disk cache keyed by `ns` + `key`, retries, and a delay
 * between live requests. Returns parsed JSON (or text when `text` is set).
 */
export async function cachedFetch(ns, key, url, opts = {}) {
  const { text = false, delay = 150, headers = {}, method, body } = opts;
  const h = createHash("sha1").update(key).digest("hex").slice(0, 16);
  const file = join(CACHE, ns, `${h}.json`);
  if (existsSync(file)) return readJson(file).value;
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        body,
        headers: { "User-Agent": BOT_UA, ...headers },
      });
      if (res.status === 429 || res.status >= 500) {
        throw new Error(`HTTP ${res.status}`);
      }
      const value = res.ok ? (text ? await res.text() : await res.json()) : null;
      writeJson(file, { url, status: res.status, value });
      await sleep(delay);
      return value;
    } catch (e) {
      lastErr = e;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw new Error(`${url}: ${lastErr}`);
}

/** Run `fn` over `items` with at most `n` in flight. */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

// ---------------------------------------------------------------- countries

const ISO2 = {
  AUT: "AT", BEL: "BE", BGR: "BG", HRV: "HR", CYP: "CY", CZE: "CZ", DNK: "DK",
  EST: "EE", FIN: "FI", FRA: "FR", DEU: "DE", GRC: "GR", HUN: "HU", IRL: "IE",
  ITA: "IT", LVA: "LV", LTU: "LT", LUX: "LU", MLT: "MT", NLD: "NL", POL: "PL",
  PRT: "PT", ROU: "RO", SVK: "SK", SVN: "SI", SWE: "SE", ISL: "IS", LIE: "LI",
  NOR: "NO", CHE: "CH", ESP: "ES", DOM: "DO", GBR: "GB", CAN: "CA", AUS: "AU",
  NZL: "NZ", USA: "US",
};
export const iso2Of = (iso3) => ISO2[iso3];

const NAME_TO_ISO3 = new Map(COUNTRIES.map((c) => [c.name.toLowerCase(), c.iso3]));
for (const [alias, iso3] of Object.entries({
  "czech republic": "CZE",
  "republic of ireland": "IRL",
  "slovak republic": "SVK",
  "united states of america": "USA",
  usa: "USA",
  "puerto rico": "USA",
  uk: "GBR",
})) {
  NAME_TO_ISO3.set(alias, iso3);
}

/** ISO3 for a ranking's country name, or undefined if not an eligible country. */
export const iso3Of = (countryName) => NAME_TO_ISO3.get(countryName.trim().toLowerCase());

export const COUNTRY_NAME = Object.fromEntries(COUNTRIES.map((c) => [c.iso3, c.name]));
export { COUNTRIES };

// ------------------------------------------------------------------- ranks

/** Normalise a rank string: "=29" -> "29", "101-150" -> "101–150". */
export function normRank(raw) {
  if (raw == null) return undefined;
  const s = String(raw).trim().replace(/^=/, "").replace(/\s*[-–]\s*/, "–");
  return s || undefined;
}

/** Lower bound of a normalised rank ("601–800" -> 601, "2001+" -> 2001; "reporter" -> Infinity). */
export const rankLow = (r) => {
  const n = r ? parseInt(String(r).replace(/,/g, ""), 10) : NaN;
  return Number.isNaN(n) ? Infinity : n;
};

export const slugify = (s) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
