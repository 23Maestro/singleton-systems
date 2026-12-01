import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ORDER_HOST } from "@/lib/reel-order";

const AUTH_PATHS = ["/dashboard", "/command-center", "/api/command-center", "/auth/dashboard"];
// The highlight-order address only serves the order page and its send route, so a parent
// can never land on the editing site from it.
const ORDER_PATHS = ["/reel-order/", "/api/reel-order", "/brand/"];

export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const path = request.nextUrl.pathname;

  if (host === ORDER_HOST) {
    if (ORDER_PATHS.some((p) => path.startsWith(p))) return NextResponse.next();
    return new NextResponse("Open the highlight order link you were sent.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  // Old links on the main site forward to the highlight-order address.
  if (path.startsWith("/reel-order/")) {
    return NextResponse.redirect(`https://${ORDER_HOST}${path}${request.nextUrl.search}`, 308);
  }
  if (!AUTH_PATHS.some((p) => path === p || path.startsWith(p + "/"))) return NextResponse.next();

  let response = NextResponse.next({ request });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return response;
  const auth = createServerClient(url, key, {
    cookieOptions: { sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 400 },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (items) => {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
        response.headers.set("Cache-Control", "private, no-store");
      },
    },
  });
  await auth.auth.getUser();
  return response;
}
// Every route except build assets, so the host gate covers all pages and files.
export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
