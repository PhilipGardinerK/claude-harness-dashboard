import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Who may talk to this server. It listens on 127.0.0.1 only; on top of that every request must carry a
 * loopback Host header (so a web page on another domain that re-points its name at 127.0.0.1 is refused),
 * and anything that changes state needs a per-launch token that only our own page is given, plus, if the
 * browser sent an Origin, our own origin.
 */
const globalState = globalThis as unknown as { __harnessDashboard?: { token: string } };

export function getToken(): string {
  globalState.__harnessDashboard ??= { token: randomBytes(24).toString("base64url") };
  return globalState.__harnessDashboard.token;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function hostnameOf(host: string | null): string {
  if (!host) return "";
  const m = host.trim().toLowerCase().match(/^(\[[^\]]+\]|[^:]+)(?::\d+)?$/);
  return m ? m[1] : "";
}

export function hostAllowed(host: string | null): boolean {
  return LOOPBACK.has(hostnameOf(host));
}

export function originAllowed(origin: string | null, host: string | null): boolean {
  if (origin === null) return true;
  try {
    const o = new URL(origin);
    return LOOPBACK.has(o.hostname.replace(/^\[|\]$/g, "") === "::1" ? "[::1]" : o.hostname) && o.host.toLowerCase() === (host ?? "").toLowerCase();
  } catch {
    return false;
  }
}

function tokenMatches(given: string | null): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(getToken());
  return a.length === b.length && timingSafeEqual(a, b);
}

function refuse(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** Returns a refusal to send back, or null if the request may proceed. */
export function guard(request: Request, opts: { write: boolean }): Response | null {
  if (!hostAllowed(request.headers.get("host"))) return refuse(403, "unexpected Host header");
  if (opts.write) {
    if (!tokenMatches(request.headers.get("x-dashboard-token"))) {
      return refuse(403, "missing or wrong dashboard token; reload the page");
    }
    if (!originAllowed(request.headers.get("origin"), request.headers.get("host"))) return refuse(403, "unexpected Origin");
  }
  return null;
}
