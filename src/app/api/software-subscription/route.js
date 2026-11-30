import { NextResponse } from "next/server";
import { mergeSoftwareSubscriptionSettings } from "@/lib/softwareSubscription";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

let cachedSettings = mergeSoftwareSubscriptionSettings();

export async function GET() {
  try {
    const { data, error } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", "software_subscription")
      .maybeSingle();

    if (!error && data?.value) {
      cachedSettings = mergeSoftwareSubscriptionSettings(data.value);
    }
  } catch {
    // Keep the in-memory defaults when the settings table is unavailable.
  }

  return NextResponse.json({ settings: cachedSettings });
}

export function updateInMemorySettings(newSettings) {
  cachedSettings = mergeSoftwareSubscriptionSettings({ ...cachedSettings, ...newSettings });
}

export function getCachedSettings() {
  return cachedSettings;
}
