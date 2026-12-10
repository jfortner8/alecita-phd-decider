"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AUTH_COOKIE, AUTH_MAX_AGE, checkPasscode, makeToken } from "@/lib/auth";

export async function unlock(_prev: { error?: string } | undefined, form: FormData) {
  const passcode = String(form.get("passcode") ?? "");
  if (!(await checkPasscode(passcode))) return { error: "That's not it. Try again?" };
  (await cookies()).set(AUTH_COOKIE, await makeToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  // The page we were bounced from, carried as ?next= on the unlock URL.
  const referer = (await headers()).get("referer");
  const next = referer ? (new URL(referer).searchParams.get("next") ?? "") : "";
  // Only same-site paths, so the redirect can't be pointed elsewhere.
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/map");
}
