import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFile(resolve(root, path), "utf8");
const exists = async (path) => {
  try {
    await access(resolve(root, path));
    return true;
  } catch {
    return false;
  }
};

test("Edge Function returns an encrypted per-device config envelope, not plaintext configuration", async () => {
  const edge = await read("supabase/functions/device-agent/index.ts");
  const helper = await read("supabase/functions/_shared/device-config-crypto.mjs");
  assert.match(edge, /encryptDeviceConfigEnvelope/);
  assert.match(edge, /configuration_envelope:\s*configurationEnvelope/);
  assert.doesNotMatch(edge, /config:\s*configuration,/);
  assert.match(helper, /AES-GCM/);
  assert.match(helper, /VikaTech-ESP32-Config-v1/);
});

test("firmware verifies the board/version-bound AES-GCM envelope and uses per-board placeholders", async () => {
  const firmware = await read("esp32.cpp");
  assert.match(firmware, /#include <mbedtls\/base64\.h>/);
  assert.match(firmware, /#include <mbedtls\/gcm\.h>/);
  assert.match(firmware, /mbedtls_gcm_auth_decrypt/);
  assert.match(firmware, /response\["configuration_envelope"\]/);
  assert.match(firmware, /vikatech-device-config-v1:/);
  assert.match(firmware, /VikaTech-ESP32-Config-v1\|/);
  assert.doesNotMatch(firmware, /response\["configuration"\]\.as<JsonObject>\(\)/);
  assert.doesNotMatch(firmware, /SUPABASE_SERVICE_KEY/);
  assert.match(firmware, /const char\* BOARD_IDENTIFIER = "esp32-unconfigured";/);
});

test("device-agent HTTPS keeps CA validation enabled", async () => {
  const firmware = await read("esp32.cpp");
  assert.match(firmware, /VikaTechSecureClient secureClient/);
  assert.match(firmware, /secureClient\.useBuiltinCACertBundle\(\)/);
  assert.doesNotMatch(firmware, /\.setInsecure\s*\(/);
});

test("database snapshot RPC is restricted to service role", async () => {
  const sql = await read("supabase/device_management.sql");
  assert.match(sql, /create or replace function public\.device_agent_snapshot/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /revoke all on function public\.device_agent_snapshot\(text, text\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.device_agent_snapshot\(text, text\) to service_role/i);
});

test("admin fleet and configuration tracker remain responsive and exclude remote restart and monitoring logs pages", async () => {
  const fleet = await read("src/app/admin/DeviceFleet.jsx");
  const tracker = await read("src/app/admin/devices/[boardId]/update/page.jsx");
  const configuration = await read("src/app/api/admin/devices/[boardId]/configuration/route.js");
  assert.match(fleet, /sm:flex-row|sm:grid-cols/);
  assert.match(fleet, /Back to VikaTech site/);
  assert.match(fleet, /Download Board \.ino/);
  assert.doesNotMatch(fleet, /\/restart/);
  assert.doesNotMatch(fleet, /\/logs/);
  assert.match(tracker, /checking_wifi/);
  assert.match(tracker, /config_version|configuration/i);
  assert.match(tracker, /sm:flex-row|sm:grid-cols/);
  assert.match(configuration, /wifiSsid/);
  assert.match(configuration, /encrypted_wifi_password/);

  assert.equal(await exists("src/app/admin/devices/[boardId]/restart/page.jsx"), false);
  assert.equal(await exists("src/app/admin/devices/[boardId]/logs/page.jsx"), false);
  assert.equal(await exists("src/app/api/admin/devices/[boardId]/restart/route.js"), false);
  assert.equal(await exists("src/app/api/admin/devices/[boardId]/logs/route.js"), false);
  assert.equal(await exists("src/app/api/admin/hardware/[boardId]/restart/route.js"), false);
});
