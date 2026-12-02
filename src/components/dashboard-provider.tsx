"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";

const TokenContext = createContext("");

export function DashboardProvider({ token, children }: { token: string; children: ReactNode }) {
  return <TokenContext.Provider value={token}>{children}</TokenContext.Provider>;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
    /** The harness declined on purpose (not generic, a duplicate, halted...): advice to show, not a failure. */
    public refused = false,
  ) {
    super(message);
  }
}

type Init = { method?: "GET" | "POST" | "DELETE"; body?: unknown };

/** fetch() for our own API: adds the per-launch token to anything that changes state, and surfaces errors. */
export function useApi() {
  const token = useContext(TokenContext);
  return useCallback(
    async function api<T>(path: string, init: Init = {}): Promise<T> {
      const method = init.method ?? "GET";
      const headers: Record<string, string> = {};
      if (method !== "GET") {
        headers["X-Dashboard-Token"] = token;
        headers["Content-Type"] = "application/json";
      }
      const res = await fetch(path, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        /* not JSON */
      }
      if (!res.ok) {
        const body = data as { error?: string; refused?: boolean } | null;
        throw new ApiError(body?.error ?? `request failed (${res.status})`, res.status, body?.refused === true);
      }
      return data as T;
    },
    [token],
  );
}
