import { NextResponse, type NextRequest } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { checkRateLimit } from "@/lib/rate-limit";
import { InstagramError, replyToConversation } from "@/lib/instagram/server";

// POST /api/instagram/reply { conversationId, text } — human reply
// inside the 24-hour window. Agent+ (same bar as WhatsApp inbox
// replies); window/connection failures return a short error code the
// UI translates.
export async function POST(request: NextRequest) {
  let ctx;
  try {
    ctx = await requireRole("agent");
  } catch (err) {
    return toErrorResponse(err);
  }
  const body = (await request.json().catch(() => null)) as {
    conversationId?: string;
    text?: string;
  } | null;
  const text = body?.text?.trim();
  if (!body?.conversationId || !text || text.length > 1000) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const limit = checkRateLimit(`ig-reply:${ctx.accountId}`, {
    limit: 120,
    windowMs: 60 * 1000,
  });
  if (!limit.success) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  try {
    const { mid } = await replyToConversation({
      accountId: ctx.accountId,
      conversationId: body.conversationId,
      text,
    });
    return NextResponse.json({ ok: true, mid });
  } catch (err) {
    const code = err instanceof InstagramError ? err.code : "send_failed";
    const status =
      code === "window_closed" || code === "not_connected"
        ? 409
        : code === "conversation_not_found"
          ? 404
          : 502;
    return NextResponse.json({ error: code }, { status });
  }
}
