import { NextResponse, type NextRequest } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { markConversationRead } from "@/lib/instagram/server";

// POST /api/instagram/read { conversationId } — clear unread badge
// when a thread is opened. Agent+ (same bar as replies).
export async function POST(request: NextRequest) {
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (err) {
    return toErrorResponse(err);
  }
  const body = (await request.json().catch(() => null)) as {
    conversationId?: string;
  } | null;
  if (!body?.conversationId) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  await markConversationRead(ctx.accountId, body.conversationId);
  return NextResponse.json({ ok: true });
}
