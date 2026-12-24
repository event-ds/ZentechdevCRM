import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { deleteConnection } from "@/lib/meta-ads/server";

// POST /api/meta-ads/disconnect — delete the stored connection
// (and its encrypted token) for the caller's account.
export async function POST() {
  let ctx;
  try {
    ctx = await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  const ok = await deleteConnection(ctx.accountId);
  if (!ok) {
    return NextResponse.json({ error: "Disconnect failed" }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
