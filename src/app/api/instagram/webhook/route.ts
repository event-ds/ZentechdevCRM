import { NextResponse, after, type NextRequest } from "next/server";

import {
  instagramWebhookVerifyToken,
  processInstagramWebhookEvents,
} from "@/lib/instagram/server";
import {
  parseInstagramWebhook,
  verifyInstagramSignature,
} from "@/lib/instagram/webhook";
import { verifyTokenMatches } from "@/lib/whatsapp/webhook-signature";

// Instagram webhook receiver (messages + comments fields).
// GET: Meta verification handshake against INSTAGRAM_WEBHOOK_VERIFY_TOKEN.
// POST: X-Hub-Signature-256 verified against INSTAGRAM_APP_SECRET /
// META_APP_SECRET list, acked fast, processed inline best-effort via
// after() — dedupe (mid / comment_id unique), echo-ignore, keyword
// match -> one private reply per comment, all in
// processInstagramWebhookEvents. Errors are logged, never crash ack.
export const maxDuration = 60;

const MAX_WEBHOOK_BODY_BYTES = 1_000_000;

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  const expected = instagramWebhookVerifyToken();
  if (
    mode === "subscribe" &&
    expected &&
    token &&
    challenge &&
    verifyTokenMatches(expected, token)
  ) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return NextResponse.json({ error: "verification_failed" }, { status: 403 });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text().catch(() => "");
  if (rawBody.length > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json({ error: "too_large" }, { status: 413 });
  }
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyInstagramSignature(rawBody, signature)) {
    // Fail closed: no/invalid signature, no processing.
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  let payload: unknown = null;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: true }); // ack malformed, nothing to do
  }
  const events = parseInstagramWebhook(payload);
  if (events.length > 0) {
    after(async () => {
      try {
        await processInstagramWebhookEvents(events);
      } catch (err) {
        console.error(
          "[instagram] webhook processing failed:",
          err instanceof Error ? err.message : "unknown"
        );
      }
    });
  }
  return NextResponse.json({ ok: true });
}
