import { encryptDeviceConfigEnvelope } from "../_shared/device-config-crypto.mjs";
import { keyHeaders, secretKey } from "../_shared/supabase-keys.mjs";
const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE_ROLE_KEY = secretKey((name: string) => Deno.env.get(name));
const PROVISIONING_ENCRYPTION_KEY = Deno.env.get("PROVISIONING_ENCRYPTION_KEY") || "";
const WIFI_SSID_RE = /^[\x20-\x7e]{1,32}$/;
const WIFI_PASSWORD_RE = /^[\x20-\x7e]{8,63}$/;

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function headers() {
  return {
    ...keyHeaders(SERVICE_ROLE_KEY),
    "content-type": "application/json",
  };
}

async function rest(path: string, init: RequestInit = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...headers(), ...(init.headers || {}) },
    signal: init.signal || AbortSignal.timeout(6000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase REST ${response.status}: ${text.slice(0, 220)}`);
  }
  return text ? JSON.parse(text) : null;
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

function decodeBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function encodeBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function encryptProvisioningValue(value: string) {
  if (!PROVISIONING_ENCRYPTION_KEY) throw new Error("PROVISIONING_ENCRYPTION_KEY is not configured");
  const keyBytes = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(PROVISIONING_ENCRYPTION_KEY),
  ));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encryptedAndTag = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value),
  ));
  const tagStart = encryptedAndTag.length - 16;
  const ciphertext = encryptedAndTag.slice(0, tagStart);
  const tag = encryptedAndTag.slice(tagStart);
  return `${encodeBase64Url(iv)}.${encodeBase64Url(tag)}.${encodeBase64Url(ciphertext)}`;
}

async function decryptProvisioningValue(value: string) {
  if (!PROVISIONING_ENCRYPTION_KEY) throw new Error("PROVISIONING_ENCRYPTION_KEY is not configured");
  const [ivText, tagText, encryptedText] = value.split(".");
  if (!ivText || !tagText || !encryptedText) throw new Error("Encrypted configuration has invalid format");
  const keyBytes = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(PROVISIONING_ENCRYPTION_KEY),
  ));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const iv = decodeBase64Url(ivText);
  const tag = decodeBase64Url(tagText);
  const encrypted = decodeBase64Url(encryptedText);
  const ciphertextAndTag = new Uint8Array(encrypted.length + tag.length);
  ciphertextAndTag.set(encrypted);
  ciphertextAndTag.set(tag, encrypted.length);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertextAndTag);
  return new TextDecoder().decode(clear);
}

function validBoardIdentifier(value: unknown) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

async function getDevice(request: Request, boardIdentifier: unknown) {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (bearer.length < 32 || !validBoardIdentifier(boardIdentifier)) return null;
  const tokenHash = await sha256(bearer);
  const rows = await rest(
    `device_runtime_configs?device_token_hash=eq.${encodeURIComponent(tokenHash)}&revoked_at=is.null&select=board_id,user_id,device_token_hash,wifi_ssid,wifi_security,encrypted_wifi_password,config_version,applied_config_version,config_update_status`,
  );
  const config = Array.isArray(rows) ? rows[0] : null;
  if (!config) return null;

  const boards = await rest(
    `boards?id=eq.${encodeURIComponent(config.board_id)}&deleted_at=is.null&select=id,board_identifier,user_id`,
  );
  const board = Array.isArray(boards) ? boards[0] : null;
  if (!board || board.board_identifier !== boardIdentifier || board.user_id !== config.user_id) return null;
  return { token: bearer, config, board };
}

async function writeConfigEvent(
  config: Record<string, unknown>,
  status: string,
  message: string,
  createdBy = "device",
) {
  await rest("device_config_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      board_id: config.board_id,
      user_id: config.user_id,
      config_version: Number(config.config_version || 0),
      status,
      message: message.slice(0, 500),
      created_by: createdBy,
    }),
  });
}

async function recordDeviceHeartbeat(
  config: Record<string, unknown>,
  board: Record<string, unknown>,
  body: Record<string, unknown>,
) {
  const now = new Date().toISOString();
  const bootId = typeof body.boot_id === "string" ? body.boot_id.slice(0, 100) : "";
  const ip = typeof body.ip === "string" ? body.ip.slice(0, 64) : "";
  const uptimeMs = Number(body.uptime_ms);
  const currentSsid = typeof body.current_wifi_ssid === "string"
    ? body.current_wifi_ssid.slice(0, 32)
    : "";
  const currentSecurity = body.current_wifi_security === "open" || body.current_wifi_security === "wpa2_psk"
    ? body.current_wifi_security
    : "";
  const patch: Record<string, unknown> = {
    last_seen_at: now,
    last_direct_seen_at: now,
    updated_at: now,
  };
  if (ip) patch.last_ip = ip;
  if (Number.isSafeInteger(uptimeMs) && uptimeMs >= 0) patch.last_uptime_ms = uptimeMs;
  if (currentSsid) patch.applied_wifi_ssid = currentSsid;
  if (currentSecurity) patch.applied_wifi_security = currentSecurity;
  if (bootId && bootId !== String(config.last_boot_id || "")) {
    patch.last_boot_id = bootId;
    patch.last_boot_at = now;
  }

  // device_agent_snapshot has just stamped last_seen on both tables. Write again
  // only when a detail changed or the stored uptime is about a minute old.
  const uptimeAge = uptimeMs - Number(config.last_uptime_ms);
  const unchanged = !patch.last_boot_id &&
    (!ip || ip === String(config.last_ip || "")) &&
    (!currentSsid || currentSsid === String(config.applied_wifi_ssid || "")) &&
    (!currentSecurity || currentSecurity === String(config.applied_wifi_security || "")) &&
    config.last_uptime_ms != null && uptimeAge >= 0 && uptimeAge < 55_000;
  if (unchanged) return;

  await rest(
    `device_runtime_configs?board_id=eq.${encodeURIComponent(String(board.id))}&user_id=eq.${encodeURIComponent(String(board.user_id))}&revoked_at=is.null`,
    { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) },
  );
  Object.assign(config, patch);
}

async function poll(request: Request, body: Record<string, unknown>) {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const boardIdentifier = body.board_identifier;
  if (bearer.length < 32 || !validBoardIdentifier(boardIdentifier)) {
    return json({ error: "Device authentication failed" }, 401);
  }

  const snapshot = await rest("rpc/device_agent_snapshot", {
    method: "POST",
    body: JSON.stringify({
      p_device_token_hash: await sha256(bearer),
      p_board_identifier: boardIdentifier,
    }),
  });
  if (!snapshot?.ok || !snapshot?.config || !snapshot?.board) {
    return json({ error: "Device authentication failed" }, 401);
  }

  const config = snapshot.config as Record<string, unknown>;
  const board = snapshot.board as Record<string, unknown>;
  const userId = String(board.user_id || "");
  const boardId = String(board.id || "");
  const activeBoard = await rest("boards?id=eq." + encodeURIComponent(boardId) +
    "&deleted_at=is.null&select=id");
  if (!Array.isArray(activeBoard) || activeBoard.length === 0) {
    return json({ error: "Device authentication failed" }, 401);
  }

  // The snapshot RPC intentionally excludes encrypted secrets from its JSON
  // contract. Fetch the pending encrypted Wi-Fi value separately inside this
  // service-role function; it is only decrypted into the authenticated device
  // response when a valid configuration update is waiting.
  const updateWaiting = ["pending", "sending", "checking_wifi", "applying"]
    .includes(String(config.config_update_status || ""));
  if (updateWaiting) {
    const secretRows = await rest(
      "device_runtime_configs?board_id=eq." + encodeURIComponent(boardId) +
        "&user_id=eq." + encodeURIComponent(userId) +
        "&revoked_at=is.null&select=encrypted_wifi_password",
    );
    const secretConfig = Array.isArray(secretRows) ? secretRows[0] : null;
    if (secretConfig) config.encrypted_wifi_password = secretConfig.encrypted_wifi_password;
  }

  // On first authenticated check-in, record the network this board is already
  // connected to. Do this only when no admin-defined config exists; never let
  // a later device heartbeat overwrite an admin's pending Wi-Fi change.
  const existingSsid = String(config.wifi_ssid || "").trim();
  const currentSsid = typeof body.current_wifi_ssid === "string" ? body.current_wifi_ssid.trim() : "";
  const currentSecurity = body.current_wifi_security === "open" || body.current_wifi_security === "wpa2_psk"
    ? body.current_wifi_security
    : "";
  const currentPassword = typeof body.current_wifi_password === "string" ? body.current_wifi_password : "";
  const statusBeforeRegistration = String(config.config_update_status || "");
  let wifiConfigRegistered = existingSsid.length > 0;
  if (!existingSsid && statusBeforeRegistration === "unprovisioned" &&
      WIFI_SSID_RE.test(currentSsid) &&
      (currentSecurity === "open" || (currentSecurity === "wpa2_psk" && WIFI_PASSWORD_RE.test(currentPassword))) &&
      (currentSecurity !== "open" || currentPassword.length === 0)) {
    const initialPassword = currentSecurity === "wpa2_psk" ? await encryptProvisioningValue(currentPassword) : null;
    const initialVersion = Math.max(1, Number(config.config_version || 1));
    const registeredAt = new Date().toISOString();
    const registrationRows = await rest(
      "device_runtime_configs?board_id=eq." + encodeURIComponent(boardId) +
        "&user_id=eq." + encodeURIComponent(userId) +
        "&config_update_status=eq.unprovisioned",
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          wifi_ssid: currentSsid,
          wifi_security: currentSecurity,
          encrypted_wifi_password: initialPassword,
          applied_config_version: initialVersion,
          config_update_status: "applied",
          config_applied_at: registeredAt,
          last_seen_at: registeredAt,
          last_direct_seen_at: registeredAt,
          updated_at: registeredAt,
        }),
      },
    );
    if (Array.isArray(registrationRows) && registrationRows.length > 0) {
      config.wifi_ssid = currentSsid;
      config.wifi_security = currentSecurity;
      config.encrypted_wifi_password = initialPassword;
      config.applied_config_version = initialVersion;
      config.config_update_status = "applied";
      config.config_applied_at = registeredAt;
      wifiConfigRegistered = true;
      await writeConfigEvent(config, "applied", "Initial Wi-Fi settings registered from the authenticated ESP32 check-in.", "device");
    } else {
      // Another concurrent first check-in may already have registered it.
      // Re-fetch metadata without exposing or decrypting the stored secret.
      const savedRows = await rest(
        "device_runtime_configs?board_id=eq." + encodeURIComponent(boardId) +
          "&user_id=eq." + encodeURIComponent(userId) +
          "&select=wifi_ssid,wifi_security,config_version,applied_config_version,config_update_status",
      );
      const saved = Array.isArray(savedRows) ? savedRows[0] : null;
      if (saved?.wifi_ssid) {
        Object.assign(config, saved);
        wifiConfigRegistered = true;
      }
    }
  }

  await recordDeviceHeartbeat(config, board, body);

  let configuration: Record<string, unknown> | null = null;
  let commands: Record<string, unknown>[] = Array.isArray(snapshot.commands)
    ? snapshot.commands.filter((item: Record<string, unknown>) =>
        String(item.board_id || "") === boardId &&
        String(item.board_identifier || "") === String(board.board_identifier || ""))
    : [];
  const reportedVersion = Number(body.applied_config_version ?? config.applied_config_version ?? 0);
  const currentVersion = Number(config.config_version ?? 0);
  const ssid = String(config.wifi_ssid || "");
  let deliveryStatus = String(config.config_update_status || "");

  const configExpiry = Date.parse(String(config.config_expires_at || ""));
  if (["pending", "sending", "checking_wifi", "applying"].includes(deliveryStatus) &&
      Number.isFinite(configExpiry) && configExpiry <= Date.now()) {
    const expiryMessage = "Configuration delivery expired before the ESP32 confirmed application.";
    const expiredAt = new Date().toISOString();
    const expiredRows = await rest(
      "device_runtime_configs?board_id=eq." + encodeURIComponent(boardId) +
        "&user_id=eq." + encodeURIComponent(userId) +
        "&config_version=eq." + encodeURIComponent(String(currentVersion)) +
        "&config_update_status=in.(pending,sending,checking_wifi,applying)" +
        "&revoked_at=is.null",
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          config_update_status: "failed",
          last_error: expiryMessage,
          updated_at: expiredAt,
        }),
      },
    );
    if (Array.isArray(expiredRows) && expiredRows.length > 0) {
      config.config_update_status = "failed";
      config.last_error = expiryMessage;
      deliveryStatus = "failed";
      await writeConfigEvent(config, "failed", expiryMessage, "device-agent");
    } else {
      // A newer admin configuration or device acknowledgement won the race.
      // Do not continue this stale poll using its cached version/status.
      return json({
        ok: true,
        retry: true,
        reason: "configuration_changed_during_expiry_check",
      });
    }
  }

  if (currentVersion > reportedVersion && ssid.length > 0 &&
      deliveryStatus !== "failed" &&
      ["pending", "sending", "checking_wifi", "applying"].includes(deliveryStatus)) {
    let password = "";
    if (config.wifi_security === "wpa2_psk") {
      if (!config.encrypted_wifi_password) {
        throw new Error("WPA2 configuration is missing an encrypted password");
      }
      password = await decryptProvisioningValue(String(config.encrypted_wifi_password));
    }
    configuration = {
      version: currentVersion,
      wifi_ssid: ssid,
      wifi_security: config.wifi_security,
      wifi_password: password,
    };
    if (deliveryStatus === "pending") {
      const sendingRows = await rest(
        "device_runtime_configs?board_id=eq." + encodeURIComponent(boardId) +
          "&user_id=eq." + encodeURIComponent(userId) +
          "&config_version=eq." + encodeURIComponent(String(currentVersion)) +
          "&config_update_status=eq.pending&revoked_at=is.null",
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            config_update_status: "sending",
            updated_at: new Date().toISOString(),
          }),
        },
      );
      if (!Array.isArray(sendingRows) || sendingRows.length === 0) {
        // Another admin saved a newer version or the board's status advanced.
        // Never deliver the stale snapshot's payload; retry from a fresh poll.
        return json({
          ok: true,
          retry: true,
          reason: "configuration_changed_during_delivery_claim",
        });
      }
      config.config_update_status = "sending";
      deliveryStatus = "sending";
      await writeConfigEvent(config, "sending", "ESP32 checked in and received the pending configuration.", "device");
    }
  }

  // Mesh presence is used only for routing restart commands to nodes that
  // the authenticated leader can reach right now. Configuration secrets are
  // never returned for another board; Wi-Fi changes still require direct check-in.
  const isMeshGateway = body.mesh_gateway === true;
  if (isMeshGateway && userId && boardId) {
    const userBoards = await rest(
      "boards?user_id=eq." + encodeURIComponent(userId) + "&deleted_at=is.null&select=id,board_identifier",
    );
    const knownBoardIdByIdentifier: Record<string, string> = { [String(board.board_identifier)]: boardId };
    const knownIdentifierByBoardId: Record<string, string> = { [boardId]: String(board.board_identifier) };
    for (const item of Array.isArray(userBoards) ? userBoards : []) {
      if (typeof item.board_identifier === "string" && validBoardIdentifier(item.board_identifier)) {
        knownBoardIdByIdentifier[item.board_identifier] = String(item.id);
        knownIdentifierByBoardId[String(item.id)] = item.board_identifier;
      }
    }

    const meshNodes = Array.isArray(body.mesh_nodes) ? body.mesh_nodes.slice(0, 8) : [];
    const liveBoardIds: string[] = [];
    for (const node of meshNodes) {
      if (!node || !validBoardIdentifier(node.node_id)) continue;
      const lastSeenMs = Number(node.last_seen_ms);
      if (!Number.isFinite(lastSeenMs) || lastSeenMs < 0 || lastSeenMs > 45000) continue;
      const memberBoardId = knownBoardIdByIdentifier[String(node.node_id)];
      if (memberBoardId && memberBoardId !== boardId) liveBoardIds.push(memberBoardId);
    }

    const uniqueLiveIds = Array.from(new Set(liveBoardIds));
    if (uniqueLiveIds.length) {
      const idFilter = "in.(" + uniqueLiveIds.map((id) => encodeURIComponent(id)).join(",") + ")";
      const now = new Date().toISOString();
      await rest(
        "device_runtime_configs?board_id=" + idFilter + "&user_id=eq." + encodeURIComponent(userId),
        {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ last_mesh_seen_at: now, last_seen_at: now }),
        },
      );
      await rest(
        "boards?id=" + idFilter + "&user_id=eq." + encodeURIComponent(userId) + "&deleted_at=is.null",
        { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_seen: now }) },
      );

      // Members that have no recent direct device-agent connection can receive
      // restart commands through this gateway only. Commands are bound to this
      // gateway in gateway_board_id, so acknowledgements cannot be cross-routed.
      const configRows = await rest(
        "device_runtime_configs?board_id=" + idFilter +
          "&user_id=eq." + encodeURIComponent(userId) +
          "&select=board_id,last_direct_seen_at",
      );
      const directRecentlySeen = new Set<string>();
      for (const row of Array.isArray(configRows) ? configRows : []) {
        const directAt = row.last_direct_seen_at ? new Date(String(row.last_direct_seen_at)).getTime() : 0;
        const age = Date.now() - directAt;
        if (Number.isFinite(directAt) && age >= 0 && age < 120000) directRecentlySeen.add(String(row.board_id));
      }
      // Query all currently reachable mesh boards so a command already assigned
      // to this gateway is still delivered if the member regains direct Wi-Fi
      // connectivity before the gateway has forwarded the restart.
      const liveIdFilter = "in.(" + uniqueLiveIds.map((id) => encodeURIComponent(id)).join(",") + ")";
      const pendingRows = await rest(
        "device_commands?board_id=" + liveIdFilter +
          "&user_id=eq." + encodeURIComponent(userId) +
          "&command_type=eq.restart&status=eq.pending&expires_at=gt." + encodeURIComponent(now) +
          "&select=id,board_id,user_id,command_type,status,requested_at,expires_at,gateway_board_id",
      );
      for (const candidate of Array.isArray(pendingRows) ? pendingRows : []) {
        const commandId = String(candidate.id || "");
        const targetBoardId = String(candidate.board_id || "");
        const existingGatewayId = candidate.gateway_board_id ? String(candidate.gateway_board_id) : "";
        const targetIdentifier = knownIdentifierByBoardId[targetBoardId];
        if (!/^[0-9a-f-]{36}$/i.test(commandId) || !targetIdentifier || !validBoardIdentifier(targetIdentifier)) continue;
        if (existingGatewayId && existingGatewayId !== boardId) continue;

        // A fresh direct connection owns only commands that have not been
        // assigned to a gateway. Once assigned, finish the same gateway path.
        if (!existingGatewayId && directRecentlySeen.has(targetBoardId)) continue;

        let assigned = candidate;
        if (!existingGatewayId) {
          const assignmentRows = await rest(
            "device_commands?id=eq." + encodeURIComponent(commandId) +
              "&board_id=eq." + encodeURIComponent(targetBoardId) +
              "&user_id=eq." + encodeURIComponent(userId) +
              "&status=eq.pending&expires_at=gt." + encodeURIComponent(now) +
              "&or=(gateway_board_id.is.null,gateway_board_id.eq." + encodeURIComponent(boardId) + ")",
            {
              method: "PATCH",
              headers: { Prefer: "return=representation" },
              body: JSON.stringify({ gateway_board_id: boardId }),
            },
          );
          if (!Array.isArray(assignmentRows) || assignmentRows.length === 0) continue;
          assigned = assignmentRows[0];
        }
        commands.push({
          id: commandId,
          board_id: targetBoardId,
          board_identifier: targetIdentifier,
          command_type: "restart",
          status: String(assigned.status || "pending"),
          requested_at: assigned.requested_at,
          expires_at: assigned.expires_at,
          expires_at_epoch: Math.floor(Date.parse(String(assigned.expires_at)) / 1000),
          forwarded_via_board_id: boardId,
        });
      }
    }
  }

  // A configuration can be edited while this poll performs device discovery
  // and mesh routing. Before issuing its secret, re-check the exact version.
  // Never send an envelope from a stale snapshot after a newer admin save.
  if (configuration) {
    const latestRows = await rest(
      "device_runtime_configs?board_id=eq." + encodeURIComponent(boardId) +
        "&user_id=eq." + encodeURIComponent(userId) +
        "&revoked_at=is.null&select=config_version,config_update_status&limit=1",
    );
    const latest = Array.isArray(latestRows) ? latestRows[0] : null;
    const latestVersion = Number(latest?.config_version || 0);
    const latestStatus = String(latest?.config_update_status || "");
    if (!latest || latestVersion !== currentVersion ||
        !["sending", "checking_wifi", "applying"].includes(latestStatus)) {
      return json({
        ok: true,
        retry: true,
        reason: "configuration_changed_before_envelope_delivery",
      });
    }
  }

  // Encrypt pending Wi-Fi configuration for this exact device. Do not send
  // the plaintext password in the JSON body, even though HTTPS is required.
  const configurationEnvelope = configuration
    ? await encryptDeviceConfigEnvelope(
        bearer,
        String(board.board_identifier || ""),
        currentVersion,
        configuration,
      )
    : null;

  return json({
    ok: true,
    board_identifier: board.board_identifier,
    board_id: board.id,
    user_id: board.user_id,
    server_config_version: currentVersion,
    server_config_status: deliveryStatus || "unprovisioned",
    server_time: snapshot.server_time || new Date().toISOString(),
    wifi_config_registered: wifiConfigRegistered,
    devices: Array.isArray(snapshot.devices) ? snapshot.devices : [],
    alarms: Array.isArray(snapshot.alarms) ? snapshot.alarms : [],
    schedules: Array.isArray(snapshot.schedules) ? snapshot.schedules : [],
    configuration_envelope: configurationEnvelope,
    commands,
  });
}

async function updateConfigStatus(device: { config: Record<string, unknown> }, body: Record<string, unknown>) {
  const version = Number(body.version);
  const status = String(body.status || "");
  const valid = ["checking_wifi", "applying", "applied", "failed"];
  if (!Number.isInteger(version) || version < 1 || !valid.includes(status)) {
    return json({ error: "Invalid configuration acknowledgement" }, 400);
  }
  const currentVersion = Number(device.config.config_version);
  if (version !== currentVersion) {
    return json({ error: "This acknowledgement refers to an obsolete configuration version" }, 409);
  }

  const currentStatus = String(device.config.config_update_status || "pending");
  const terminalStatus = currentStatus === "applied" || currentStatus === "failed";
  if (terminalStatus) {
    // A terminal result is immutable. A late retry must not overwrite it,
    // and must be treated as safely ignored by firmware retry bookkeeping.
    return json({
      ok: true,
      ignored: true,
      reason: status === currentStatus ? "terminal_status_already_recorded" : "terminal_status_won_race",
      version,
      status: currentStatus,
    });
  }
  const rank: Record<string, number> = {
    pending: 0, sending: 1, checking_wifi: 2, applying: 3, applied: 4, failed: 4,
  };
  if ((rank[status] ?? -1) < (rank[currentStatus] ?? -1)) {
    return json({ ok: true, ignored: true, reason: "stale_status_transition" });
  }

  const acknowledgedAt = new Date().toISOString();
  const patch: Record<string, unknown> = {
    config_update_status: status,
    last_error: status === "failed" ? String(body.error || "Device rejected the configuration").slice(0, 500) : null,
    last_seen_at: acknowledgedAt,
    last_direct_seen_at: acknowledgedAt,
    updated_at: acknowledgedAt,
  };
  const currentSsid = typeof body.current_wifi_ssid === "string" ? body.current_wifi_ssid.slice(0, 32) : "";
  const currentSecurity = body.current_wifi_security === "open" || body.current_wifi_security === "wpa2_psk"
    ? body.current_wifi_security
    : "";
  if (status === "applied" && currentSsid && currentSecurity) {
    patch.applied_wifi_ssid = currentSsid;
    patch.applied_wifi_security = currentSecurity;
  }
  if (status === "applied") {
    patch.applied_config_version = version;
    patch.config_applied_at = new Date().toISOString();
  }
  const statusRows = await rest(
    "device_runtime_configs?board_id=eq." + encodeURIComponent(String(device.config.board_id)) +
      "&user_id=eq." + encodeURIComponent(String(device.config.user_id)) +
      "&config_version=eq." + encodeURIComponent(String(version)) +
      "&config_update_status=eq." + encodeURIComponent(currentStatus) +
      "&revoked_at=is.null",
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(patch),
    },
  );
  if (!Array.isArray(statusRows) || statusRows.length === 0) {
    // Distinguish a newer configuration version from an acknowledgement race
    // within this version. Ignore a newer/terminal state, but return a retryable
    // conflict when this status still needs to advance from the current state.
    const latestRows = await rest(
      "device_runtime_configs?board_id=eq." + encodeURIComponent(String(device.config.board_id)) +
        "&user_id=eq." + encodeURIComponent(String(device.config.user_id)) +
        "&select=config_version,config_update_status,revoked_at&limit=1",
    );
    const latest = Array.isArray(latestRows) ? latestRows[0] : null;
    if (!latest || latest.revoked_at || Number(latest.config_version) !== version) {
      return json({
        ok: true,
        ignored: true,
        reason: "configuration_version_changed_during_ack",
        version,
      });
    }
    const latestStatus = String(latest.config_update_status || "");
    const latestRank = rank[latestStatus] ?? -1;
    const requestedRank = rank[status] ?? -1;
    if (latestStatus === "applied" || latestStatus === "failed" || latestRank >= requestedRank) {
      return json({
        ok: true,
        ignored: true,
        reason: "newer_configuration_status_won_race",
        version,
        status: latestStatus,
      });
    }
    return json({
      error: "Configuration status changed while this acknowledgement was being saved. Retry on the next device poll.",
      code: "CONFIGURATION_STATUS_RACE",
    }, 409);
  }
  const messages: Record<string, string> = {
    checking_wifi: "ESP32 is checking whether the configured Wi-Fi network is visible.",
    applying: "ESP32 is attempting the new network and staging the settings.",
    applied: "ESP32 connected with the new configuration and saved it to NVS.",
    failed: String(body.error || "ESP32 rejected the configuration."),
  };
  await writeConfigEvent(device.config, status, messages[status] || status, "device");
  return json({ ok: true, version, status });
}

async function acknowledgeCommand(device: { config: Record<string, unknown>; board: Record<string, unknown> }, body: Record<string, unknown>) {
  const commandId = String(body.command_id || "");
  const status = String(body.status || "");
  const requestedTarget = String(body.target_board_identifier || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(commandId) || !["accepted", "completed", "failed"].includes(status)) {
    return json({ error: "Invalid command acknowledgement" }, 400);
  }

  const gatewayBoardId = String(device.config.board_id || "");
  const userId = String(device.config.user_id || "");
  const ownBoardIdentifier = String(device.board.board_identifier || "");
  let targetBoardId = gatewayBoardId;
  let gatewayFilter = "&gateway_board_id=is.null";

  // A board may acknowledge a mesh-member restart only when this authenticated
  // gateway was assigned that command by the device-agent poll. A gateway
  // cannot acknowledge another owner's command or an arbitrary board's ID.
  if (requestedTarget && requestedTarget !== ownBoardIdentifier) {
    if (!validBoardIdentifier(requestedTarget) || !gatewayBoardId || !userId) {
      return json({ error: "Invalid mesh command target" }, 400);
    }
    const targetRows = await rest(
      "boards?board_identifier=eq." + encodeURIComponent(requestedTarget) +
        "&user_id=eq." + encodeURIComponent(userId) + "&deleted_at=is.null&select=id,board_identifier",
    );
    const targetBoard = Array.isArray(targetRows) ? targetRows[0] : null;
    if (!targetBoard || String(targetBoard.id) === gatewayBoardId) {
      return json({ error: "Mesh target does not belong to this gateway owner" }, 403);
    }
    targetBoardId = String(targetBoard.id);
    gatewayFilter = "&gateway_board_id=eq." + encodeURIComponent(gatewayBoardId);
  } else if (requestedTarget && requestedTarget !== ownBoardIdentifier) {
    return json({ error: "Invalid command target" }, 400);
  }

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status,
    last_error: status === "failed" ? String(body.error || "Command failed").slice(0, 500) : null,
    result: { reported_by_device: true, message: String(body.message || "").slice(0, 300),
      acknowledged_by_board: ownBoardIdentifier },
  };
  if (status === "accepted") patch.accepted_at = now;
  if (status === "completed" || status === "failed") patch.completed_at = now;

  const rows = await rest(
    "device_commands?id=eq." + encodeURIComponent(commandId) +
      "&board_id=eq." + encodeURIComponent(targetBoardId) +
      "&user_id=eq." + encodeURIComponent(userId) +
      "&status=in.(pending,accepted)&expires_at=gt." + encodeURIComponent(now) + gatewayFilter,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) },
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    return json({ ok: true, ignored: true, reason: "already_acknowledged_or_not_assigned_to_this_gateway" });
  }
  return json({ ok: true, command_id: commandId, target_board_identifier: requestedTarget || ownBoardIdentifier, status });
}

async function handleDeviceDataAction(
  device: { config: Record<string, unknown>; board: Record<string, unknown> },
  body: Record<string, unknown>,
) {
  const action = String(body.action || "");
  const boardId = String(device.config.board_id || "");
  const userId = String(device.config.user_id || "");
  if (!boardId || !userId) return json({ error: "Device board is not registered" }, 409);

  // A heartbeat needs no relay rows, so answer it before loading them.
  if (action === "heartbeat") {
    const now = new Date().toISOString();
    await rest(
      "device_runtime_configs?board_id=eq." + encodeURIComponent(boardId) +
        "&user_id=eq." + encodeURIComponent(userId),
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ last_seen_at: now, last_direct_seen_at: now, updated_at: now }),
      },
    );
    await rest(
      "boards?id=eq." + encodeURIComponent(boardId) + "&user_id=eq." + encodeURIComponent(userId),
      { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_seen: now }) },
    );
    return json({ ok: true });
  }

  const deviceRows = await rest(
    "devices?board_id=eq." + encodeURIComponent(boardId) +
      "&user_id=eq." + encodeURIComponent(userId) + "&deleted_at=is.null" +
      "&select=id,name,relay_index,is_on,last_changed,feedback_on&order=relay_index.asc",
  );
  const devices = Array.isArray(deviceRows) ? deviceRows : [];
  const deviceIds = devices.map((item: Record<string, unknown>) => String(item.id || "")).filter(Boolean);
  const rawRelayIndex = Number(body.relay_index);
  const relayIndex = Number.isInteger(rawRelayIndex) ? rawRelayIndex : -1;
  const relay = devices.find((item: Record<string, unknown>) => Number(item.relay_index) === relayIndex);

  if (action === "read_relay") {
    if (relayIndex < 0 || relayIndex >= 4 || !relay) return json({ error: "Relay does not belong to this board" }, 404);
    return json({ ok: true, is_on: Boolean(relay.is_on), last_changed: relay.last_changed || null });
  }

  if (action === "set_relay") {
    if (relayIndex < 0 || relayIndex >= 4 || !relay || typeof body.state !== "boolean") {
      return json({ error: "A valid board relay and explicit boolean state are required" }, 400);
    }
    const rows = await rest(
      "devices?id=eq." + encodeURIComponent(String(relay.id)) +
        "&board_id=eq." + encodeURIComponent(boardId) +
        "&user_id=eq." + encodeURIComponent(userId) + "&select=id,is_on,last_changed",
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ is_on: body.state, last_changed: new Date().toISOString() }),
      },
    );
    if (!Array.isArray(rows) || !rows.length) return json({ error: "Relay update was not saved" }, 409);
    return json({ ok: true, is_on: Boolean(rows[0].is_on), last_changed: rows[0].last_changed || null });
  }

  if (action === "set_feedback") {
    if (relayIndex < 0 || relayIndex >= 4 || !relay || typeof body.state !== "boolean") {
      return json({ error: "A valid board relay and explicit feedback value are required" }, 400);
    }
    const rows = await rest(
      "devices?id=eq." + encodeURIComponent(String(relay.id)) +
        "&board_id=eq." + encodeURIComponent(boardId) +
        "&user_id=eq." + encodeURIComponent(userId) + "&select=id,feedback_on",
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ feedback_on: body.state }),
      },
    );
    if (!Array.isArray(rows) || !rows.length) return json({ error: "Feedback update was not saved" }, 409);
    return json({ ok: true, feedback_on: Boolean(rows[0].feedback_on) });
  }

  if (action === "poll_alarms") {
    if (!deviceIds.length) return json({ ok: true, alarms: [] });
    const idFilter = "in.(" + deviceIds.map((id) => encodeURIComponent(id)).join(",") + ")";
    const rows = await rest(
      "alarms?user_id=eq." + encodeURIComponent(userId) + "&deleted_at=is.null" +
        "&device_id=" + idFilter + "&fired=eq.false" +
        "&select=id,device_id,trigger_at,action,fired&order=trigger_at.asc",
    );
    return json({ ok: true, alarms: Array.isArray(rows) ? rows : [] });
  }

  if (action === "poll_schedules") {
    if (!deviceIds.length) return json({ ok: true, schedules: [] });
    const idFilter = "in.(" + deviceIds.map((id) => encodeURIComponent(id)).join(",") + ")";
    const rows = await rest(
      "schedules?user_id=eq." + encodeURIComponent(userId) + "&deleted_at=is.null" +
        "&device_id=" + idFilter + "&enabled=eq.true" +
        "&select=id,device_id,time,days,action,enabled&order=time.asc",
    );
    return json({ ok: true, schedules: Array.isArray(rows) ? rows : [] });
  }

  if (action === "claim_alarm") {
    const alarmId = String(body.alarm_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(alarmId)) {
      return json({ error: "A valid alarm ID is required" }, 400);
    }
    if (!deviceIds.length) return json({ ok: true, claimed: false });
    const idFilter = "in.(" + deviceIds.map((id) => encodeURIComponent(id)).join(",") + ")";
    const rows = await rest(
      "alarms?id=eq." + encodeURIComponent(alarmId) +
        "&user_id=eq." + encodeURIComponent(userId) + "&deleted_at=is.null" +
        "&device_id=" + idFilter + "&fired=eq.false&select=id",
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ fired: true }),
      },
    );
    return json({ ok: true, claimed: Array.isArray(rows) && rows.length > 0 });
  }

  if (action === "log_activity") {
    if (relayIndex < 0 || relayIndex >= 4 || !relay || typeof body.state !== "boolean") {
      return json({ error: "Activity log target is invalid for this board" }, 400);
    }
    const triggeredBy = String(body.triggered_by || "ESP32").slice(0, 80);
    await rest("activity_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        user_id: userId,
        device_id: relay.id,
        device_name: relay.name || "Device " + String(relayIndex + 1),
        action: body.state ? "turned ON" : "turned OFF",
        triggered_by: triggeredBy,
      }),
    });
    return json({ ok: true });
  }

  return null;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "POST required" }, 405);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !PROVISIONING_ENCRYPTION_KEY) {
    return json({ error: "Device agent is not configured on the server" }, 503);
  }
  try {
    const body = await request.json();
    const action = String(body.action || "poll");
    if (action === "poll") return await poll(request, body);

    const device = await getDevice(request, body.board_identifier);
    if (!device) return json({ error: "Device authentication failed" }, 401);

    if (action === "config_status") return await updateConfigStatus(device, body);
    if (action === "ack") return await acknowledgeCommand(device, body);
    const dataAction = await handleDeviceDataAction(device, body);
    if (dataAction) return dataAction;
    return json({ error: "Unsupported device action" }, 400);
  } catch (error) {
    console.error("device-agent failed", error);
    return json({ error: error instanceof Error ? error.message : "Device request failed" }, 500);
  }
});
