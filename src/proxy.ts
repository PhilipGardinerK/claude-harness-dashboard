import { NextResponse, type NextRequest } from "next/server";
import { hostAllowed } from "@/lib/security";

/**
 * Runs before every request. It refuses anything whose Host is not loopback (against DNS rebinding) and
 * sets a Content-Security-Policy with a fresh per-request nonce: only scripts Next.js itself emits for
 * this request run, and nothing can be loaded from another origin. Styles allow inline attributes because
 * the UI components position popovers with them; that is a far smaller risk than inline scripts.
 */
export function proxy(request: NextRequest) {
  if (!hostAllowed(request.headers.get("host"))) {
    return new NextResponse("Unexpected Host header", { status: 403 });
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws://127.0.0.1:* ws://localhost:*" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico).*)" }],
};
