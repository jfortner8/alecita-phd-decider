/**
 * The passcode gate. One passcode, no accounts: entering it once sets a
 * long-lived signed cookie on that device. Uses Web Crypto so it runs in
 * proxy.ts as well as route handlers and server actions.
 */

/** SHA-256 of the passcode (the repo is public, so not the passcode itself). */
const PASSCODE_SHA256 = "2982df90fe70a37b0ff3c92bb96412d9c1fcefed2661db9a5f3b2ad91ef36548";

export const AUTH_COOKIE = "alecita_unlock";
/** Browsers cap cookie lifetimes at 400 days. */
export const AUTH_MAX_AGE = 400 * 24 * 60 * 60;

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Key for signing the cookie: a server-only secret, so the public hash above
 * can't be used to forge one. DATABASE_URL is already a secret we have.
 */
function secret() {
  const s = process.env.DATABASE_URL;
  if (s) return s;
  if (process.env.NODE_ENV !== "production") return "dev-only-secret";
  throw new Error("DATABASE_URL is not set");
}

async function sign(message: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function checkPasscode(input: string) {
  const digest = hex(await crypto.subtle.digest("SHA-256", enc.encode(input.trim().toLowerCase())));
  return safeEqual(digest, PASSCODE_SHA256);
}

/** The cookie value proving this device has entered the passcode. */
export function makeToken() {
  return sign(`unlocked:${PASSCODE_SHA256}`);
}

export async function isValidToken(token: string | undefined) {
  if (!token) return false;
  try {
    return safeEqual(token, await makeToken());
  } catch {
    return false;
  }
}
