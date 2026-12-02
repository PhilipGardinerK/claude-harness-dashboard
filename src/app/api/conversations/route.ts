import { handle, readJson } from "@/lib/api";
import { startConversation } from "@/lib/compare";
import { getConversationRunner } from "@/lib/runs/conversation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(request, { write: false }, async () => ({ conversations: await getConversationRunner().store.list() }));
}

export async function POST(request: Request) {
  return handle(request, { write: true }, async () => startConversation(await readJson(request)));
}
