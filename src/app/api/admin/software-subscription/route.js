import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminServer";
import { mergeSoftwareSubscriptionSettings } from "@/lib/softwareSubscription";
import { getCachedSettings, updateInMemorySettings } from "@/app/api/software-subscription/route";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const auth = await requireAdmin(request, { permission: "software_plans" });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { data, error } = await auth.admin
      .from("app_settings")
      .select("value")
      .eq("key", "software_subscription")
      .maybeSingle();

    if (!error && data?.value) {
      const settings = mergeSoftwareSubscriptionSettings(data.value);
      updateInMemorySettings(settings);
      return NextResponse.json({ settings });
    }
  } catch {
    // Fall back to the cached catalog.
  }

  return NextResponse.json({ settings: getCachedSettings() });
}

export async function POST(request) {
  const auth = await requireAdmin(request, { permission: "software_plans" });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const body = await request.json();
    const updated = mergeSoftwareSubscriptionSettings({
      ...getCachedSettings(),
      ...body,
      updated_at: new Date().toISOString(),
    });

    updateInMemorySettings(updated);

    const { error } = await auth.admin
      .from("app_settings")
      .upsert({ key: "software_subscription", value: updated, updated_at: new Date().toISOString() });

    if (error) {
      return NextResponse.json({ error: error.message || "Could not persist software plans" }, { status: 500 });
    }

    return NextResponse.json({ settings: updated, success: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Failed to save software plans" }, { status: 500 });
  }
}
