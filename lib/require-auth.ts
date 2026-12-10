import { cookies } from "next/headers";
import { AUTH_COOKIE, isValidToken } from "./auth";

/** Second check behind proxy.ts, for route handlers. */
export async function isUnlocked() {
  return isValidToken((await cookies()).get(AUTH_COOKIE)?.value);
}
