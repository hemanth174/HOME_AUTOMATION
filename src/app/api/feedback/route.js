import { NextResponse } from "next/server";
import { authenticateUser } from "@/lib/adminServer";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, private" };
const KINDS = new Set(["idea", "issue", "praise", "other"]);

export async function POST(request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Open VikaTech to send feedback." }, { status: 403 });
  }
  if (Number(request.headers.get("content-length") || 0) > 8192) {
    return NextResponse.json({ error: "Feedback is too large." }, { status: 413 });
  }

  const auth = await authenticateUser(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const rating = Number(body.rating);
  const kind = typeof body.kind === "string" ? body.kind : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const pagePath = typeof body.pagePath === "string" ? body.pagePath.trim() : "/";
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Choose a rating from 1 to 5." }, { status: 400 });
  }
  if (!KINDS.has(kind)) return NextResponse.json({ error: "Choose a feedback topic." }, { status: 400 });
  if (message.length < 10 || message.length > 2000) {
    return NextResponse.json({ error: "Feedback must be 10 to 2,000 characters." }, { status: 400 });
  }
  if (pagePath.length > 240 || !pagePath.startsWith("/") || pagePath.startsWith("//")) {
    return NextResponse.json({ error: "Invalid page reference." }, { status: 400 });
  }

  const recent = await auth.admin.from("app_feedback").select("id")
    .eq("user_id", auth.user.id)
    .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
    .limit(5);
  if (recent.error) return NextResponse.json({ error: "Feedback is temporarily unavailable." }, { status: 503 });
  if (recent.data?.length >= 5) {
    return NextResponse.json({ error: "You’ve sent several notes recently. Please try again later." }, { status: 429 });
  }

  const { data, error } = await auth.admin.from("app_feedback").insert({
    user_id: auth.user.id,
    user_email: auth.user.email || "Unavailable",
    rating,
    kind,
    page_path: pagePath,
    message,
  }).select("id, created_at").single();
  if (error) return NextResponse.json({ error: "Feedback is temporarily unavailable." }, { status: 503 });
  return NextResponse.json({ feedback: data }, { status: 201, headers: noStore });
}
