// Works with both Supabase key systems, so the legacy service_role key can be
// disabled without breaking a function. SUPABASE_SECRET_KEYS and
// SUPABASE_PUBLISHABLE_KEYS are JSON objects that Supabase supplies.
function fromJson(value) {
  try {
    const keys = JSON.parse(value || "{}");
    return typeof keys?.default === "string" ? keys.default : "";
  } catch {
    return "";
  }
}

export function secretKey(getEnv) {
  return fromJson(getEnv("SUPABASE_SECRET_KEYS")) || getEnv("SUPABASE_SERVICE_ROLE_KEY") || "";
}

export function publishableKey(getEnv) {
  return fromJson(getEnv("SUPABASE_PUBLISHABLE_KEYS")) || getEnv("SUPABASE_ANON_KEY") || "";
}

// New keys are not JWTs and belong only in the apikey header.
export function keyHeaders(key) {
  return key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}
