import { NextResponse, type NextRequest } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { selectAdAccount } from "@/lib/meta-ads/server";

// POST /api/meta-ads/select { adAccountId } — switch the selected
// ad account (must be one of the accounts captured at connect time).
export async function POST(request: NextRequest) {
  let ctx;
  try {
    ctx = await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  const body = (await request.json().catch(() => null)) as
    | { adAccountId?: string }
    | null;
  if (!body?.adAccountId || !/^act_\d+$/.test(body.adAccountId)) {
    return NextResponse.json({ error: "Invalid ad account" }, { status: 400 });
  }
  const ok = await selectAdAccount(ctx.accountId, body.adAccountId);
  if (!ok) {
    return NextResponse.json({ error: "Ad account not available" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
