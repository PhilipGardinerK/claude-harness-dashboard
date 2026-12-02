import { BridgeError } from "@/lib/bridge";
import { guard } from "@/lib/security";
import { HttpError } from "@/lib/validate";

const MAX_BODY = 100_000;

/** Run a route's work behind the guard, turning our errors into clean JSON (never a stack trace). */
export async function handle(request: Request, opts: { write: boolean }, work: () => Promise<unknown>): Promise<Response> {
  const refused = guard(request, opts);
  if (refused) return refused;
  try {
    const result = await work();
    if (result === null) return Response.json({ error: "not found" }, { status: 404 });
    if (result instanceof Response) return result; // a download
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof BridgeError && e.refused) return Response.json({ error: e.message, refused: true }, { status: 422 });
    if (e instanceof BridgeError) return Response.json({ error: e.message }, { status: 503 });
    if (process.env.DASHBOARD_VERBOSE) console.error(e);
    return Response.json({ error: "something went wrong" }, { status: 500 });
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) throw new HttpError(400, "request too large");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(400, "request too large");
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "the request body is not valid JSON");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new HttpError(400, "the request body must be a JSON object");
  return data as Record<string, unknown>;
}
