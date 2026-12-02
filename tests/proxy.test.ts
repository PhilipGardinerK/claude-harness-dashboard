import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

const req = (host: string) => new NextRequest("http://127.0.0.1:8765/", { headers: { host } });

describe("proxy", () => {
  it("refuses a foreign Host before anything renders", async () => {
    const res = proxy(req("evil.example.com"));
    expect(res.status).toBe(403);
  });

  it("sets a strict Content-Security-Policy with a fresh nonce per request", () => {
    const a = proxy(req("127.0.0.1:8765"));
    const b = proxy(req("localhost:8765"));
    const csp = a.headers.get("content-security-policy")!;
    const nonce = (csp: string) => csp.match(/'nonce-([^']+)'/)![1];
    expect(nonce(csp)).not.toBe(nonce(b.headers.get("content-security-policy")!));
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("unsafe-inline");
    expect(script).not.toContain("unsafe-eval"); // only in development
    for (const must of ["default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "connect-src 'self'", "form-action 'self'"]) expect(csp).toContain(must);
  });

  it("passes the nonce on to the app and adds the other protective headers", () => {
    const res = proxy(req("127.0.0.1:8765"));
    expect(res.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
    expect(res.headers.get("x-middleware-request-content-security-policy")).toContain("'nonce-");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
