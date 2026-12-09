// Stage 3: download a logo for each university and write the final data file.
//
// Logo sources, best first:
//   1. Wikidata logo (P154) or seal (P158), from Wikimedia Commons
//   2. The logo/seal named in the English Wikipedia infobox
//   3. The university website's apple-touch-icon / largest icon
//   4. A generated initials badge
//
// Downloads are saved to public/logos/<id>.<ext>. Re-runs reuse files listed
// in data/raw/logos.json; delete an entry there to retry it.
//
// Input:  data/raw/enriched.json
// Output: public/logos/*, data/universities.json

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { BOT_UA, RAW, ROOT, UA, cachedFetch, pool, readJson, sleep, slugify, writeJson } from "./lib.mjs";

const LOGO_DIR = join(ROOT, "public/logos");
mkdirSync(LOGO_DIR, { recursive: true });
const MANIFEST = join(RAW, "logos.json");
const manifest = existsSync(MANIFEST) ? readJson(MANIFEST) : {};

const unis = readJson(join(RAW, "enriched.json"));

// Stable, unique ids from names.
const seen = new Set();
for (const u of unis) {
  let id = slugify(u.name);
  if (seen.has(id)) id = `${id}-${u.iso3.toLowerCase()}`;
  seen.add(id);
  u.id = id;
}

const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/svg+xml": "svg", "image/webp": "webp",
  "image/gif": "gif", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico" };

/**
 * Wikimedia rate-limits hard, so all requests to it go through one queue
 * with a gap between them.
 */
const WIKIMEDIA = /(^|\.)(wikimedia|wikipedia)\.org$/;
const WIKIMEDIA_GAP_MS = 400;
let wikimediaChain = Promise.resolve();
function throttled(url) {
  if (!WIKIMEDIA.test(new URL(url).hostname)) return Promise.resolve();
  const turn = wikimediaChain.then(() => sleep(WIKIMEDIA_GAP_MS));
  wikimediaChain = turn;
  return turn;
}

/**
 * GET with the body fully read and the timeout cleared afterwards. (Leaving
 * an AbortSignal.timeout armed on a finished or unread response can crash
 * Node's fetch.)
 */
async function getFully(url, ua) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { headers: { "User-Agent": ua }, signal: ctl.signal });
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: res.ok, status: res.status, url: res.url, headers: res.headers, buf };
  } finally {
    clearTimeout(timer);
  }
}

/** GET that waits its turn for Wikimedia and retries 429/503. */
async function politeFetch(url, ua) {
  for (let attempt = 0; ; attempt++) {
    await throttled(url);
    const res = await getFully(url, ua);
    if ((res.status !== 429 && res.status !== 503) || attempt === 4) return res;
    const wait = Number(res.headers.get("retry-after")) || 5 * 2 ** attempt;
    await sleep(wait * 1000);
  }
}

/** Website icons smaller than this look too blurry in a pin; use initials instead. */
const MIN_SITE_PX = 32;

/** Pixel size (larger side) of a PNG, JPEG, GIF or ICO; null if unknown (e.g. SVG). */
function imageSize(buf, ext) {
  if (ext === "png") return Math.max(buf.readUInt32BE(16), buf.readUInt32BE(20));
  if (ext === "gif") return Math.max(buf.readUInt16LE(6), buf.readUInt16LE(8));
  if (ext === "ico") {
    // Largest frame in the directory; 0 means 256.
    let max = 0;
    for (let i = 0; i < buf.readUInt16LE(4); i++) max = Math.max(max, buf[6 + i * 16] || 256);
    return max;
  }
  if (ext === "jpg") {
    for (let i = 2; i < buf.length - 9; ) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xc3) return Math.max(buf.readUInt16BE(i + 5), buf.readUInt16BE(i + 7));
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

// sharp ships with Next.js; if it is missing, the white-logo check is skipped.
let sharp = null;
try {
  sharp = createRequire(join(ROOT, "package.json"))("sharp");
} catch {}

/**
 * True for white-on-transparent logos (made for dark website headers), which
 * vanish on the pin's white background.
 */
async function isInvisibleOnWhite(buf) {
  if (!sharp) return false;
  try {
    const { data } = await sharp(buf, { density: 72 })
      .ensureAlpha()
      .resize(48, 48, { fit: "inside" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    let sum = 0, opaque = 0, transparent = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) { transparent++; continue; }
      sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
      opaque++;
    }
    return transparent > 0 && opaque >= 20 && sum / opaque / 255 > 0.9;
  } catch {
    return false; // unreadable by sharp (e.g. .ico): browsers still show it
  }
}

/** Download an image; returns the saved file name or null. */
async function download(url, id, ua = BOT_UA, minPx = 0) {
  try {
    const res = await politeFetch(url, ua);
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    const ext = EXT[type];
    if (!ext) return null;
    const buf = res.buf;
    if (buf.length < 300) return null;
    const px = imageSize(buf, ext);
    if (minPx && px != null && px < minPx) return null;
    if (await isInvisibleOnWhite(buf)) return null;
    const file = `${id}.${ext}`;
    writeFileSync(join(LOGO_DIR, file), buf);
    return file;
  } catch {
    return null;
  }
}

const commonsThumb = (file) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=250`;

async function fromCommons(u) {
  for (const f of u.logoFiles) {
    const file = await download(commonsThumb(f), u.id);
    if (file) return file;
  }
  return null;
}

const INFOBOX_FIELD = /\|\s*(?:logo|image_name|image|seal|coat_of_arms|crest)\s*=\s*(?:\[\[)?(?:File:|Image:)?([^|\]\n{}<]+\.(?:svg|png|jpe?g|gif))/gi;

async function wikiApi(ns, key, url) {
  await throttled(url);
  try {
    return await cachedFetch(ns, key, url, { delay: 0 });
  } catch {
    return null; // still rate-limited after retries: fall through to the next source
  }
}

async function fromWikipedia(u) {
  if (!u.article) return null;
  const api = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&redirects=1";
  const page = await wikiApi("wp-wikitext", u.article,
    `${api}&action=parse&prop=wikitext&section=0&page=${encodeURIComponent(u.article)}`);
  const text = page?.parse?.wikitext ?? "";
  const files = [...text.matchAll(INFOBOX_FIELD)].map((m) => m[1].trim());
  for (const f of files) {
    const info = await wikiApi("wp-imageinfo", f,
      `${api}&action=query&prop=imageinfo&iiprop=url&iiurlwidth=250&titles=${encodeURIComponent(`File:${f}`)}`);
    const ii = info?.query?.pages?.[0]?.imageinfo?.[0];
    const file = ii && (await download(ii.thumburl ?? ii.url, u.id));
    if (file) return file;
  }
  return null;
}

async function fromSite(u) {
  if (!u.website) return null;
  let html = "";
  let base = u.website;
  try {
    const res = await getFully(u.website, UA);
    base = res.url;
    html = res.buf.toString("utf8");
  } catch {
    return null;
  }
  const icons = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = tag.match(/rel=["']([^"']+)["']/i)?.[1]?.toLowerCase() ?? "";
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href || !rel.includes("icon")) continue;
    const size = parseInt(tag.match(/sizes=["'](\d+)/i)?.[1] ?? "0", 10);
    const score = (rel.includes("apple-touch") ? 1000 : 0) + size + (/\.svg/i.test(href) ? 500 : 0);
    icons.push({ href, score });
  }
  icons.sort((a, b) => b.score - a.score);
  const candidates = [...icons.map((i) => i.href), "/apple-touch-icon.png"];
  for (const href of candidates) {
    let url;
    try {
      url = new URL(href, base).href;
    } catch {
      continue;
    }
    const file = await download(url, u.id, UA, MIN_SITE_PX);
    if (file) return file;
  }
  return null;
}

// ------------------------------------------------------------ initials

const STOP = new Set(["of", "the", "and", "for", "de", "la", "le", "les", "di", "del", "della", "degli",
  "du", "des", "da", "do", "dos", "das", "der", "zu", "in", "at", "y", "i", "e", "a", "–", "&"]);
const COLORS = ["#2563eb", "#7c3aed", "#db2777", "#dc2626", "#ea580c", "#16a34a", "#0d9488", "#0891b2", "#4f46e5", "#9333ea"];

function initialsSvg(u) {
  const words = u.name.split(/[\s,()-]+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  const letters = words.slice(0, 3).map((w) => w[0].toUpperCase()).join("");
  let h = 0;
  for (const ch of u.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const size = letters.length > 2 ? 22 : 28;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="31" fill="${COLORS[h % COLORS.length]}"/><circle cx="32" cy="32" r="25" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/><text x="32" y="${32 + size * 0.36}" text-anchor="middle" font-family="Georgia, serif" font-size="${size}" font-weight="700" fill="#fff">${letters}</text></svg>`;
  const file = `${u.id}.svg`;
  writeFileSync(join(LOGO_DIR, file), svg);
  return file;
}

// ---------------------------------------------------------------- run

let done = 0;
await pool(unis, 4, async (u) => {
  const prev = manifest[u.id];
  if (prev && existsSync(join(LOGO_DIR, prev.file))) {
    Object.assign(u, { logoFile: prev.file, logoSource: prev.source });
  } else {
    let file, source;
    if ((file = await fromCommons(u))) source = "commons";
    else if ((file = await fromWikipedia(u))) source = "wikipedia";
    else if ((file = await fromSite(u))) source = "site";
    else [file, source] = [initialsSvg(u), "initials"];
    manifest[u.id] = { file, source };
    Object.assign(u, { logoFile: file, logoSource: source });
  }
  if (++done % 50 === 0) {
    console.log(`  logos ${done}/${unis.length}`);
    writeJson(MANIFEST, manifest);
  }
});
writeJson(MANIFEST, manifest);

// ------------------------------------------------------------ output

const out = unis.map((u) => ({
  id: u.id,
  name: u.name,
  city: u.city,
  countryIso3: u.iso3,
  lat: +u.lat.toFixed(5),
  lng: +u.lng.toFixed(5),
  logo: `/logos/${u.logoFile}`,
  logoSource: u.logoSource,
  rankings: u.rankings,
  bestRank: u.bestRank,
  wikidata: u.qid ?? null,
  ror: u.ror,
  website: u.website ?? null,
}));
writeJson(join(ROOT, "data/universities.json"), out);

const by = {};
for (const u of out) by[u.logoSource] = (by[u.logoSource] ?? 0) + 1;
console.log(`\nwrote ${out.length} universities; logos by source:`, by);
