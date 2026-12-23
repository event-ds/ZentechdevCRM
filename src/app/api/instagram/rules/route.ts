import { NextResponse, type NextRequest } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { validateRuleInput } from "@/lib/instagram/keyword";
import {
  InstagramError,
  createRule,
  deleteRule,
  loadInstagramPageData,
  updateRule,
} from "@/lib/instagram/server";

// Comment-to-DM rules CRUD. Admin+ for writes (rules send DMs in the
// business's name); reads happen server-side on /instagram.
export async function POST(request: NextRequest) {
  let ctx;
  try {
    ctx = await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  const body = await request.json().catch(() => null);
  const validated = validateRuleInput(body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  try {
    const { rule, issue } = await createRule({
      accountId: ctx.accountId,
      userId: ctx.userId,
      input: validated.value,
    });
    if (issue === "table") {
      return NextResponse.json({ error: "setup_table" }, { status: 409 });
    }
    return NextResponse.json({ ok: true, rule }, { status: 201 });
  } catch (err) {
    const code = err instanceof InstagramError ? err.code : "save_failed";
    return NextResponse.json({ error: code }, { status: 502 });
  }
}

// PATCH { id, ...rule } — full edit, or { id, isActive } to toggle.
export async function PATCH(request: NextRequest) {
  let ctx;
  try {
    ctx = await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const id = typeof body?.id === "string" ? body.id : null;
  if (!body || !id) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  let candidate: Record<string, unknown> = body;
  if (body.keyword === undefined) {
    // Toggle-only patch: merge over the stored rule.
    const { rules } = await loadInstagramPageData(ctx.accountId);
    const existing = rules.find((r) => r.id === id);
    if (!existing) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    candidate = { ...existing, ...body };
  }
  const validated = validateRuleInput(candidate);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  try {
    const { rule, issue } = await updateRule({
      accountId: ctx.accountId,
      ruleId: id,
      input: validated.value,
    });
    if (issue === "table") {
      return NextResponse.json({ error: "setup_table" }, { status: 409 });
    }
    if (!rule) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, rule });
  } catch (err) {
    const code = err instanceof InstagramError ? err.code : "save_failed";
    return NextResponse.json({ error: code }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest) {
  let ctx;
  try {
    ctx = await requireRole("admin");
  } catch (err) {
    return toErrorResponse(err);
  }
  const body = (await request.json().catch(() => null)) as {
    id?: string;
  } | null;
  const id = body?.id ?? request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  try {
    const { deleted, issue } = await deleteRule({
      accountId: ctx.accountId,
      ruleId: id,
    });
    if (issue === "table") {
      return NextResponse.json({ error: "setup_table" }, { status: 409 });
    }
    if (!deleted) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const code = err instanceof InstagramError ? err.code : "delete_failed";
    return NextResponse.json({ error: code }, { status: 502 });
  }
}
