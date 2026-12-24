/**
 * Delivers Request Sync and Report State events to Google HomeGraph.
 *
 * Deploy with:
 *   supabase functions deploy google-home-events --no-verify-jwt
 *
 * This endpoint is called by a Postgres trigger and authenticates the raw
 * request body with an HMAC secret. It also needs:
 *   GOOGLE_HOMEGRAPH_SERVICE_ACCOUNT_JSON
 *   GOOGLE_HOMEGRAPH_WEBHOOK_SECRET
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Do not enable REPORT_STATE_ENABLED in smarthome until this function and the
 * database triggers are installed and the service account can call HomeGraph.
 */

import { secretKey } from "../_shared/supabase-keys.mjs";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = secretKey((name: string) => Deno.env.get(name));
const GOOGLE_HOMEGRAPH_WEBHOOK_SECRET = Deno.env.get("GOOGLE_HOMEGRAPH_WEBHOOK_SECRET") ?? "";
const GOOGLE_HOMEGRAPH_SERVICE_ACCOUNT_JSON = Deno.env.get("GOOGLE_HOMEGRAPH_SERVICE_ACCOUNT_JSON") ?? "";
const GOOGLE_HOMEGRAPH_SCOPE = "https://www.googleapis.com/auth/homegraph";
const MAX_BODY_BYTES = 16_384;
const BOARD_ONLINE_GRACE_MS = 75_000;

type Event = {
  eventId: string;
  action: "request_sync" | "report_state";
  userId: string;
  deviceId: string;
};

type ServiceAccount = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

type GoogleToken = { value: string; expiresAt: number };
let cachedGoogleToken: GoogleToken | null = null;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function textToBase64Url(value: string): string {
  return bytesToBase64Url(new TextEncoder().encode(value));
}

function decodeHex(value: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function authenticateWebhook(request: Request, rawBody: string): Promise<boolean> {
  if (!GOOGLE_HOMEGRAPH_WEBHOOK_SECRET) return false;
  const timestamp = request.headers.get("x-vika-timestamp") ?? "";
  const suppliedHex = request.headers.get("x-vika-signature") ?? "";
  const supplied = decodeHex(suppliedHex);
  const timestampNumber = Number(timestamp);
  const now = Math.floor(Date.now() / 1000);
  if (!supplied || !Number.isSafeInteger(timestampNumber) || Math.abs(now - timestampNumber) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(GOOGLE_HOMEGRAPH_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(`${timestamp}.${rawBody}`),
  ));
  if (expected.length !== supplied.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected[i] ^ supplied[i];
  return mismatch === 0;
}

function loadServiceAccount(): ServiceAccount {
  const parsed: unknown = JSON.parse(GOOGLE_HOMEGRAPH_SERVICE_ACCOUNT_JSON);
  if (!isRecord(parsed) || typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") {
    throw new Error("Invalid Google service account configuration");
  }
  return parsed as ServiceAccount;
}

async function getGoogleAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedGoogleToken && cachedGoogleToken.expiresAt > now + 60) return cachedGoogleToken.value;

  const account = loadServiceAccount();
  const tokenUri = account.token_uri || "https://oauth2.googleapis.com/token";
  if (tokenUri !== "https://oauth2.googleapis.com/token") {
    throw new Error("Google service account token_uri is not the expected Google endpoint");
  }
  const keyPem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const keyBytes = Uint8Array.from(atob(keyPem), (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const header = textToBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = textToBase64Url(JSON.stringify({
    iss: account.client_email,
    scope: GOOGLE_HOMEGRAPH_SCOPE,
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${bytesToBase64Url(new Uint8Array(signature))}`;

  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const result: unknown = await response.json().catch(() => ({}));
  if (!response.ok || !isRecord(result) || typeof result.access_token !== "string") {
    throw new Error(`Google service token request failed with HTTP ${response.status}`);
  }
  const expiresIn = typeof result.expires_in === "number" ? result.expires_in : 3600;
  cachedGoogleToken = { value: result.access_token, expiresAt: now + expiresIn };
  return result.access_token;
}

async function callHomeGraph(path: string, body: Record<string, unknown>): Promise<boolean> {
  const accessToken = await getGoogleAccessToken();
  const response = await fetch(`https://homegraph.googleapis.com/v1/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const responseText = await response.text();
  if (response.status === 404) {
    // HomeGraph returns 404 for an unlinked user or a stale device ID. A new
    // SYNC request can reconcile stale devices; unlinked users are ignored.
    console.warn("HomeGraph has no matching linked user or device", { path });
    return false;
  }
  if (!response.ok) {
    console.error("HomeGraph API request failed", { path, status: response.status, response: responseText.slice(0, 1000) });
    throw new Error(`HomeGraph API returned HTTP ${response.status}`);
  }
  return true;
}

function createServiceClient() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

async function isGoogleHomeLinked(userId: string): Promise<boolean> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("google_home_linked_accounts")
    .select("user_id").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`Google Home link lookup failed: ${error.message}`);
  return Boolean(data);
}

async function reportState(event: Event): Promise<boolean> {
  if (!await isGoogleHomeLinked(event.userId)) return false;
  const supabase = createServiceClient();

  const { data: device, error: deviceError } = await supabase.from("devices")
    .select("id,user_id,board_id,is_on")
    .eq("id", event.deviceId)
    .eq("user_id", event.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (deviceError) throw new Error(`Device lookup failed: ${deviceError.message}`);
  if (!device) return false; // The queued update may have raced with device removal.

  const { data: board, error: boardError } = await supabase.from("boards")
    .select("id,last_seen,deleted_at")
    .eq("id", device.board_id)
    .eq("user_id", event.userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (boardError) throw new Error(`Board lookup failed: ${boardError.message}`);
  const age = Date.now() - new Date(board?.last_seen ?? "").getTime();
  const online = Boolean(board) && Number.isFinite(age) && age >= -10_000 && age < BOARD_ONLINE_GRACE_MS;

  return await callHomeGraph("devices:reportStateAndNotification", {
    requestId: event.eventId,
    agentUserId: event.userId,
    payload: {
      devices: {
        states: {
          [event.deviceId]: { online, on: Boolean(device.is_on) },
        },
      },
    },
  });
}

async function handleEvent(value: unknown) {
  if (!isRecord(value) || !isUuid(value.eventId) || !isUuid(value.userId) || !isUuid(value.deviceId) ||
    (value.action !== "report_state" && value.action !== "request_sync")) {
    return jsonResponse({ error: "invalid_event" }, 400);
  }
  const event = value as Event;
  if (event.action === "request_sync") {
    if (!await isGoogleHomeLinked(event.userId)) {
      return jsonResponse({ ok: true, skipped: "account_not_linked" });
    }
    const synced = await callHomeGraph("devices:requestSync", { agentUserId: event.userId, async: true });
    return jsonResponse({ ok: true, ...(synced ? {} : { skipped: "account_not_linked" }) });
  } else {
    await reportState(event);
  }
  return jsonResponse({ ok: true });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !GOOGLE_HOMEGRAPH_WEBHOOK_SECRET ||
    !GOOGLE_HOMEGRAPH_SERVICE_ACCOUNT_JSON) {
    console.error("google-home-events is missing required configuration");
    return jsonResponse({ error: "function_not_configured" }, 503);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "request_too_large" }, 413);
  }
  try {
    if (!await authenticateWebhook(request, rawBody)) return jsonResponse({ error: "unauthorized" }, 401);
  } catch (error) {
    console.error("google-home-events webhook authentication failed", error);
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }
  try {
    return await handleEvent(value);
  } catch (error) {
    console.error("google-home-events delivery failed", error);
    return jsonResponse({ error: "homegraph_delivery_failed" }, 502);
  }
});
