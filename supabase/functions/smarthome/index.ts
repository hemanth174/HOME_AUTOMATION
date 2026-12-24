/**
 * VikaTech Lighting Google Home Cloud-to-cloud fulfillment webhook.
 *
 * Deploy from the repository root with:
 *   supabase functions deploy smarthome --project-ref ojuvphlkzbxwjhqzexbt --no-verify-jwt
 *
 * `--no-verify-jwt` is required because Google forwards the user's linked
 * Supabase OAuth access token. The function still validates that token below
 * with `supabase.auth.getUser(token)` before accessing any device rows.
 * Configure SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY as
 * function secrets (Supabase normally injects them). Device queries use the
 * user's access token and are additionally filtered by the verified user ID.
 *
 * Uses the existing public.devices and public.boards schema. Changing is_on
 * follows the existing devices_mqtt_dispatch trigger to the MQTT gateway.
 * Verify the trigger and user-scoped devices/boards RLS policies are installed.
 */

import { publishableKey, secretKey } from "../_shared/supabase-keys.mjs";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = publishableKey((name: string) => Deno.env.get(name));
const SUPABASE_SERVICE_ROLE_KEY = secretKey((name: string) => Deno.env.get(name));

const INTENTS = {
  sync: "action.devices.SYNC",
  query: "action.devices.QUERY",
  execute: "action.devices.EXECUTE",
  disconnect: "action.devices.DISCONNECT",
} as const;

const COMMANDS = {
  onOff: "action.devices.commands.OnOff",
} as const;

const TRAITS = {
  onOff: "action.devices.traits.OnOff",
} as const;

const MAX_BODY_BYTES = 1_000_000;
const MAX_DEVICE_ID_LENGTH = 256;
const REPORT_STATE_ENABLED = Deno.env.get("GOOGLE_HOMEGRAPH_ENABLED") === "true";

type JsonObject = Record<string, unknown>;
type DevicePatch = { is_on?: boolean };
type DeviceRow = {
  id: string;
  user_id: string;
  board_id: string;
  name: string | null;
  is_on: boolean | null;
};
type BoardRow = { id: string; last_seen: string | null; deleted_at: string | null };
type OwnedDevice = DeviceRow & { online: boolean };
const BOARD_ONLINE_GRACE_MS = 75_000;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function corsHeaders() {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-max-age": "86400",
    "cache-control": "no-store",
    vary: "Origin",
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(), "content-type": "application/json; charset=utf-8" },
  });
}

function getBearerToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^\s*Bearer\s+(\S+)\s*$/i);
  return match?.[1] ?? null;
}

function createUserClient(accessToken: string) {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
    global: {
      // Keep this client request-scoped so concurrent users cannot share an
      // Authorization header. RLS sees the same user token as getUser().
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  });
}

function createServiceClient() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
}

function validDeviceId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_DEVICE_ID_LENGTH;
}

function deviceType(name: string | null): string {
  return /\bfan\b/i.test(name ?? "") ? "action.devices.types.FAN" :
    /\b(light|lamp|bulb)\b/i.test(name ?? "") ? "action.devices.types.LIGHT" :
    "action.devices.types.SWITCH";
}

function toGoogleDevice(row: OwnedDevice) {
  return {
    id: String(row.id),
    type: deviceType(row.name),
    traits: [TRAITS.onOff],
    name: { name: row.name?.trim() || "Smart switch" },
    willReportState: REPORT_STATE_ENABLED,
  };
}

function stateFor(row: OwnedDevice) {
  return {
    online: row.online,
    on: Boolean(row.is_on),
  };
}

async function getOwnedDevices(
  supabase: ReturnType<typeof createUserClient>, userId: string, ids?: string[],
): Promise<OwnedDevice[]> {
  let query = supabase.from("devices").select("id,user_id,board_id,name,is_on")
    .eq("user_id", userId).is("deleted_at", null);
  if (ids) query = query.in("id", ids);
  const { data: devices, error } = await query.order("name", { ascending: true });
  if (error) throw new Error(`devices lookup: ${error.message}`);
  if (!devices?.length) return [];

  const boardIds = [...new Set((devices as DeviceRow[]).map((device) => device.board_id))];
  const { data: boards, error: boardError } = await supabase.from("boards")
    .select("id,last_seen,deleted_at").eq("user_id", userId).in("id", boardIds)
    .is("deleted_at", null);
  if (boardError) throw new Error(`boards lookup: ${boardError.message}`);
  const byBoardId = new Map(((boards ?? []) as BoardRow[]).map((board) => [board.id, board]));
  const now = Date.now();
  return (devices as DeviceRow[]).filter((device) => byBoardId.has(device.board_id))
    .map((device) => {
      const lastSeen = byBoardId.get(device.board_id)?.last_seen;
      const age = now - new Date(lastSeen ?? "").getTime();
      return { ...device, online: Number.isFinite(age) && age >= -10_000 && age < BOARD_ONLINE_GRACE_MS };
    });
}

async function readJson(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    throw new Error("request_too_large");
  }
  return JSON.parse(raw);
}

function requestIdOf(body: JsonObject): string | null {
  return typeof body.requestId === "string" && body.requestId.length > 0 && body.requestId.length <= 256
    ? body.requestId
    : null;
}

function intentInput(body: JsonObject): JsonObject | null {
  if (!Array.isArray(body.inputs) || body.inputs.length !== 1 || !isObject(body.inputs[0])) return null;
  return body.inputs[0];
}

async function handleSync(supabase: ReturnType<typeof createUserClient>, userId: string, requestId: string) {
  const rows = await getOwnedDevices(supabase, userId);
  const now = new Date().toISOString();
  const { error: linkError } = await createServiceClient().from("google_home_linked_accounts").upsert({
    user_id: userId,
    linked_at: now,
    updated_at: now,
  }, { onConflict: "user_id" });
  if (linkError) throw new Error(`Google Home link lookup: ${linkError.message}`);
  return jsonResponse({
    requestId,
    payload: {
      agentUserId: userId,
      devices: rows.map(toGoogleDevice),
    },
  });
}

async function handleQuery(
  supabase: ReturnType<typeof createUserClient>,
  userId: string,
  requestId: string,
  payload: unknown,
) {
  if (!isObject(payload) || !Array.isArray(payload.devices) ||
    payload.devices.some((device) => !isObject(device) || !validDeviceId(device.id))) {
    return jsonResponse({ error: "invalid_query_payload" }, 400);
  }

  const requestedIds = [...new Set(payload.devices.map((device) => (device as JsonObject).id as string))];
  if (requestedIds.length === 0) {
    return jsonResponse({ requestId, payload: { devices: {} } });
  }

  const rows = await getOwnedDevices(supabase, userId, requestedIds);
  const byId = new Map(rows.map((row) => [String(row.id), row]));
  const devices: Record<string, unknown> = {};

  for (const id of requestedIds) {
    const row = byId.get(id);
    if (!row) {
      devices[id] = { status: "ERROR", errorCode: "deviceNotFound" };
    } else if (!row.online) {
      devices[id] = { status: "OFFLINE", ...stateFor(row) };
    } else {
      // QUERY places trait state keys beside status in each device entry.
      devices[id] = { status: "SUCCESS", ...stateFor(row) };
    }
  }

  return jsonResponse({ requestId, payload: { devices } });
}

type ExecuteTarget = { patch: DevicePatch; errorCode?: string };

function collectExecuteTargets(payload: unknown): Map<string, ExecuteTarget> | null {
  if (!isObject(payload) || !Array.isArray(payload.commands)) return null;
  const targets = new Map<string, ExecuteTarget>();

  for (const command of payload.commands) {
    if (!isObject(command) || !Array.isArray(command.devices) || !Array.isArray(command.execution) ||
      command.devices.some((device) => !isObject(device) || !validDeviceId(device.id))) {
      return null;
    }

    for (const device of command.devices as JsonObject[]) {
      const id = device.id as string;
      const target = targets.get(id) ?? { patch: {} };
      targets.set(id, target);

      for (const execution of command.execution) {
        if (!isObject(execution) || typeof execution.command !== "string") {
          target.errorCode = "invalidParameters";
          continue;
        }

        const params = isObject(execution.params) ? execution.params : {};
        if (execution.command === COMMANDS.onOff) {
          if (typeof params.on !== "boolean") target.errorCode = "invalidParameters";
          else target.patch.is_on = params.on;
        } else {
          target.errorCode = "notSupported";
        }
      }

      if (command.execution.length === 0) target.errorCode = "invalidParameters";
    }
  }

  return targets;
}

function executeResult(id: string, status: "SUCCESS" | "OFFLINE" | "ERROR", options: {
  states?: ReturnType<typeof stateFor> | { online: false };
  errorCode?: string;
} = {}) {
  return {
    ids: [id],
    status,
    ...(options.states ? { states: options.states } : {}),
    ...(options.errorCode ? { errorCode: options.errorCode } : {}),
  };
}

async function handleExecute(
  supabase: ReturnType<typeof createUserClient>,
  userId: string,
  requestId: string,
  payload: unknown,
) {
  const targets = collectExecuteTargets(payload);
  if (!targets) return jsonResponse({ error: "invalid_execute_payload" }, 400);

  const ids = [...targets.keys()];
  if (ids.length === 0) return jsonResponse({ requestId, payload: { commands: [] } });

  const eligibleIds = ids.filter((id) => {
    const target = targets.get(id)!;
    return !target.errorCode && Object.keys(target.patch).length > 0;
  });

  let existingById = new Map<string, OwnedDevice>();
  if (eligibleIds.length > 0) {
    const rows = await getOwnedDevices(supabase, userId, eligibleIds);
    existingById = new Map(rows.map((row) => [String(row.id), row]));
  }

  const commands = await Promise.all(ids.map(async (id) => {
    const target = targets.get(id)!;
    if (target.errorCode) return executeResult(id, "ERROR", { errorCode: target.errorCode });
    if (Object.keys(target.patch).length === 0) {
      return executeResult(id, "ERROR", { errorCode: "invalidParameters" });
    }

    const existing = existingById.get(id);
    if (!existing) return executeResult(id, "ERROR", { errorCode: "deviceNotFound" });
    if (!existing.online) return executeResult(id, "OFFLINE", { states: { online: false } });

    const { data, error } = await supabase
      .from("devices")
      .update({ ...target.patch, last_changed: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId)
      .select("id,user_id,board_id,name,is_on")
      .maybeSingle();

    if (error) {
      console.error("smarthome EXECUTE database update failed", { deviceId: id, message: error.message });
      return executeResult(id, "ERROR", { errorCode: "hardError" });
    }
    if (!data) return executeResult(id, "ERROR", { errorCode: "deviceNotFound" });

    const updated = { ...(data as DeviceRow), online: existing.online };
    return executeResult(id, "SUCCESS", { states: stateFor(updated) });
  }));

  return jsonResponse({ requestId, payload: { commands } });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error("smarthome is missing a required Supabase key");
    return jsonResponse({ error: "function_not_configured" }, 500);
  }

  const accessToken = getBearerToken(request);
  if (!accessToken) return jsonResponse({ error: "unauthorized" }, 401);

  const supabase = createUserClient(accessToken);
  let user: { id: string } | null = null;
  let verificationError: { name?: string; status?: number } | null = null;
  try {
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (!error && data.user?.id) user = { id: data.user.id };
    else if (error) verificationError = error;
  } catch (error) {
    // A transport failure is not evidence of a bad token; allow Google to
    // retry after a temporary Auth service outage.
    console.error("smarthome token verification unavailable", error);
    return jsonResponse({ error: "authentication_unavailable" }, 503);
  }
  if (!user) {
    if (
      verificationError?.name === "AuthRetryableFetchError" ||
      (verificationError?.status !== undefined && verificationError.status >= 500)
    ) {
      console.error("smarthome token verification service error", verificationError);
      return jsonResponse({ error: "authentication_unavailable" }, 503);
    }
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  let body: unknown;
  try {
    body = await readJson(request);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === "request_too_large";
    return jsonResponse({ error: tooLarge ? "request_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }
  if (!isObject(body)) return jsonResponse({ error: "invalid_request" }, 400);

  const requestId = requestIdOf(body);
  const input = intentInput(body);
  if (!requestId || !input || typeof input.intent !== "string") {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  try {
    switch (input.intent) {
      case INTENTS.sync:
        return await handleSync(supabase, user.id, requestId);
      case INTENTS.query:
        return await handleQuery(supabase, user.id, requestId, input.payload);
      case INTENTS.execute:
        return await handleExecute(supabase, user.id, requestId, input.payload);
      case INTENTS.disconnect:
        {
          const { error } = await createServiceClient().from("google_home_linked_accounts")
            .delete().eq("user_id", user.id);
          if (error) throw new Error(`Google Home unlink: ${error.message}`);
          console.info("Google Home account unlinked", { userId: user.id, at: new Date().toISOString() });
        }
        return jsonResponse({});
      default:
        return jsonResponse({ error: "unsupported_intent" }, 400);
    }
  } catch (error) {
    console.error("smarthome fulfillment failed unexpectedly", error);
    return jsonResponse({ error: "backend_failure" }, 500);
  }
});
