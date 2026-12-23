import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { deleteConnection } from "@/lib/instagram/server";

// POST /api/instagram/disconnect — delete the stored connection (and
// its encrypted token) for the caller's account. Comment rules are
// kept for reconnect; conversations/messages cascade away.
export async function POST() {
  let ctx;
  try {
    ctx = await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  await deleteConnection(ctx.accountId);
  return NextResponse.json({ ok: true });
}
