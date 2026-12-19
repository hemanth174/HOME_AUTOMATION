import { NextResponse } from "next/server";
import { authenticateUser, getStaffAccess } from "@/lib/adminServer";
import { hasAdminPermission } from "@/lib/adminPermissions";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, private" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["new", "reviewed"]);

async function authorize(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return { response: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  const access = await getStaffAccess(auth.admin, auth.user);
  if (!hasAdminPermission(access.role, access.permissions, "support")) {
    return { response: NextResponse.json({ error: "Feedback review access required." }, { status: 403 }) };
  }
  return { ...auth, access };
}

export async function GET(request) {
  const ctx = await authorize(request);
  if (ctx.response) return ctx.response;
  const status = new URL(request.url).searchParams.get("status") || "all";
  if (status !== "all" && !STATUSES.has(status)) {
    return NextResponse.json({ error: "Invalid feedback filter." }, { status: 400 });
  }
  let query = ctx.admin.from("app_feedback")
    .select("id, user_email, rating, kind, page_path, message, status, created_at, reviewed_at, reviewed_by")
    .order("created_at", { ascending: false }).limit(250);
  if (status !== "all") query = query.eq("status", status);
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "Could not load feedback." }, { status: 503 });
  return NextResponse.json({ feedback: data || [] }, { headers: noStore });
}

export async function PATCH(request) {
  const ctx = await authorize(request);
  if (ctx.response) return ctx.response;
  let body;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const id = typeof body?.id === "string" ? body.id : "";
  const status = typeof body?.status === "string" ? body.status : "";
  if (!UUID.test(id) || !STATUSES.has(status)) {
    return NextResponse.json({ error: "Choose a valid feedback item and status." }, { status: 400 });
  }
  const reviewedAt = status === "reviewed" ? new Date().toISOString() : null;
  const { data, error } = await ctx.admin.from("app_feedback").update({
    status,
    reviewed_at: reviewedAt,
    reviewed_by: status === "reviewed" ? ctx.user.email || "Admin" : null,
  }).eq("id", id).select("id, status, reviewed_at, reviewed_by").maybeSingle();
  if (error) return NextResponse.json({ error: "Could not update feedback." }, { status: 503 });
  if (!data) return NextResponse.json({ error: "Feedback item not found." }, { status: 404 });
  return NextResponse.json({ feedback: data }, { headers: noStore });
}
