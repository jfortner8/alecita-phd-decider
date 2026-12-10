import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, isValidToken } from "@/lib/auth";

/** Everything except /unlock needs the passcode cookie. */
export async function proxy(request: NextRequest) {
  const token = request.cookies.get(AUTH_COOKIE)?.value;
  if (!(await isValidToken(token))) {
    if (request.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "locked" }, { status: 401 });
    }
    const url = new URL("/unlock", request.url);
    const next = request.nextUrl.pathname + request.nextUrl.search;
    if (next !== "/") url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }
  // Slide the expiry forward so a device used now and then never relocks.
  const res = NextResponse.next();
  res.cookies.set(AUTH_COOKIE, token!, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  return res;
}

export const config = {
  matcher: [
    // Not the unlock page, Next's assets, or files in public/ (logos, favicon…).
    "/((?!unlock|_next/static|_next/image|favicon\.ico|.*\.(?:png|jpg|jpeg|svg|webp|gif|ico)$).*)",
  ],
};
