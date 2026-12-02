import { describe, expect, it } from "vitest";
import { getToken, guard, hostAllowed, hostnameOf, originAllowed } from "@/lib/security";

const req = (headers: Record<string, string>) => new Request("http://127.0.0.1:8765/api/x", { method: "POST", headers });

describe("hosts", () => {
  it("allows only loopback names, with or without a port", () => {
    for (const h of ["127.0.0.1", "127.0.0.1:8765", "localhost", "LOCALHOST:3000", "[::1]:8765"]) expect(hostAllowed(h), h).toBe(true);
    for (const h of ["evil.example.com", "evil.example.com:8765", "127.0.0.1.evil.com", "localhost.evil.com", "10.0.0.5", "0.0.0.0", "", null, "[::2]"]) expect(hostAllowed(h), String(h)).toBe(false);
  });
  it("reads the hostname out of a Host header", () => {
    expect(hostnameOf("Localhost:8080")).toBe("localhost");
    expect(hostnameOf("[::1]:1")).toBe("[::1]");
    expect(hostnameOf(null)).toBe("");
  });
});

describe("origins", () => {
  it("accepts no Origin, or our own", () => {
    expect(originAllowed(null, "127.0.0.1:8765")).toBe(true);
    expect(originAllowed("http://127.0.0.1:8765", "127.0.0.1:8765")).toBe(true);
    expect(originAllowed("http://localhost:8765", "localhost:8765")).toBe(true);
  });
  it("refuses another origin, another port, or junk", () => {
    expect(originAllowed("http://evil.example.com", "127.0.0.1:8765")).toBe(false);
    expect(originAllowed("http://127.0.0.1:9999", "127.0.0.1:8765")).toBe(false);
    expect(originAllowed("not a url", "127.0.0.1:8765")).toBe(false);
    expect(originAllowed("null", "127.0.0.1:8765")).toBe(false);
  });
});

describe("guard", () => {
  const host = { host: "127.0.0.1:8765" };
  it("lets a read through with a good Host, and needs no token", () => {
    expect(guard(req(host), { write: false })).toBeNull();
  });
  it("refuses a bad Host even for a read", async () => {
    const r = guard(req({ host: "evil.example.com" }), { write: false });
    expect(r?.status).toBe(403);
  });
  it("refuses a change without the token, or with a wrong one", () => {
    for (const bad of [undefined, "", "wrong", getToken().slice(0, -1), getToken() + "x"]) {
      const headers: Record<string, string> = { ...host };
      if (bad !== undefined) headers["x-dashboard-token"] = bad;
      expect(guard(req(headers), { write: true })?.status, String(bad)).toBe(403);
    }
  });
  it("accepts a change with the token, and refuses it from a foreign Origin", () => {
    const ok = { ...host, "x-dashboard-token": getToken() };
    expect(guard(req(ok), { write: true })).toBeNull();
    expect(guard(req({ ...ok, origin: "http://127.0.0.1:8765" }), { write: true })).toBeNull();
    expect(guard(req({ ...ok, origin: "http://evil.example.com" }), { write: true })?.status).toBe(403);
  });
  it("has one token per server, long enough to guess never", () => {
    expect(getToken()).toBe(getToken());
    expect(getToken().length).toBeGreaterThanOrEqual(24);
  });
});
