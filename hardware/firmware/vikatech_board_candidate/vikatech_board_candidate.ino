#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <esp_arduino_version.h>
#include <ArduinoJson.h>
#include <WebSocketsClient.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <time.h>
#include <esp_system.h>
#include <esp_heap_caps.h>
#include <esp_task_wdt.h>
#include <mbedtls/md.h>
#include <mbedtls/base64.h>
#include <mbedtls/gcm.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/semphr.h>
#include <esp_crt_bundle.h>

// Arduino-ESP32 3.3.x removed WiFiClientSecure::useBuiltinCACertBundle(),
// but the underlying secure client still exposes the certificate-bundle hook.
// Keep CA validation enabled without falling back to insecure TLS.
class VikaTechSecureClient : public WiFiClientSecure {
public:
  void useBuiltinCACertBundle() {
    _use_ca_bundle = true;
    sslclient->bundle_attach_cb = &esp_crt_bundle_attach;
  }
};

#define NUM_DEVICES 4
const char* FIRMWARE_VERSION = "2.1.0-candidate";

// Websites allowed to use the local API from a browser. The handheld remote,
// follower boards and native apps send no Origin header and are not affected.
// Add your own domain here before flashing if the website moves.
const char* const ALLOWED_WEB_ORIGINS[] = {
  "https://home-automation-mauve-one.vercel.app",
  "http://localhost:3000",
};
const int RELAY_PINS[NUM_DEVICES] = {32, 33, 25, 26};
const int INPUT_PINS[NUM_DEVICES] = {19, 18, 5, 15};
String homeWifiSSID = "";
String homeWifiPassword = "";
String homeWifiSecurity = "wpa2_psk";
bool mdnsActive = false;
volatile bool wifiConfigPending = false;
volatile bool remoteWifiUpdateInProgress = false;

// Generic placeholders: each board's values are injected when downloading
// its individual .ino file from the Admin Panel Hardware Fleet.
// Never embed Supabase service-role keys or board secrets in this template.
const char* BOARD_IDENTIFIER = "esp32-unconfigured";
const char* DEVICE_AGENT_URL = "";
const char* DEVICE_TOKEN = "";
String deviceAuthToken = "";
String deviceBootId = "";
String lastDeviceError = "";
uint32_t deviceConfigVersion = 1;

// The current real-time command path is JSON over WSS through the custom MQTT
// backend. The ESP32 discovers the active HTTPS URL from app_discovery.
const char* DISCOVERY_SUPABASE_URL = "";
const char* DISCOVERY_SUPABASE_ANON_KEY = "";
const char* DISCOVERY_TABLE = "app_discovery";
const char* DEVICE_WS_PATH = "/device";
const char* DEVICE_WS_TOKEN = "";

// First-boot home Wi-Fi is injected per board during enrollment download.
// NVS remains authoritative after boot, and a new seed re-enrolls the board.
const char* HOME_WIFI_SSID = "";
const char* HOME_WIFI_PASSWORD = "";
const char* HOME_WIFI_SECURITY = "wpa2_psk";
const char* HOME_WIFI_SEED = "";

// Mesh credentials are injected per installation during enrollment download.
const char* MESH_SSID = "";
const char* MESH_PASS = "";
IPAddress AP_IP(192, 168, 4, 1);
IPAddress AP_GATEWAY(192, 168, 4, 1);
IPAddress AP_SUBNET(255, 255, 255, 0);

String boardUUID = "";
String boardUserUUID = "";
String deviceUUIDs[NUM_DEVICES] = {"", "", "", ""};
String deviceNames[NUM_DEVICES] = {"Device 1", "Device 2", "Device 3", "Device 4"};
bool isRelayOn[NUM_DEVICES] = {false, false, false, false};
unsigned long relayLastCommandMs[NUM_DEVICES] = {0, 0, 0, 0};
bool relayLastCommandState[NUM_DEVICES] = {false, false, false, false};
#define MAX_RECENT_COMMANDS 16
String recentCommandIds[MAX_RECENT_COMMANDS];
int recentCommandCursor = 0;
const unsigned long CLOUD_COMMAND_SETTLE_GRACE_MS = 3000;
bool lastInputRead[NUM_DEVICES] = {HIGH, HIGH, HIGH, HIGH};
bool confirmedInputState[NUM_DEVICES] = {HIGH, HIGH, HIGH, HIGH};
unsigned long lastDebounceTime[NUM_DEVICES] = {0, 0, 0, 0};
const unsigned long DEBOUNCE_DELAY = 50;
unsigned long lastSerialDumpTime = 0;
const unsigned long SERIAL_DUMP_INTERVAL = 15000;

WebSocketsClient deviceWebSocket;
WebServer server(80);
Preferences preferences;
SemaphoreHandle_t preferencesMutex = nullptr;
SemaphoreHandle_t offlineQueueMutex = nullptr;
SemaphoreHandle_t relayMutex = nullptr;
SemaphoreHandle_t cloudStateMutex = nullptr;
// Serialize outbound HTTPS TLS handshakes (and initial WSS handshakes) so
// concurrent TLS contexts never exhaust or fragment internal heap.
// Already-connected WSS frames run outside this mutex.
SemaphoreHandle_t cloudTransportMutex = nullptr;
class CloudTransportGuard {
public:
  explicit CloudTransportGuard(TickType_t waitTicks = portMAX_DELAY)
    : locked(cloudTransportMutex && xSemaphoreTake(cloudTransportMutex, waitTicks) == pdTRUE) {}
  ~CloudTransportGuard() { if (locked) xSemaphoreGive(cloudTransportMutex); }
  bool acquired() const { return locked; }
private:
  bool locked;
  CloudTransportGuard(const CloudTransportGuard&) = delete;
  CloudTransportGuard& operator=(const CloudTransportGuard&) = delete;
};

TaskHandle_t cloudSyncTaskHandle = nullptr;
TaskHandle_t cloudPollTaskHandle = nullptr;
TaskHandle_t deviceGatewayTaskHandle = nullptr;
volatile bool cloudDevicesReady = false;
volatile bool forceImmediateCloudPoll = false;

static constexpr time_t MIN_VALID_EPOCH = 1700000000L;
const unsigned long MQTT_FALLBACK_POLL_INTERVAL = 10000;
const unsigned long HEARTBEAT_INTERVAL = 60000;
const unsigned long FEEDBACK_RETRY_INTERVAL = 1000;

struct PendingUpdate {
  int deviceIndex;
  bool state;
  bool isFeedback;
  bool pending;
  String queuedAt;
  unsigned long queuedAtMillis;
};
#define MAX_PENDING 16
PendingUpdate offlineQueue[MAX_PENDING];
int queueCount = 0;
const unsigned long QUEUED_COMMAND_GRACE_MS = 30000;

enum NodeRole { ROLE_IDLE, ROLE_LEADER, ROLE_MEMBER };
NodeRole localRole = ROLE_IDLE;
struct MeshNode {
  String nodeId;
  String ip;
  unsigned long lastSeen;
  int devicesCount;
  bool active;
};
#define MAX_MESH_NODES 8
// Eight follower boards, one handheld remote, and one local phone can join the AP.
// Arduino-ESP32 defaults this limit to four stations when the argument is omitted.
constexpr uint8_t MESH_MAX_AP_STATIONS = MAX_MESH_NODES + 2;
MeshNode meshNodes[MAX_MESH_NODES];
int meshNodeCount = 0;
struct MeshDeviceCache {
  String nodeId;
  int relayIndex;
  bool isOn;
  bool feedbackKnown;
  bool feedbackOn;
};
#define MAX_MESH_DEVICE_CACHE (MAX_MESH_NODES * NUM_DEVICES)
MeshDeviceCache meshDeviceCache[MAX_MESH_DEVICE_CACHE];
int meshCacheCount = 0;

unsigned long lastWifiRetry     = 0;  const unsigned long WIFI_RETRY_INTERVAL        = 3000;
unsigned long lastLeaderWifiTry = 0;  const unsigned long LEADER_WIFI_RETRY_INTERVAL = 30000;
unsigned long lastHomeWifiBegin = 0;
unsigned long homeWifiAttemptStartedAt = 0;
volatile bool homeWifiAttemptInProgress = false;
const unsigned long HOME_WIFI_ATTEMPT_TIMEOUT = 12000;
const unsigned long HOME_WIFI_BEGIN_GUARD = 15000;
unsigned long lastRoleEval      = 0;  const unsigned long ROLE_EVAL_INTERVAL       = 5000;
unsigned long lastMemberJoin    = 0;  const unsigned long MESH_JOIN_INTERVAL       = 25000;
unsigned long lastHomeWifiProbe = 0;  const unsigned long HOME_WIFI_PROBE_INTERVAL = 300000;

// State-driven mesh role election so scans/joins never block loop().
enum RoleElectionState { ROLE_ELECTION_IDLE, ROLE_ELECTION_SCANNING, ROLE_ELECTION_JOINING };
RoleElectionState roleElectionState = ROLE_ELECTION_IDLE;
unsigned long roleElectionStartedAt = 0;
unsigned long roleElectionIdleSince = 0;
const unsigned long ROLE_SCAN_TIMEOUT_MS = 15000;
const unsigned long ROLE_JOIN_TIMEOUT_MS = 10000;

enum MemberWifiProbeState { MEMBER_WIFI_PROBE_IDLE, MEMBER_WIFI_PROBE_HOME, MEMBER_WIFI_PROBE_MESH };
MemberWifiProbeState memberWifiProbeState = MEMBER_WIFI_PROBE_IDLE;
unsigned long memberWifiProbeStartedAt = 0;
const unsigned long MEMBER_HOME_CONNECT_TIMEOUT_MS = 4000;
const unsigned long MEMBER_MESH_REJOIN_TIMEOUT_MS = 8000;

// Independent supervisor: restart if the main Arduino loop stalls for >30s.
volatile uint32_t mainLoopHeartbeatMs = 0;
TaskHandle_t mainLoopWatchdogTaskHandle = nullptr;
const uint32_t MAIN_LOOP_STALL_TIMEOUT_MS = 30000;

unsigned long leaderUptimeMillis = 0;
String deviceGatewayHost = "";
uint16_t deviceGatewayPort = 443;
String deviceGatewayPath = "";
String deviceGatewayHeaders = "";
bool deviceGatewayTls = true;
volatile bool deviceGatewayConnected = false;

constexpr uint8_t WSS_STATUS_LED = 2;
constexpr bool WSS_LED_ACTIVE_HIGH = true;
constexpr unsigned long WSS_LED_ON_MS = 90;
constexpr unsigned long WSS_LED_GAP_MS = 110;
constexpr unsigned long WSS_LED_PAUSE_MS = 900;

void setWssLed(bool lit) {
  digitalWrite(WSS_STATUS_LED, (lit == WSS_LED_ACTIVE_HIGH) ? HIGH : LOW);
}

void updateWssLed() {
  static bool wasConnected = false;
  static bool ledLit = false;
  static uint8_t flashes = 0;
  static unsigned long nextChangeAt = 0;
  const bool connected = deviceGatewayConnected;
  if (!connected) {
    if (wasConnected || ledLit) setWssLed(false);
    wasConnected = false;
    ledLit = false;
    flashes = 0;
    return;
  }
  const unsigned long now = millis();
  if (!wasConnected) {
    wasConnected = true;
    nextChangeAt = now;
  }
  if (static_cast<long>(now - nextChangeAt) < 0) return;
  if (ledLit) {
    setWssLed(false);
    ledLit = false;
    nextChangeAt = now + (flashes == 3 ? WSS_LED_PAUSE_MS : WSS_LED_GAP_MS);
  } else {
    if (flashes == 3) flashes = 0;
    setWssLed(true);
    ledLit = true;
    ++flashes;
    nextChangeAt = now + WSS_LED_ON_MS;
  }
}

volatile bool wssHandshakeInProgress = false;
volatile unsigned long wssHandshakeStartedAt = 0;
volatile bool mqttBrokerStatusKnown = false;
volatile bool mqttBrokerConnected = false;
volatile unsigned long lastMqttStatusHeartbeatMs = 0;
const unsigned long MQTT_STATUS_TIMEOUT_MS = 45000;
volatile unsigned long activePollingIntervalMs = MQTT_FALLBACK_POLL_INTERVAL;
unsigned long lastDeviceGatewayDiscovery = 0;
const unsigned long DEVICE_GATEWAY_DISCOVERY_INTERVAL = 30000;
const unsigned long DEVICE_GATEWAY_OFFLINE_RECONNECT_INTERVAL = 15000;
const unsigned long DEVICE_GATEWAY_CONNECTED_RECONNECT_INTERVAL = 5000;
const uint32_t DEVICE_AGENT_MIN_FREE_HEAP = 36000;
const uint32_t DEVICE_AGENT_MIN_LARGEST_BLOCK = 16000;

void setRelay(int index, bool on, bool saveToNVS = true);
bool getRelayState(int index);
void recordRelayCommand(int index, bool targetState);
void cancelQueuedRelayUpdates(int index, bool exceptState);
bool isDuplicateCommandId(const String& commandId);
bool hasEnoughTlsHeap(uint32_t minFree = 38000, size_t minLargestBlock = 16000);
void initSystemTime();
void onWiFiEvent(WiFiEvent_t event, WiFiEventInfo_t info);
unsigned long wifiDisconnectedSince = 0;
bool updateDeviceInDB(int index, bool state);
bool updateFeedbackInDB(int index, bool feedback);
void pollDatabase();
void sendHeartbeat();
void setupWebServer();
void handleDeviceToggle(int rIndex);
void enqueueOfflineUpdate(int index, bool state, bool isFeedback);
bool flushOfflineQueue();
bool hasPendingFeedbackUpdate();
String getIsoTime();
void evaluateLocalRole();
void becomeLeader();
void becomeMember();
bool isHomeWifiConnected();
void maintainMdns();
String getSelfIp();
int findMeshNode(const String& nodeId);
bool meshNodeActive(const String& nodeId);
void upsertMeshNode(const String& nodeId, const String& ip, int devicesCount);
void upsertMeshDeviceCache(const String& nodeId, int relayIndex, bool isOn, bool feedbackKnown, bool feedbackOn);
void pruneStaleMeshNodes();
void buildDevicesPayload(JsonArray& arr, bool includeMesh);
void handleToggleAllMesh(bool on);
void loadOfflineQueue();
void saveOfflineQueue();
void cloudSyncTask(void* parameter);
void cloudPollTask(void* parameter);
void mainLoopWatchdogTask(void* parameter);
void configureHttp(HTTPClient& http, uint16_t connectTimeout = 2500, uint16_t requestTimeout = 3500);
bool beginBoundedHttps(VikaTechSecureClient& secureClient, HTTPClient& http, const String& url,
                       uint16_t connectTimeout = 2500, uint16_t requestTimeout = 3500,
                       uint8_t handshakeTimeoutSec = 5);
bool isDeviceGatewayConfigured();
bool isMqttPathHealthy();
bool isValidDeviceGatewayHost(const String& candidate);
bool fetchDeviceGatewayUrl(String& backendUrl);
bool parseDeviceGatewayUrl(const String& backendUrl, String& host, uint16_t& port, bool& tls);
void handleDeviceGatewayEvent(WStype_t type, uint8_t* payload, size_t length);
void handleDeviceGatewayMessage(uint8_t* payload, size_t length);
bool applyDeviceGatewayCommand(const String& topic, const String& payload);
void startDeviceGateway(const String& backendUrl);
void deviceGatewayTask(void* parameter);
bool isCloudConfigured();
bool isDeviceAgentConfigured();
bool deviceAgentPost(const String& payload, DynamicJsonDocument& response);
bool sendDeviceAgentAction(DynamicJsonDocument& requestDoc, DynamicJsonDocument& response);
bool requestDeviceAgentSnapshot(DynamicJsonDocument& response);
void applyDeviceSnapshot(JsonDocument& response, bool applyRelayStates);
bool reportDeviceConfigStatus(int version, const String& status, const String& error = "");
bool decryptDeviceConfigEnvelope(JsonObject envelope, DynamicJsonDocument& configOut);
bool applyRemoteWifiConfiguration(JsonObject configuration);
void processDeviceAgentResponse(JsonDocument& response);
void loadHomeWifiCredentials();
void beginHomeWifiConnection(const char* reason = nullptr);
void diagnoseHomeWifiFailure();
void applyPendingWifiConfiguration();
void logResetReason();
bool cloudStateSupersedesQueue(const PendingUpdate& queued, const String& cloudChangedAt);
bool getPendingRelayUpdate(int index, PendingUpdate& result);
bool discardPendingRelayUpdate(const PendingUpdate& expected);

// Older builds stored cfg_ver as unsigned in one place and signed in another.
// NVS treats those as different types, so a saved version could read back as 0.
// Call both helpers while holding preferencesMutex.
int readConfigVersion(int fallback) {
  if (!preferences.isKey("cfg_ver")) return fallback;
  return preferences.getType("cfg_ver") == PT_U32
    ? (int)preferences.getUInt("cfg_ver", (uint32_t)fallback)
    : preferences.getInt("cfg_ver", fallback);
}

void writeConfigVersion(int version) {
  if (preferences.isKey("cfg_ver") && preferences.getType("cfg_ver") != PT_I32) {
    preferences.remove("cfg_ver");
  }
  preferences.putInt("cfg_ver", version);
}

bool hasBoardUUID() {
  bool ready = false;
  if (cloudStateMutex) xSemaphoreTake(cloudStateMutex, portMAX_DELAY);
  ready = boardUUID.length() > 0;
  if (cloudStateMutex) xSemaphoreGive(cloudStateMutex);
  return ready;
}

String getDeviceUUIDSnapshot(int index) {
  if (index < 0 || index >= NUM_DEVICES) return "";
  String id;
  if (cloudStateMutex) xSemaphoreTake(cloudStateMutex, portMAX_DELAY);
  id = deviceUUIDs[index];
  if (cloudStateMutex) xSemaphoreGive(cloudStateMutex);
  return id;
}

bool getRelayState(int index) {
  if (index < 0 || index >= NUM_DEVICES) return false;
  bool state = false;
  if (relayMutex) xSemaphoreTake(relayMutex, portMAX_DELAY);
  state = isRelayOn[index];
  if (relayMutex) xSemaphoreGive(relayMutex);
  return state;
}

bool hasEnoughTlsHeap(uint32_t minFree, size_t minLargestBlock) {
  // TLS/mbedTLS allocations must come from internal-capability memory on the
  // classic ESP32. Do not let an external/PSRAM block satisfy this check.
  return ESP.getFreeHeap() >= minFree &&
         heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT) >= minLargestBlock;
}

void initSystemTime() {
  setenv("TZ", "IST-5:30", 1);
  tzset();
  configTime(19800, 0, "pool.ntp.org", "time.google.com");
  Serial.println("-> System clock configured for IST (UTC+5:30).");
}

void onWiFiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  switch (event) {
    case ARDUINO_EVENT_WIFI_STA_CONNECTED:
      homeWifiAttemptInProgress = false;
      break;
    case ARDUINO_EVENT_WIFI_STA_GOT_IP:
      homeWifiAttemptInProgress = false;
      wifiDisconnectedSince = 0;
      forceImmediateCloudPoll = true;
      break;
    case ARDUINO_EVENT_WIFI_STA_DISCONNECTED:
      homeWifiAttemptInProgress = false;
      if (wifiDisconnectedSince == 0) wifiDisconnectedSince = millis();
      Serial.printf("-> Wi-Fi STA disconnected (reason=%u).\n",
                    (unsigned)info.wifi_sta_disconnected.reason);
      break;
    default:
      break;
  }
}

bool isHomeWifiConnected() {
  const bool stationAssociated = (WiFi.status() == WL_CONNECTED);
  const bool connectedHome = homeWifiSSID.length() > 0 && stationAssociated &&
                             WiFi.SSID() == homeWifiSSID;

  if (connectedHome || stationAssociated) {
    homeWifiAttemptInProgress = false;
    wifiDisconnectedSince = 0;
  } else if (wifiDisconnectedSince == 0) {
    wifiDisconnectedSince = millis();
  }
  return connectedHome;
}

void maintainMdns() {
  const bool shouldAdvertise = isHomeWifiConnected();
  static unsigned long lastMdnsAttempt = 0;
  if (shouldAdvertise && !mdnsActive) {
    if (lastMdnsAttempt != 0 && millis() - lastMdnsAttempt < 30000) return;
    lastMdnsAttempt = millis();
    if (MDNS.begin("home-automation")) {
      MDNS.addService("http", "tcp", 80);
      mdnsActive = true;
      Serial.println("-> Local discovery active at http://home-automation.local");
    } else {
      Serial.println("WARNING: mDNS startup failed; will retry in 30s. Use local IP from log.");
    }
  } else if (!shouldAdvertise && mdnsActive) {
    MDNS.end();
    mdnsActive = false;
    lastMdnsAttempt = 0;
  }
}

bool isDeviceAgentConfigured() {
  return strlen(DEVICE_AGENT_URL) > 0 && deviceAuthToken.length() >= 32 &&
         strcmp(BOARD_IDENTIFIER, "esp32-unconfigured") != 0;
}

bool isCloudConfigured() {
  return isDeviceAgentConfigured();
}

void logResetReason() {
  const esp_reset_reason_t reason = esp_reset_reason();
  Serial.printf("-> ESP32 reset reason code: %d\n", (int)reason);
  if (reason == ESP_RST_BROWNOUT) {
    Serial.println("!! Brownout reset detected. Check the external 5V supply, relay current, wiring, and decoupling.");
  }
}

void configureTaskWatchdogForTls() {
  esp_task_wdt_config_t config = {};
  config.timeout_ms = 120000;
  config.idle_core_mask = 0x3;
  config.trigger_panic = true;
  esp_err_t result = esp_task_wdt_reconfigure(&config);
  if (result == ESP_ERR_INVALID_STATE) result = esp_task_wdt_init(&config);
  if (result != ESP_OK && result != ESP_ERR_INVALID_STATE) {
    Serial.printf("WARNING: Could not extend TLS watchdog window (error %d).\n", (int)result);
  }
}

void loadHomeWifiCredentials() {
  bool loadedFromEnrollmentFirmware = false;
  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  homeWifiSSID = preferences.getString("wifi_ssid", "");
  homeWifiPassword = preferences.getString("wifi_pass", "");
  homeWifiSecurity = preferences.getString("wifi_sec", "wpa2_psk");
  if (homeWifiSecurity != "open" && homeWifiSecurity != "wpa2_psk") {
    homeWifiSecurity = "wpa2_psk";
  }

  const String bakedWifiSSID = String(HOME_WIFI_SSID);
  const String bakedWifiSecurity = String(HOME_WIFI_SECURITY) == "open" ? "open" : "wpa2_psk";
  const String wifiSeedToken = preferences.getString("wifi_seed", "");
  const bool seedBakedWifi = strlen(HOME_WIFI_SSID) > 0 &&
    (homeWifiSSID.length() == 0 || homeWifiSSID != bakedWifiSSID ||
     (strlen(HOME_WIFI_SEED) > 0 && wifiSeedToken != String(HOME_WIFI_SEED)));
  if (seedBakedWifi) {
    loadedFromEnrollmentFirmware = true;
    homeWifiSSID = bakedWifiSSID;
    homeWifiPassword = bakedWifiSecurity == "open" ? "" : String(HOME_WIFI_PASSWORD);
    homeWifiSecurity = bakedWifiSecurity;
    preferences.putString("wifi_ssid", homeWifiSSID);
    preferences.putString("wifi_pass", homeWifiPassword);
    preferences.putString("wifi_sec", homeWifiSecurity);
    if (strlen(HOME_WIFI_SEED) > 0) preferences.putString("wifi_seed", String(HOME_WIFI_SEED));
  }

  const int savedConfigVersion = readConfigVersion(1);
  deviceConfigVersion = savedConfigVersion < 1 ? 1 : (uint32_t)savedConfigVersion;
  if (preferences.isKey("p_ssid")) preferences.remove("p_ssid");
  if (preferences.isKey("p_pass")) preferences.remove("p_pass");
  if (preferences.isKey("p_sec")) preferences.remove("p_sec");
  if (preferences.isKey("p_ver")) preferences.remove("p_ver");

  deviceAuthToken = preferences.getString("device_token", "");
  if (deviceAuthToken.length() && deviceAuthToken == String(DEVICE_WS_TOKEN)) {
    deviceAuthToken = "";
    preferences.remove("device_token");
  }
  if (strlen(DEVICE_TOKEN) > 0 && String(DEVICE_TOKEN) != deviceAuthToken) {
    deviceAuthToken = String(DEVICE_TOKEN);
    preferences.putString("device_token", deviceAuthToken);
    preferences.putBool("wifi_registered", false);
    deviceConfigVersion = 1;
    writeConfigVersion((int)deviceConfigVersion);
  }

  uint32_t bootCount = preferences.getUInt("boot_count", 0) + 1;
  preferences.putUInt("boot_count", bootCount);
  deviceBootId = String(BOARD_IDENTIFIER) + "-" + String(bootCount);
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);

  if (loadedFromEnrollmentFirmware) {
    Serial.printf("-> Home Wi-Fi source: generated enrollment firmware (%s)\n", homeWifiSSID.c_str());
  } else if (homeWifiSSID.length()) {
    Serial.printf("-> Home Wi-Fi source: saved NVS credentials (%s)\n", homeWifiSSID.c_str());
  } else {
    Serial.println("-> Home Wi-Fi source: none");
  }
  Serial.printf("-> Device-agent API: %s\n",
                isDeviceAgentConfigured() ? "configured" : "not provisioned (cloud sync disabled)");
}

void beginHomeWifiConnection(const char* reason) {
  if (!homeWifiSSID.length() || isHomeWifiConnected()) return;
  const unsigned long now = millis();
  if (homeWifiAttemptInProgress) {
    if (now - homeWifiAttemptStartedAt < HOME_WIFI_ATTEMPT_TIMEOUT) return;
    Serial.println("-> Previous home Wi-Fi attempt timed out; releasing the station before retrying.");
    WiFi.disconnect(false, false);
    homeWifiAttemptInProgress = false;
  }
  if (lastHomeWifiBegin != 0 && now - lastHomeWifiBegin < HOME_WIFI_BEGIN_GUARD) return;
  if (reason && strlen(reason)) {
    Serial.printf("-> Home Wi-Fi attempt (%s): %s\n", reason, homeWifiSSID.c_str());
  }
  WiFi.disconnect(false, false);
  delay(50);
  if (homeWifiSecurity == "open") WiFi.begin(homeWifiSSID.c_str());
  else WiFi.begin(homeWifiSSID.c_str(), homeWifiPassword.c_str());
  lastHomeWifiBegin = now;
  homeWifiAttemptStartedAt = now;
  homeWifiAttemptInProgress = true;
}

void diagnoseHomeWifiFailure() {
  if (!homeWifiSSID.length()) return;
  homeWifiAttemptInProgress = false;
  const wl_status_t status = WiFi.status();
  Serial.printf("!! Home Wi-Fi did not connect. status=%d, configured SSID=%s\n",
                (int)status, homeWifiSSID.c_str());
  Serial.println("-> Scanning the ESP32-visible 2.4 GHz networks for the configured SSID...");
  const int count = WiFi.scanNetworks(false, true);
  bool found = false;
  for (int i = 0; i < count; ++i) {
    if (WiFi.SSID(i) != homeWifiSSID) continue;
    found = true;
    Serial.printf("-> Configured SSID is visible: RSSI=%d dBm, channel=%d, auth=%d\n",
                  WiFi.RSSI(i), WiFi.channel(i), (int)WiFi.encryptionType(i));
  }
  WiFi.scanDelete();
  lastHomeWifiBegin = 0;
  if (!found) {
    Serial.println("!! Configured SSID is not visible to the ESP32. Use the router's 2.4 GHz SSID.");
  } else {
    Serial.println("!! Configured SSID is visible. Check the WPA2 password/security mode.");
  }
}

String getSelfIp() {
  if (localRole == ROLE_LEADER) return WiFi.softAPIP().toString();
  if (WiFi.status() == WL_CONNECTED) return WiFi.localIP().toString();
  return WiFi.softAPIP().toString();
}

void configureHttp(HTTPClient& http, uint16_t connectTimeout, uint16_t requestTimeout) {
  http.setConnectTimeout(connectTimeout);
  http.setTimeout(requestTimeout);
}

bool beginBoundedHttps(VikaTechSecureClient& secureClient, HTTPClient& http, const String& url,
                       uint16_t connectTimeout, uint16_t requestTimeout,
                       uint8_t handshakeTimeoutSec) {
  if (!url.startsWith("https://")) return false;
  secureClient.useBuiltinCACertBundle();
  secureClient.setHandshakeTimeout(handshakeTimeoutSec);
  if (!http.begin(secureClient, url)) return false;
  configureHttp(http, connectTimeout, requestTimeout);
  return true;
}

unsigned long nodeIdHashDelay() {
  unsigned long h = 2166136261u;
  const char* p = BOARD_IDENTIFIER;
  while (*p) { h ^= (unsigned char)(*p++); h *= 16777619u; }
  return 1000 + (h % 3000);
}

bool isDeviceGatewayConfigured() {
  return strlen(DISCOVERY_SUPABASE_URL) > 0 &&
         strlen(DISCOVERY_SUPABASE_ANON_KEY) > 0 &&
         strlen(DEVICE_WS_TOKEN) > 0 &&
         strcmp(BOARD_IDENTIFIER, "esp32-unconfigured") != 0;
}

bool isMqttPathHealthy() {
  const bool gw = deviceGatewayConnected;
  const bool known = mqttBrokerStatusKnown;
  const bool mqtt = mqttBrokerConnected;
  const unsigned long lastHb = lastMqttStatusHeartbeatMs;
  if (!gw || !known || !mqtt || lastHb == 0) return false;
  return (unsigned long)(millis() - lastHb) < MQTT_STATUS_TIMEOUT_MS;
}

bool isValidDeviceGatewayHost(const String& candidate) {
  if (candidate.length() == 0 || candidate.length() > 253) return false;
  size_t labelLength = 0;
  char previous = 0;
  for (size_t i = 0; i < candidate.length(); ++i) {
    const char ch = candidate[i];
    const bool alphaNumeric = (ch >= 'a' && ch <= 'z') ||
                              (ch >= 'A' && ch <= 'Z') ||
                              (ch >= '0' && ch <= '9');
    if (alphaNumeric || ch == '-') {
      if (labelLength == 0 && ch == '-') return false;
      if (++labelLength > 63) return false;
    } else if (ch == '.') {
      if (labelLength == 0 || previous == '-') return false;
      labelLength = 0;
    } else {
      return false;
    }
    previous = ch;
  }
  return labelLength > 0 && previous != '-';
}

bool parseDeviceGatewayUrl(const String& backendUrl, String& host, uint16_t& port, bool& tls) {
  String url = backendUrl;
  url.trim();
  if (!url.startsWith("https://")) return false;
  tls = true;
  url.remove(0, 8);
  port = 443;

  const int pathStart = url.indexOf('/');
  String authority = pathStart >= 0 ? url.substring(0, pathStart) : url;
  authority.trim();
  if (!authority.length()) return false;
  if (authority.indexOf('?') >= 0 || authority.indexOf('#') >= 0) return false;

  const int colon = authority.lastIndexOf(':');
  if (colon > 0 && authority.indexOf(']') < 0) {
    const String portText = authority.substring(colon + 1);
    for (size_t i = 0; i < portText.length(); ++i) {
      if (!isDigit(portText[i])) return false;
    }
    const int parsedPort = portText.toInt();
    if (parsedPort < 1 || parsedPort > 65535) return false;
    port = (uint16_t)parsedPort;
    authority = authority.substring(0, colon);
  }
  if (!isValidDeviceGatewayHost(authority)) return false;
  host = authority;
  return true;
}

bool fetchDeviceGatewayUrl(String& backendUrl) {
  backendUrl = "";
  if (!isDeviceGatewayConfigured() || WiFi.status() != WL_CONNECTED) return false;
  if (!hasEnoughTlsHeap(36000, 15000)) return false;

  String discoveryBase = String(DISCOVERY_SUPABASE_URL);
  while (discoveryBase.endsWith("/")) discoveryBase.remove(discoveryBase.length() - 1);
  String url = discoveryBase + "/rest/v1/" + String(DISCOVERY_TABLE) +
               "?id=eq.true&select=backend_url&limit=1";

  VikaTechSecureClient secureClient;
  HTTPClient http;
  if (!beginBoundedHttps(secureClient, http, url, 2500, 3500, 4)) return false;
  http.addHeader("apikey", DISCOVERY_SUPABASE_ANON_KEY);
  http.addHeader("Authorization", "Bearer " + String(DISCOVERY_SUPABASE_ANON_KEY));
  http.addHeader("Accept", "application/json");
  const int code = http.GET();
  String body = (code >= 200 && code < 300) ? http.getString() : "";
  http.end();
  secureClient.stop();
  if (code < 200 || code >= 300 || !body.length()) {
    Serial.printf("-> Gateway discovery HTTP failed (%d).\n", code);
    return false;
  }

  DynamicJsonDocument response(1024);
  if (deserializeJson(response, body)) return false;
  JsonArray rows = response.as<JsonArray>();
  if (rows.isNull() || rows.size() == 0) return false;
  const char* discovered = rows[0]["backend_url"] | "";
  if (!discovered || !strlen(discovered)) return false;
  String candidate = String(discovered);
  candidate.trim();
  String ignoredHost;
  uint16_t ignoredPort = 0;
  bool ignoredTls = false;
  if (!parseDeviceGatewayUrl(candidate, ignoredHost, ignoredPort, ignoredTls)) return false;
  backendUrl = candidate;
  return true;
}

void startDeviceGateway(const String& backendUrl) {
  String host;
  uint16_t port = 443;
  bool tls = true;
  if (!parseDeviceGatewayUrl(backendUrl, host, port, tls) || !tls) return;

  deviceWebSocket.disconnect();
  deviceGatewayConnected = false;
  wssHandshakeInProgress = true;
  wssHandshakeStartedAt = millis();
  mqttBrokerStatusKnown = false;
  mqttBrokerConnected = false;

  deviceGatewayHost = host;
  deviceGatewayPort = port;
  deviceGatewayTls = true;
  deviceGatewayPath = String(DEVICE_WS_PATH) + "?board=" + String(BOARD_IDENTIFIER);
  deviceGatewayHeaders = String("X-Device-Token: ") + String(DEVICE_WS_TOKEN);
  deviceWebSocket.setExtraHeaders(deviceGatewayHeaders.c_str());
  deviceWebSocket.setReconnectInterval(DEVICE_GATEWAY_OFFLINE_RECONNECT_INTERVAL);
  deviceWebSocket.disableHeartbeat();
  deviceWebSocket.beginSSL(deviceGatewayHost.c_str(), deviceGatewayPort,
                           deviceGatewayPath.c_str(), "", "arduino");
  Serial.printf("-> Device gateway starting: wss://%s:%u%s\n",
                deviceGatewayHost.c_str(), deviceGatewayPort,
                deviceGatewayPath.c_str());
}

void recordRelayCommand(int index, bool targetState) {
  if (index < 0 || index >= NUM_DEVICES) return;
  if (relayMutex) xSemaphoreTake(relayMutex, portMAX_DELAY);
  relayLastCommandMs[index] = millis();
  relayLastCommandState[index] = targetState;
  if (relayMutex) xSemaphoreGive(relayMutex);
}

void cancelQueuedRelayUpdates(int index, bool exceptState) {
  if (offlineQueueMutex) xSemaphoreTake(offlineQueueMutex, portMAX_DELAY);
  bool changed = false;
  for (int i = 0; i < queueCount; ) {
    if (offlineQueue[i].pending && !offlineQueue[i].isFeedback &&
        offlineQueue[i].deviceIndex == index && offlineQueue[i].state != exceptState) {
      for (int j = i; j < queueCount - 1; j++) offlineQueue[j] = offlineQueue[j + 1];
      queueCount--;
      offlineQueue[queueCount].pending = false;
      changed = true;
    } else {
      i++;
    }
  }
  if (changed) saveOfflineQueue();
  if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);
}

bool isDuplicateCommandId(const String& commandId) {
  if (!commandId.length()) return false;
  bool duplicate = false;
  if (relayMutex) xSemaphoreTake(relayMutex, portMAX_DELAY);
  for (int i = 0; i < MAX_RECENT_COMMANDS; i++) {
    if (recentCommandIds[i] == commandId) {
      duplicate = true;
      break;
    }
  }
  if (!duplicate) {
    recentCommandIds[recentCommandCursor] = commandId;
    recentCommandCursor = (recentCommandCursor + 1) % MAX_RECENT_COMMANDS;
  }
  if (relayMutex) xSemaphoreGive(relayMutex);
  return duplicate;
}

bool applyDeviceGatewayCommand(const String& topic, const String& payload) {
  const String prefix = String("home/") + BOARD_IDENTIFIER + "/device/";
  const String suffix = "/set";
  if (!topic.startsWith(prefix) || !topic.endsWith(suffix)) return false;

  const String relayText = topic.substring(prefix.length(), topic.length() - suffix.length());
  if (!relayText.length()) return false;
  for (size_t i = 0; i < relayText.length(); i++) {
    if (!isDigit(relayText[i])) return false;
  }
  const int relayIndex = relayText.toInt();
  if (relayIndex < 0 || relayIndex >= NUM_DEVICES) {
    Serial.printf("!! WSS command rejected: invalid relay index %d\n", relayIndex);
    return false;
  }

  DynamicJsonDocument doc(512);
  DeserializationError error = deserializeJson(doc, payload);
  if (error || !doc["state"].is<bool>()) {
    Serial.println("!! WSS command rejected: invalid JSON/state payload");
    return false;
  }
  if (doc["retained"] | false) {
    Serial.printf("-> WSS retained command ignored | relay=%d\n", relayIndex);
    forceImmediateCloudPoll = true;
    return true;
  }
  const bool targetState = doc["state"].as<bool>();
  const String commandId = doc["command_id"].as<String>();
  if (isDuplicateCommandId(commandId)) {
    Serial.printf("-> WSS duplicate command ignored | relay=%d | id=%s\n",
                  relayIndex, commandId.c_str());
    return true;
  }
  Serial.printf("<< WSS command | relay=%d | state=%s | id=%s\n",
                relayIndex, targetState ? "ON" : "OFF", commandId.c_str());

  cancelQueuedRelayUpdates(relayIndex, targetState);
  recordRelayCommand(relayIndex, targetState);

  if (getRelayState(relayIndex) == targetState) {
    Serial.printf("-> WSS command already applied | relay=%d\n", relayIndex);
    return true;
  }
  setRelay(relayIndex, targetState);
  Serial.printf("-> WSS command applied | relay=%d | state=%s\n",
                relayIndex, targetState ? "ON" : "OFF");
  return true;
}

void handleDeviceGatewayMessage(uint8_t* payload, size_t length) {
  DynamicJsonDocument message(1024);
  if (deserializeJson(message, payload, length)) {
    Serial.println("!! WSS message rejected: invalid JSON");
    return;
  }
  lastMqttStatusHeartbeatMs = millis();
  const String type = message["type"].as<String>();
  if (type == "heartbeat") {
    const String mqttStatus = message["mqtt"] | "";
    if (mqttStatus == "connected" || mqttStatus == "disconnected") {
      const bool wasKnown = mqttBrokerStatusKnown;
      const bool previousStatus = mqttBrokerConnected;
      mqttBrokerConnected = (mqttStatus == "connected");
      mqttBrokerStatusKnown = true;
      if (!wasKnown || previousStatus != mqttBrokerConnected) {
        Serial.printf("-> MQTT broker status from gateway: %s\n",
                      mqttBrokerConnected ? "connected" : "disconnected");
        forceImmediateCloudPoll = true;
      }
    }
    String pong = "{\"type\":\"pong\"}";
    if (!deviceWebSocket.sendTXT(pong)) {
      Serial.println("!! WSS pong send failed; forcing reconnect and fallback polling.");
      deviceGatewayConnected = false;
      mqttBrokerStatusKnown = false;
      mqttBrokerConnected = false;
      forceImmediateCloudPoll = true;
      deviceWebSocket.disconnect();
    }
    return;
  }
  if (type != "mqtt") return;
  const String topic = message["topic"].as<String>();
  const String commandPayload = message["payload"].as<String>();
  applyDeviceGatewayCommand(topic, commandPayload);
}

void handleDeviceGatewayEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_CONNECTED:
      deviceGatewayConnected = true;
      wssHandshakeInProgress = false;
      mqttBrokerStatusKnown = false;
      mqttBrokerConnected = false;
      lastMqttStatusHeartbeatMs = millis();
      deviceWebSocket.setReconnectInterval(DEVICE_GATEWAY_CONNECTED_RECONNECT_INTERVAL);
      Serial.println("-> WSS device gateway connected.");
      break;
    case WStype_DISCONNECTED:
      deviceGatewayConnected = false;
      wssHandshakeInProgress = false;
      mqttBrokerStatusKnown = false;
      mqttBrokerConnected = false;
      forceImmediateCloudPoll = true;
      deviceWebSocket.setReconnectInterval(DEVICE_GATEWAY_OFFLINE_RECONNECT_INTERVAL);
      Serial.println("-> WSS device gateway disconnected; 10s fallback polling active while reconnecting.");
      break;
    case WStype_TEXT:
      handleDeviceGatewayMessage(payload, length);
      break;
    case WStype_PING:
    case WStype_PONG:
      lastMqttStatusHeartbeatMs = millis();
      break;
    case WStype_ERROR:
      deviceGatewayConnected = false;
      wssHandshakeInProgress = false;
      mqttBrokerStatusKnown = false;
      mqttBrokerConnected = false;
      forceImmediateCloudPoll = true;
      deviceWebSocket.setReconnectInterval(DEVICE_GATEWAY_OFFLINE_RECONNECT_INTERVAL);
      Serial.println("!! WSS device gateway error; 10s fallback polling active.");
      break;
    default:
      break;
  }
}

void deviceGatewayTask(void* parameter) {
  (void)parameter;
  bool ntpRequested = false;
  bool discoveryAttempted = false;
  bool wasConnected = false;
  for (;;) {
    if (!isDeviceGatewayConfigured() || !isHomeWifiConnected()) {
      if (deviceGatewayConnected || deviceGatewayHost.length()) {
        deviceWebSocket.disconnect();
      }
      deviceGatewayConnected = false;
      wssHandshakeInProgress = false;
      mqttBrokerStatusKnown = false;
      mqttBrokerConnected = false;
      wasConnected = false;
      discoveryAttempted = false;
      vTaskDelay(pdMS_TO_TICKS(1000));
      continue;
    }
    if (time(nullptr) < MIN_VALID_EPOCH) {
      if (!ntpRequested) {
        initSystemTime();
        ntpRequested = true;
      }
      vTaskDelay(pdMS_TO_TICKS(1000));
      continue;
    }

    if (deviceGatewayConnected &&
        (unsigned long)(millis() - lastMqttStatusHeartbeatMs) >= MQTT_STATUS_TIMEOUT_MS) {
      Serial.println("!! WSS MQTT status heartbeat timed out; reconnecting.");
      deviceGatewayConnected = false;
      mqttBrokerStatusKnown = false;
      mqttBrokerConnected = false;
      forceImmediateCloudPoll = true;
      deviceWebSocket.disconnect();
    }
    if (wasConnected && !deviceGatewayConnected) {
      discoveryAttempted = false;
    }
    wasConnected = deviceGatewayConnected;

    if (!deviceGatewayConnected && (!discoveryAttempted ||
        millis() - lastDeviceGatewayDiscovery >= DEVICE_GATEWAY_DISCOVERY_INTERVAL)) {
      wssHandshakeInProgress = true;
      wssHandshakeStartedAt = millis();
      CloudTransportGuard guard(pdMS_TO_TICKS(400));
      if (guard.acquired()) {
        discoveryAttempted = true;
        lastDeviceGatewayDiscovery = millis();
        String discoveredUrl;
        if (fetchDeviceGatewayUrl(discoveredUrl)) {
          String discoveredHost;
          uint16_t discoveredPort = 443;
          bool discoveredTls = true;
          if (parseDeviceGatewayUrl(discoveredUrl, discoveredHost, discoveredPort, discoveredTls)) {
            startDeviceGateway(discoveredUrl);
          }
        } else {
          Serial.println("-> Gateway discovery failed; using previous address and retrying later.");
        }
      }
    }

    if (deviceGatewayHost.length()) {
      if (deviceGatewayConnected) {
        wssHandshakeInProgress = false;
        deviceWebSocket.loop();
      } else if (hasEnoughTlsHeap(36000, 15000)) {
        wssHandshakeInProgress = true;
        if (wssHandshakeStartedAt == 0) wssHandshakeStartedAt = millis();
        CloudTransportGuard guard(pdMS_TO_TICKS(150));
        if (guard.acquired()) {
          deviceWebSocket.loop();
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(deviceGatewayConnected ? 10 : 40));
  }
}

void setRelay(int index, bool on, bool saveToNVS) {
  if (index < 0 || index >= NUM_DEVICES) return;
  if (relayMutex) xSemaphoreTake(relayMutex, portMAX_DELAY);
  const bool stateChanged = isRelayOn[index] != on;
  isRelayOn[index] = on;
  digitalWrite(RELAY_PINS[index], on ? LOW : HIGH); // Active-LOW relays
  if (saveToNVS && stateChanged) {
    char key[8];
    sprintf(key, "r_%d", index);
    if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
    preferences.putBool(key, on);
    if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  }
  Serial.printf(">> RELAY [%d] -> %s\n", index, on ? "ON" : "OFF");
  if (relayMutex) xSemaphoreGive(relayMutex);
}

String getIsoTime() {
  time_t now;
  time(&now);
  struct tm timeinfo;
  gmtime_r(&now, &timeinfo);
  char buf[32];
  sprintf(buf, "%04d-%02d-%02dT%02d:%02d:%02d",
          timeinfo.tm_year + 1900, timeinfo.tm_mon + 1, timeinfo.tm_mday,
          timeinfo.tm_hour, timeinfo.tm_min, timeinfo.tm_sec);
  return String(buf);
}

bool isAllowedWebOrigin(const String& origin) {
  for (const char* allowed : ALLOWED_WEB_ORIGINS) {
    if (origin == allowed) return true;
  }
  return false;
}

// Browsers always attach Origin to a cross-site POST. Refusing unknown origins
// stops an unrelated web page from switching relays on the same network.
bool rejectUntrustedOrigin() {
  const String origin = server.header("Origin");
  if (!origin.length() || isAllowedWebOrigin(origin)) return false;
  server.send(403, "application/json", "{\"error\":\"Origin not allowed\"}");
  return true;
}

void handleCORS() {
  const String origin = server.header("Origin");
  server.sendHeader("Vary", "Origin");
  if (!isAllowedWebOrigin(origin)) return;
  server.sendHeader("Access-Control-Allow-Origin", origin);
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, apikey");
  server.sendHeader("Access-Control-Allow-Private-Network", "true");
  server.sendHeader("Private-Network-Access-Name", "smart-home-leader");
  server.sendHeader("Private-Network-Access-ID", "02:4C:A5:00:00:01");
}

void handleDeviceToggle(int rIndex) {
  if (rejectUntrustedOrigin()) return;
  handleCORS();
  if (rIndex < 0 || rIndex >= NUM_DEVICES) {
    server.send(400, "application/json", "{\"error\":\"Invalid device index\"}");
    return;
  }
  if (!server.hasArg("plain")) {
    server.send(400, "application/json", "{\"error\":\"Missing body\"}");
    return;
  }
  DynamicJsonDocument req(256);
  DeserializationError err = deserializeJson(req, server.arg("plain"));
  if (err || !req["state"].is<bool>()) {
    server.send(400, "application/json", "{\"error\":\"Invalid state payload\"}");
    return;
  }
  bool targetState = req["state"].as<bool>();
  recordRelayCommand(rIndex, targetState);
  enqueueOfflineUpdate(rIndex, targetState, false);
  setRelay(rIndex, targetState);
  if (localRole == ROLE_MEMBER) {
    HTTPClient http;
    http.begin("http://" + AP_IP.toString() + "/api/mesh/report");
    http.addHeader("Content-Type", "application/json");
    http.setConnectTimeout(500);
    http.setTimeout(800);
    String body = "{\"nodeId\":\"" + String(BOARD_IDENTIFIER) + "\",\"relay_index\":" + String(rIndex) +
                  ",\"is_on\":" + String(targetState ? "true" : "false") +
                  ",\"feedback_on\":" + String(confirmedInputState[rIndex] == LOW ? "true" : "false") + "}";
    http.POST(body);
    http.end();
  }
  DynamicJsonDocument res(256);
  res["success"] = true;
  res["relay_index"] = rIndex;
  res["state"] = targetState;
  String out;
  serializeJson(res, out);
  server.send(200, "application/json", out);
}

bool proxyToggleToMember(const String& nodeId, int rIndex, bool targetState) {
  int idx = findMeshNode(nodeId);
  if (idx == -1) return false;
  HTTPClient http;
  http.begin("http://" + meshNodes[idx].ip + "/api/device/" + String(rIndex) + "/state");
  http.addHeader("Content-Type", "application/json");
  http.setConnectTimeout(800);
  http.setTimeout(1200);
  String body = "{\"state\":" + String(targetState ? "true" : "false") + "}";
  int code = http.POST(body);
  http.end();
  if (code == 200) {
    upsertMeshDeviceCache(nodeId, rIndex, targetState, false, false);
    return true;
  }
  return false;
}

void handleToggleAllMesh(bool on) {
  if (rejectUntrustedOrigin()) return;
  handleCORS();
  for (int i = 0; i < NUM_DEVICES; i++) {
    recordRelayCommand(i, on);
    enqueueOfflineUpdate(i, on, false);
    setRelay(i, on);
  }
  int reached = 0;
  if (localRole == ROLE_LEADER) {
    for (int i = 0; i < MAX_MESH_NODES; i++) {
      if (!meshNodes[i].active) continue;
      HTTPClient http;
      http.begin("http://" + meshNodes[i].ip + "/api/all/" + String(on ? "on" : "off"));
      http.addHeader("Content-Type", "application/json");
      http.setConnectTimeout(700);
      http.setTimeout(1000);
      int code = http.POST("{}");
      http.end();
      if (code == 200) {
        reached++;
        for (int d = 0; d < NUM_DEVICES; d++) {
          upsertMeshDeviceCache(meshNodes[i].nodeId, d, on, false, false);
        }
      }
    }
  }
  String out = "{\"success\":true,\"action\":\"all_" + String(on ? "on" : "off") + "\",\"membersReached\":" + String(reached) + "}";
  server.send(200, "application/json", out);
}

// Splits /api/node/{board}/device/{0-3}/state into its board ID and relay.
bool parseNodeRelayPath(const String& path, String& nodeId, String& relay) {
  const String prefix = "/api/node/";
  const String middle = "/device/";
  const String suffix = "/state";
  if (!path.startsWith(prefix) || !path.endsWith(suffix)) return false;
  const int middleAt = path.indexOf(middle, prefix.length());
  if (middleAt < 0) return false;
  nodeId = path.substring(prefix.length(), middleAt);
  relay = path.substring(middleAt + middle.length(), path.length() - suffix.length());
  if (relay.length() != 1 || relay[0] < '0' || relay[0] > '3') return false;
  if (!nodeId.length() || nodeId.length() > 64) return false;
  for (size_t i = 0; i < nodeId.length(); ++i) {
    const char ch = nodeId[i];
    if (!isAlphaNumeric(ch) && ch != '-' && ch != '_') return false;
  }
  return true;
}

// A plain Uri compares text exactly, so the old pattern never matched and every
// command for a follower board returned 404. UriRegex would add about 260 KB.
class NodeRelayUri : public Uri {
public:
  NodeRelayUri() : Uri("/api/node/{board}/device/{relay}/state") {}
  Uri* clone() const override { return new NodeRelayUri(); }
  void initPathArgs(std::vector<String>& pathArgs) override { pathArgs.resize(2); }
  bool canHandle(const String& requestUri, std::vector<String>& pathArgs) override {
    String nodeId, relay;
    if (!parseNodeRelayPath(requestUri, nodeId, relay)) return false;
    if (pathArgs.size() < 2) pathArgs.resize(2);
    pathArgs[0] = nodeId;
    pathArgs[1] = relay;
    return true;
  }
};

void setupWebServer() {
  server.onNotFound([]() {
    if (server.method() == HTTP_OPTIONS) {
      handleCORS();
      server.send(204);
    } else {
      server.send(404, "text/plain", "Not Found");
    }
  });
  server.on("/", HTTP_GET, []() {
    handleCORS();
    server.send(200, "application/json",
      "{\"service\":\"VikaTech ESP32\",\"status\":\"ok\",\"setup\":\"managed from the admin panel\"}");
  });
  server.on("/api/status", HTTP_GET, []() {
    handleCORS();
    DynamicJsonDocument doc(768);
    doc["online"] = true;
    doc["firmwareVersion"] = FIRMWARE_VERSION;
    doc["status"] = "ok";
    doc["role"] = (localRole == ROLE_LEADER) ? "leader" : ((localRole == ROLE_MEMBER) ? "member" : "idle");
    doc["nodeId"] = BOARD_IDENTIFIER;
    doc["ip"] = getSelfIp();
    doc["ap_ip"] = WiFi.softAPIP().toString();
    doc["devicesCount"] = NUM_DEVICES;
    doc["meshNodes"] = (localRole == ROLE_LEADER) ? meshNodeCount : 0;
    doc["stationConnected"] = isHomeWifiConnected();
    if (isHomeWifiConnected()) doc["wifiRssi"] = WiFi.RSSI();
    doc["wifiConfigured"] = homeWifiSSID.length() > 0;
    doc["wifiSecurity"] = homeWifiSecurity;
    doc["deviceManagementConfigured"] = deviceAuthToken.length() > 0;
    doc["configVersion"] = deviceConfigVersion;
    doc["cloudConfigured"] = isCloudConfigured();
    doc["mode"] = isHomeWifiConnected() ? "online_wifi" :
                  (localRole == ROLE_LEADER ? "local_ap" : "offline_retrying");
    doc["apStations"] = WiFi.softAPgetStationNum();
    doc["uptimeMs"] = millis();
    String res;
    serializeJson(doc, res);
    server.send(200, "application/json", res);
  });
  server.on("/api/devices", HTTP_GET, []() {
    handleCORS();
    // Sized for the boards actually present. A fixed 4 KB silently dropped
    // devices with about seven or more follower boards, or with long board IDs.
    DynamicJsonDocument doc(512 + (NUM_DEVICES + meshCacheCount) * 224);
    JsonArray arr = doc.to<JsonArray>();
    buildDevicesPayload(arr, true);
    String res;
    serializeJson(arr, res);
    server.send(200, "application/json", res);
  });
  server.on("/api/device/0/state", HTTP_POST, []() { handleDeviceToggle(0); });
  server.on("/api/device/1/state", HTTP_POST, []() { handleDeviceToggle(1); });
  server.on("/api/device/2/state", HTTP_POST, []() { handleDeviceToggle(2); });
  server.on("/api/device/3/state", HTTP_POST, []() { handleDeviceToggle(3); });
  server.on(NodeRelayUri(), HTTP_POST,
    []() {
      String nodeId = server.pathArg(0);
      int rIndex = server.pathArg(1).toInt();
      if (nodeId == String(BOARD_IDENTIFIER)) {
        handleDeviceToggle(rIndex);
        return;
      }
      if (rejectUntrustedOrigin()) return;
      handleCORS();
      DynamicJsonDocument req(256);
      if (!server.hasArg("plain") || deserializeJson(req, server.arg("plain")) || !req["state"].is<bool>()) {
        server.send(400, "application/json", "{\"error\":\"Invalid state payload\"}");
        return;
      }
      bool targetState = req["state"].as<bool>();
      if (proxyToggleToMember(nodeId, rIndex, targetState)) {
        DynamicJsonDocument outDoc(256);
        outDoc["success"] = true;
        outDoc["node"] = nodeId;
        outDoc["relay_index"] = rIndex;
        outDoc["state"] = targetState;
        String out;
        serializeJson(outDoc, out);
        server.send(200, "application/json", out);
      } else {
        server.send(504, "application/json", "{\"error\":\"Member unreachable\"}");
      }
    },
    []() {}
  );
  server.on("/api/all/on",  HTTP_POST, []() { handleToggleAllMesh(true); });
  server.on("/api/all/off", HTTP_POST, []() { handleToggleAllMesh(false); });
  server.on("/api/mesh/join", HTTP_POST, []() {
    if (rejectUntrustedOrigin()) return;
    handleCORS();
    if (localRole != ROLE_LEADER) {
      server.send(409, "application/json",
        String("{\"error\":\"Not leader\",\"role\":\"") +
        (localRole == ROLE_MEMBER ? "member" : "idle") + "\"}");
      return;
    }
    DynamicJsonDocument req(768);
    DeserializationError err = deserializeJson(req, server.arg("plain"));
    if (err) { server.send(400, "application/json", "{\"error\":\"Bad json\"}"); return; }
    String nodeId = req["nodeId"] | "";
    String ip = server.client().remoteIP().toString();
    if (nodeId == "") { server.send(400, "application/json", "{\"error\":\"Missing nodeId\"}"); return; }
    upsertMeshNode(nodeId, ip, NUM_DEVICES);
    JsonArray devs = req["devices"].as<JsonArray>();
    for (JsonObject d : devs) {
      upsertMeshDeviceCache(nodeId, d["relay_index"] | 0, d["is_on"] | false,
                            d["feedback_on"].is<bool>(), d["feedback_on"] | false);
    }
    DynamicJsonDocument res(256);
    res["success"] = true;
    res["leaderId"] = BOARD_IDENTIFIER;
    String out;
    serializeJson(res, out);
    server.send(200, "application/json", out);
  });
  server.on("/api/mesh/report", HTTP_POST, []() {
    if (rejectUntrustedOrigin()) return;
    handleCORS();
    if (localRole != ROLE_LEADER) { server.send(409, "application/json", "{}"); return; }
    DynamicJsonDocument req(384);
    DeserializationError err = deserializeJson(req, server.arg("plain"));
    if (err) { server.send(400, "application/json", "{}"); return; }
    String nodeId = req["nodeId"] | "";
    String ip = server.client().remoteIP().toString();
    if (nodeId != "") {
      upsertMeshNode(nodeId, ip, NUM_DEVICES);
      upsertMeshDeviceCache(nodeId, req["relay_index"] | 0, req["is_on"] | false,
                            req["feedback_on"].is<bool>(), req["feedback_on"] | false);
    }
    server.send(200, "application/json", "{\"success\":true}");
  });
  server.on("/api/mesh/nodes", HTTP_GET, []() {
    handleCORS();
    DynamicJsonDocument doc(2560);
    JsonArray arr = doc.to<JsonArray>();
    JsonObject self = arr.createNestedObject();
    self["nodeId"] = BOARD_IDENTIFIER;
    self["ip"] = getSelfIp();
    self["role"] = "leader";
    self["devicesCount"] = NUM_DEVICES;
    for (int i = 0; i < MAX_MESH_NODES; i++) {
      if (!meshNodes[i].active) continue;
      JsonObject n = arr.createNestedObject();
      n["nodeId"] = meshNodes[i].nodeId;
      n["ip"] = meshNodes[i].ip;
      n["role"] = "member";
      n["devicesCount"] = meshNodes[i].devicesCount;
      n["lastSeenMs"] = (unsigned long)(millis() - meshNodes[i].lastSeen);
    }
    String res;
    serializeJson(arr, res);
    server.send(200, "application/json", res);
  });
  const char* collectedHeaders[] = {"Origin"};
  server.collectHeaders(collectedHeaders, 1);
  server.begin();
  Serial.println("-> Local IP REST API enabled on Port 80.");
}

void buildDevicesPayload(JsonArray& arr, bool includeMesh) {
  for (int i = 0; i < NUM_DEVICES; i++) {
    JsonObject dev = arr.createNestedObject();
    dev["id"] = String(BOARD_IDENTIFIER) + "_" + String(i);
    dev["relay_index"] = i;
    dev["is_on"] = getRelayState(i);
    dev["feedback_on"] = (confirmedInputState[i] == LOW);
    dev["node_id"] = BOARD_IDENTIFIER;
    dev["node_role"] = (localRole == ROLE_LEADER) ? "leader" : ((localRole == ROLE_MEMBER) ? "member" : "idle");
  }
  if (includeMesh && localRole == ROLE_LEADER) {
    pruneStaleMeshNodes();
    for (int c = 0; c < meshCacheCount; c++) {
      if (!meshNodeActive(meshDeviceCache[c].nodeId)) continue;
      JsonObject dev = arr.createNestedObject();
      dev["id"] = meshDeviceCache[c].nodeId + "_" + String(meshDeviceCache[c].relayIndex);
      dev["relay_index"] = meshDeviceCache[c].relayIndex;
      dev["is_on"] = meshDeviceCache[c].isOn;
      if (meshDeviceCache[c].feedbackKnown) dev["feedback_on"] = meshDeviceCache[c].feedbackOn;
      else dev["feedback_on"] = nullptr;
      dev["node_id"] = meshDeviceCache[c].nodeId;
      dev["node_role"] = "member";
    }
  }
}

int findMeshNode(const String& nodeId) {
  for (int i = 0; i < MAX_MESH_NODES; i++) {
    if (meshNodes[i].active && meshNodes[i].nodeId == nodeId) return i;
  }
  return -1;
}

bool meshNodeActive(const String& nodeId) {
  return findMeshNode(nodeId) != -1;
}

void upsertMeshNode(const String& nodeId, const String& ip, int devicesCount) {
  int slot = findMeshNode(nodeId);
  if (slot == -1) {
    for (int i = 0; i < MAX_MESH_NODES; i++) {
      if (!meshNodes[i].active) { slot = i; meshNodeCount++; break; }
    }
    if (slot == -1) return;
    meshNodes[slot].nodeId = nodeId;
    meshNodes[slot].active = true;
  }
  meshNodes[slot].ip = ip;
  meshNodes[slot].devicesCount = devicesCount;
  meshNodes[slot].lastSeen = millis();
}

void upsertMeshDeviceCache(const String& nodeId, int relayIndex, bool isOn, bool feedbackKnown, bool feedbackOn) {
  if (relayIndex < 0 || relayIndex >= NUM_DEVICES) return;
  for (int i = 0; i < meshCacheCount; i++) {
    if (meshDeviceCache[i].nodeId == nodeId && meshDeviceCache[i].relayIndex == relayIndex) {
      meshDeviceCache[i].isOn = isOn;
      if (feedbackKnown) {
        meshDeviceCache[i].feedbackKnown = true;
        meshDeviceCache[i].feedbackOn = feedbackOn;
      }
      return;
    }
  }
  if (meshCacheCount >= MAX_MESH_DEVICE_CACHE) return;
  meshDeviceCache[meshCacheCount].nodeId = nodeId;
  meshDeviceCache[meshCacheCount].relayIndex = relayIndex;
  meshDeviceCache[meshCacheCount].isOn = isOn;
  meshDeviceCache[meshCacheCount].feedbackKnown = feedbackKnown;
  meshDeviceCache[meshCacheCount].feedbackOn = feedbackOn;
  meshCacheCount++;
}

void pruneStaleMeshNodes() {
  const unsigned long STALE_MS = 90000;
  for (int i = 0; i < MAX_MESH_NODES; i++) {
    if (meshNodes[i].active && (millis() - meshNodes[i].lastSeen > STALE_MS)) {
      Serial.println("-> Mesh member timed out: " + meshNodes[i].nodeId);
      meshNodes[i].active = false;
      meshNodeCount--;
    }
  }
}

void becomeLeader() {
  roleElectionState = ROLE_ELECTION_IDLE;
  roleElectionStartedAt = 0;
  roleElectionIdleSince = 0;
  memberWifiProbeState = MEMBER_WIFI_PROBE_IDLE;
  memberWifiProbeStartedAt = 0;
  if (strlen(MESH_SSID) == 0 || strlen(MESH_PASS) < 8) {
    localRole = ROLE_IDLE;
    Serial.println("-> Mesh is not provisioned; refusing to start a default or open AP.");
    return;
  }
  if (localRole != ROLE_LEADER) {
    Serial.println("==> ROLE: LEADER (broadcasting " + String(MESH_SSID) + ")");
  }
  localRole = ROLE_LEADER;
  leaderUptimeMillis = millis();
  if (WiFi.SSID() == String(MESH_SSID)) WiFi.disconnect(false, false);
  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_17dBm);
  WiFi.setAutoReconnect(true);
  WiFi.softAPConfig(AP_IP, AP_GATEWAY, AP_SUBNET);
  const int apChannel = (WiFi.status() == WL_CONNECTED && WiFi.channel() > 0) ? WiFi.channel() : 1;
  bool apStarted = WiFi.softAP(MESH_SSID, (strlen(MESH_PASS) >= 8) ? MESH_PASS : NULL,
                               apChannel, 0, MESH_MAX_AP_STATIONS);
  if (!apStarted) {
    Serial.println("ERROR: SoftAP start failed; role will be retried.");
    localRole = ROLE_IDLE;
    return;
  }
  Serial.printf("-> SoftAP active on ch %d. IP: %s\n", apChannel, WiFi.softAPIP().toString().c_str());
  if (homeWifiSSID.length() > 0 && !isHomeWifiConnected()) {
    beginHomeWifiConnection("leader AP");
    lastLeaderWifiTry = millis();
    Serial.println("-> Attempting home Wi-Fi in background; local AP remains enabled.");
  }
}

void becomeMember() {
  Serial.println("==> ROLE: MEMBER (joined leader at " + AP_IP.toString() + ")");
  localRole = ROLE_MEMBER;
  roleElectionState = ROLE_ELECTION_IDLE;
  roleElectionStartedAt = 0;
  roleElectionIdleSince = 0;
  memberWifiProbeState = MEMBER_WIFI_PROBE_IDLE;
  memberWifiProbeStartedAt = 0;
  lastHomeWifiProbe = millis();
  wifiDisconnectedSince = 0;
  WiFi.softAPdisconnect(true);
  meshNodeCount = 0;
  meshCacheCount = 0;
}

void evaluateLocalRole() {
  const unsigned long now = millis();
  const bool roleTick = (now - lastRoleEval >= ROLE_EVAL_INTERVAL);
  if (roleTick) lastRoleEval = now;

  const bool homeConnected = isHomeWifiConnected();

  if (homeConnected) {
    roleElectionState = ROLE_ELECTION_IDLE;
    roleElectionStartedAt = 0;
    roleElectionIdleSince = 0;
    memberWifiProbeState = MEMBER_WIFI_PROBE_IDLE;
    memberWifiProbeStartedAt = 0;

    if (localRole == ROLE_LEADER) return;
    if (localRole == ROLE_MEMBER) {
      Serial.println("-> Home Wi-Fi active. Standing down local mesh.");
      localRole = ROLE_IDLE;
      WiFi.softAPdisconnect(true);
      WiFi.scanDelete();
      meshNodeCount = 0;
      meshCacheCount = 0;
      return;
    }
    if (localRole == ROLE_IDLE && strlen(MESH_SSID) > 0 && strlen(MESH_PASS) >= 8) {
      Serial.println("-> Home Wi-Fi active; starting local SoftAP for concurrent direct access.");
      becomeLeader();
    }
    return;
  }

  if (localRole == ROLE_MEMBER) {
    if (memberWifiProbeState == MEMBER_WIFI_PROBE_HOME) {
      if (now - memberWifiProbeStartedAt >= MEMBER_HOME_CONNECT_TIMEOUT_MS) {
        Serial.println("-> Home Wi-Fi probe timed out; reconnecting to mesh asynchronously.");
        WiFi.disconnect(false, false);
        delay(50);
        WiFi.begin(MESH_SSID, MESH_PASS);
        memberWifiProbeState = MEMBER_WIFI_PROBE_MESH;
        memberWifiProbeStartedAt = now;
      }
      return;
    }

    if (memberWifiProbeState == MEMBER_WIFI_PROBE_MESH) {
      if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == String(MESH_SSID)) {
        memberWifiProbeState = MEMBER_WIFI_PROBE_IDLE;
        memberWifiProbeStartedAt = 0;
        wifiDisconnectedSince = 0;
        Serial.println("-> Mesh connection restored after home Wi-Fi probe.");
      } else if (now - memberWifiProbeStartedAt >= MEMBER_MESH_REJOIN_TIMEOUT_MS) {
        Serial.println("!! Mesh rejoin timed out; returning to asynchronous role election.");
        WiFi.disconnect(false, false);
        memberWifiProbeState = MEMBER_WIFI_PROBE_IDLE;
        memberWifiProbeStartedAt = 0;
        localRole = ROLE_IDLE;
        roleElectionState = ROLE_ELECTION_IDLE;
        roleElectionIdleSince = 0;
      }
      return;
    }

    if (!roleTick) return;

    if (now - lastMemberJoin >= MESH_JOIN_INTERVAL) {
      lastMemberJoin = now;
      HTTPClient http;
      http.begin("http://" + AP_IP.toString() + "/api/mesh/join");
      http.addHeader("Content-Type", "application/json");
      http.setConnectTimeout(700);
      http.setTimeout(700);
      DynamicJsonDocument body(768);
      body["nodeId"] = BOARD_IDENTIFIER;
      JsonArray devs = body.createNestedArray("devices");
      for (int i = 0; i < NUM_DEVICES; i++) {
        JsonObject d = devs.createNestedObject();
        d["relay_index"] = i;
        d["is_on"] = getRelayState(i);
        d["feedback_on"] = (confirmedInputState[i] == LOW);
      }
      String out;
      serializeJson(body, out);
      const int code = http.POST(out);
      http.end();
      if (code != 200) {
        Serial.printf("-> Leader heartbeat/join failed (HTTP %d); re-entering role election.\n", code);
        localRole = ROLE_IDLE;
        roleElectionState = ROLE_ELECTION_IDLE;
        roleElectionIdleSince = 0;
        return;
      }
    }

    if (homeWifiSSID.length() > 0 && now - lastHomeWifiProbe >= HOME_WIFI_PROBE_INTERVAL) {
      lastHomeWifiProbe = now;
      Serial.println("-> Starting asynchronous home Wi-Fi probe; mesh will be rejoined if unavailable.");
      WiFi.disconnect(false, false);
      delay(50);
      if (homeWifiSecurity == "open") WiFi.begin(homeWifiSSID.c_str());
      else WiFi.begin(homeWifiSSID.c_str(), homeWifiPassword.c_str());
      memberWifiProbeState = MEMBER_WIFI_PROBE_HOME;
      memberWifiProbeStartedAt = now;
    }
    return;
  }

  if (localRole == ROLE_LEADER) return;

  if (roleElectionState == ROLE_ELECTION_SCANNING) {
    const int scanCount = WiFi.scanComplete();
    if (scanCount == WIFI_SCAN_RUNNING) {
      if (now - roleElectionStartedAt < ROLE_SCAN_TIMEOUT_MS) return;
      Serial.println("!! Asynchronous mesh scan timed out; starting local leader AP.");
      WiFi.scanDelete();
      roleElectionState = ROLE_ELECTION_IDLE;
      becomeLeader();
      return;
    }

    bool leaderFound = false;
    if (scanCount >= 0) {
      String selfApBssid = WiFi.softAPmacAddress();
      selfApBssid.toUpperCase();
      for (int i = 0; i < scanCount; ++i) {
        String bssid = WiFi.BSSIDstr(i);
        bssid.toUpperCase();
        if (WiFi.SSID(i) == String(MESH_SSID) && bssid != selfApBssid) {
          leaderFound = true;
          break;
        }
      }
    }
    WiFi.scanDelete();

    if (leaderFound) {
      Serial.println("-> Existing mesh leader detected; joining asynchronously.");
      WiFi.begin(MESH_SSID, MESH_PASS);
      roleElectionState = ROLE_ELECTION_JOINING;
      roleElectionStartedAt = now;
    } else {
      Serial.println("-> No existing mesh leader found; becoming leader.");
      roleElectionState = ROLE_ELECTION_IDLE;
      becomeLeader();
    }
    return;
  }

  if (roleElectionState == ROLE_ELECTION_JOINING) {
    if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == String(MESH_SSID)) {
      roleElectionState = ROLE_ELECTION_IDLE;
      becomeMember();
      lastMemberJoin = millis() - MESH_JOIN_INTERVAL;
      return;
    }
    if (now - roleElectionStartedAt >= ROLE_JOIN_TIMEOUT_MS) {
      Serial.println("-> Mesh leader association timed out; starting local leader AP.");
      WiFi.disconnect(false, false);
      roleElectionState = ROLE_ELECTION_IDLE;
      becomeLeader();
    }
    return;
  }

  if (homeWifiAttemptInProgress) return;
  if (!roleTick) return;

  if (roleElectionIdleSince == 0) roleElectionIdleSince = now;
  if (now - roleElectionIdleSince < nodeIdHashDelay()) return;
  roleElectionIdleSince = 0;

  if (strlen(MESH_SSID) == 0 || strlen(MESH_PASS) < 8) {
    localRole = ROLE_IDLE;
    return;
  }

  Serial.println("-> Starting asynchronous scan for an existing mesh leader...");
  WiFi.scanDelete();
  const int scanResult = WiFi.scanNetworks(true, true);
  if (scanResult == WIFI_SCAN_FAILED) {
    Serial.println("-> Asynchronous scan could not start; becoming leader.");
    becomeLeader();
    return;
  }
  roleElectionState = ROLE_ELECTION_SCANNING;
  roleElectionStartedAt = now;
}

void enqueueOfflineUpdate(int index, bool state, bool isFeedback) {
  if (!isCloudConfigured()) return;
  if (offlineQueueMutex) xSemaphoreTake(offlineQueueMutex, portMAX_DELAY);
  for (int i = 0; i < queueCount; i++) {
    if (offlineQueue[i].pending && offlineQueue[i].deviceIndex == index &&
        offlineQueue[i].isFeedback == isFeedback) {
      offlineQueue[i].state = state;
      time_t now = time(nullptr);
      offlineQueue[i].queuedAt = now >= MIN_VALID_EPOCH ? getIsoTime() : "";
      offlineQueue[i].queuedAtMillis = millis();
      saveOfflineQueue();
      if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);
      return;
    }
  }
  if (queueCount < MAX_PENDING) {
    offlineQueue[queueCount].deviceIndex = index;
    offlineQueue[queueCount].state = state;
    offlineQueue[queueCount].isFeedback = isFeedback;
    offlineQueue[queueCount].pending = true;
    time_t now = time(nullptr);
    offlineQueue[queueCount].queuedAt = now >= MIN_VALID_EPOCH ? getIsoTime() : "";
    offlineQueue[queueCount].queuedAtMillis = millis();
    queueCount++;
    saveOfflineQueue();
    Serial.printf("Enqueued offline action: Dev [%d] State: %d (Queue: %d)\n", index, state, queueCount);
  } else {
    Serial.printf("Offline queue full; dropped update for device %d.\n", index);
  }
  if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);
}

void saveOfflineQueue() {
  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  preferences.putUChar("q_count", (uint8_t)queueCount);
  for (int i = 0; i < queueCount; i++) {
    char key[8];
    sprintf(key, "q%d_i", i); preferences.putChar(key, offlineQueue[i].deviceIndex);
    sprintf(key, "q%d_s", i); preferences.putBool(key, offlineQueue[i].state);
    sprintf(key, "q%d_f", i); preferences.putBool(key, offlineQueue[i].isFeedback);
    sprintf(key, "q%d_t", i); preferences.putString(key, offlineQueue[i].queuedAt);
  }
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);
}

void loadOfflineQueue() {
  queueCount = min((int)preferences.getUChar("q_count", 0), MAX_PENDING);
  for (int i = 0; i < queueCount; i++) {
    char key[8];
    sprintf(key, "q%d_i", i); offlineQueue[i].deviceIndex = preferences.getChar(key, -1);
    sprintf(key, "q%d_s", i); offlineQueue[i].state = preferences.getBool(key, false);
    sprintf(key, "q%d_f", i); offlineQueue[i].isFeedback = preferences.getBool(key, false);
    sprintf(key, "q%d_t", i); offlineQueue[i].queuedAt = preferences.getString(key, "");
    offlineQueue[i].queuedAtMillis = offlineQueue[i].queuedAt.length() ? millis() : 0;
    offlineQueue[i].pending = offlineQueue[i].deviceIndex >= 0 && offlineQueue[i].deviceIndex < NUM_DEVICES;
  }
  Serial.printf("Restored %d pending offline updates.\n", queueCount);
}

bool cloudStateSupersedesQueue(const PendingUpdate& queued, const String& cloudChangedAt) {
  if (queued.queuedAt.length() >= 19 && cloudChangedAt.length() >= 19) {
    return cloudChangedAt.substring(0, 19) >= queued.queuedAt.substring(0, 19);
  }
  if (queued.queuedAt.length() == 0) {
    return queued.queuedAtMillis == 0 ||
           millis() - queued.queuedAtMillis >= QUEUED_COMMAND_GRACE_MS;
  }
  return false;
}

bool getPendingRelayUpdate(int index, PendingUpdate& result) {
  bool found = false;
  if (offlineQueueMutex) xSemaphoreTake(offlineQueueMutex, portMAX_DELAY);
  for (int i = 0; i < queueCount; i++) {
    if (offlineQueue[i].pending && offlineQueue[i].deviceIndex == index &&
        !offlineQueue[i].isFeedback) {
      result = offlineQueue[i];
      found = true;
      break;
    }
  }
  if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);
  return found;
}

bool hasPendingFeedbackUpdate() {
  bool found = false;
  if (offlineQueueMutex) xSemaphoreTake(offlineQueueMutex, portMAX_DELAY);
  for (int i = 0; i < queueCount; i++) {
    if (offlineQueue[i].pending && offlineQueue[i].isFeedback &&
        offlineQueue[i].deviceIndex >= 0 &&
        offlineQueue[i].deviceIndex < NUM_DEVICES) {
      found = true;
      break;
    }
  }
  if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);
  return found;
}

bool discardPendingRelayUpdate(const PendingUpdate& expected) {
  bool discarded = false;
  if (offlineQueueMutex) xSemaphoreTake(offlineQueueMutex, portMAX_DELAY);
  for (int i = 0; i < queueCount; i++) {
    if (offlineQueue[i].pending && offlineQueue[i].deviceIndex == expected.deviceIndex &&
        !offlineQueue[i].isFeedback && offlineQueue[i].state == expected.state &&
        offlineQueue[i].queuedAt == expected.queuedAt &&
        offlineQueue[i].queuedAtMillis == expected.queuedAtMillis) {
      for (int j = i; j < queueCount - 1; j++) offlineQueue[j] = offlineQueue[j + 1];
      queueCount--;
      offlineQueue[queueCount].pending = false;
      saveOfflineQueue();
      discarded = true;
      break;
    }
  }
  if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);
  return discarded;
}

bool flushOfflineQueue() {
  if (!isHomeWifiConnected() || !hasBoardUUID()) return false;

  PendingUpdate work;
  bool found = false;
  if (offlineQueueMutex) xSemaphoreTake(offlineQueueMutex, portMAX_DELAY);
  for (int i = 0; i < queueCount; i++) {
    if (offlineQueue[i].pending && offlineQueue[i].isFeedback &&
        offlineQueue[i].deviceIndex >= 0 &&
        offlineQueue[i].deviceIndex < NUM_DEVICES &&
        getDeviceUUIDSnapshot(offlineQueue[i].deviceIndex).length() > 0) {
      work = offlineQueue[i];
      found = true;
      break;
    }
  }
  if (!found) {
    for (int i = 0; i < queueCount; i++) {
      if (!offlineQueue[i].pending || offlineQueue[i].deviceIndex < 0 ||
          offlineQueue[i].deviceIndex >= NUM_DEVICES ||
          getDeviceUUIDSnapshot(offlineQueue[i].deviceIndex).length() == 0) continue;
      work = offlineQueue[i];
      found = true;
      break;
    }
  }
  if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);
  if (!found) return true;

  if (!work.isFeedback) {
    bool currentRelayState = false;
    unsigned long latestCmdMs = 0;
    if (relayMutex) xSemaphoreTake(relayMutex, portMAX_DELAY);
    currentRelayState = isRelayOn[work.deviceIndex];
    latestCmdMs = relayLastCommandMs[work.deviceIndex];
    if (relayMutex) xSemaphoreGive(relayMutex);

    if (currentRelayState != work.state || latestCmdMs > work.queuedAtMillis) {
      if (discardPendingRelayUpdate(work)) {
        Serial.printf("Discarded obsolete queued relay state for device %d.\n", work.deviceIndex);
      }
      return true;
    }
  }

  const bool delivered = work.isFeedback
    ? updateFeedbackInDB(work.deviceIndex, work.state)
    : updateDeviceInDB(work.deviceIndex, work.state);
  if (!delivered) {
    Serial.printf("Cloud update pending for device %d; will retry.\n", work.deviceIndex);
    return false;
  }

  if (offlineQueueMutex) xSemaphoreTake(offlineQueueMutex, portMAX_DELAY);
  for (int i = 0; i < queueCount; i++) {
    if (offlineQueue[i].pending && offlineQueue[i].deviceIndex == work.deviceIndex &&
        offlineQueue[i].isFeedback == work.isFeedback && offlineQueue[i].state == work.state &&
        offlineQueue[i].queuedAt == work.queuedAt &&
        offlineQueue[i].queuedAtMillis == work.queuedAtMillis) {
      for (int j = i; j < queueCount - 1; j++) offlineQueue[j] = offlineQueue[j + 1];
      queueCount--;
      offlineQueue[queueCount].pending = false;
      break;
    }
  }
  saveOfflineQueue();
  if (offlineQueueMutex) xSemaphoreGive(offlineQueueMutex);

  if (!work.isFeedback) {
    const bool latestRelayState = getRelayState(work.deviceIndex);
    if (latestRelayState != work.state) {
      enqueueOfflineUpdate(work.deviceIndex, latestRelayState, false);
    }
  }
  return true;
}

void mainLoopWatchdogTask(void* parameter) {
  (void)parameter;
  for (;;) {
    const uint32_t lastProgress = mainLoopHeartbeatMs;
    if (lastProgress != 0 &&
        static_cast<uint32_t>(millis() - lastProgress) > MAIN_LOOP_STALL_TIMEOUT_MS) {
      Serial.printf("!! MAIN LOOP STALL: no completed loop iteration for %lu ms; restarting.\n",
                    static_cast<unsigned long>(millis() - lastProgress));
      Serial.flush();
      vTaskDelay(pdMS_TO_TICKS(250));
      ESP.restart();
    }
    vTaskDelay(pdMS_TO_TICKS(2500));
  }
}

void setup() {
  pinMode(WSS_STATUS_LED, OUTPUT);
  setWssLed(false);
  Serial.begin(115200);
  delay(500);
  configureTaskWatchdogForTls();
  logResetReason();
  Serial.println("\n===========================================");
  Serial.println("  ESP32 Dual-Plane Mesh Node (4 Devices)");
  Serial.println("  Non-blocking mesh role / Wi-Fi recovery enabled");
  Serial.println("===========================================");
  setCpuFrequencyMhz(240);

  preferencesMutex = xSemaphoreCreateMutex();
  offlineQueueMutex = xSemaphoreCreateMutex();
  relayMutex = xSemaphoreCreateMutex();
  cloudStateMutex = xSemaphoreCreateMutex();
  cloudTransportMutex = xSemaphoreCreateMutex();
  if (!preferencesMutex || !offlineQueueMutex || !relayMutex || !cloudStateMutex || !cloudTransportMutex) {
    Serial.println("ERROR: Failed to create a required mutex; cloud tasks may be disabled.");
  }

  preferences.begin("smart_home", false);
  loadHomeWifiCredentials();
  loadOfflineQueue();

  for (int i = 0; i < NUM_DEVICES; i++) {
    char key[8];
    sprintf(key, "r_%d", i);
    // Keep relays in a safe OFF state after power loss or reset until
    // reconciled with the cloud or toggled locally.
    if (preferences.isKey(key)) preferences.remove(key);
    digitalWrite(RELAY_PINS[i], HIGH);
    pinMode(RELAY_PINS[i], OUTPUT);
    setRelay(i, false, false);
    pinMode(INPUT_PINS[i], INPUT_PULLUP);
    confirmedInputState[i] = digitalRead(INPUT_PINS[i]);
    lastInputRead[i] = confirmedInputState[i];
  }
  Serial.println("-> Relay GPIOs initialized in safe OFF state.");
  delay(500);

  WiFi.onEvent(onWiFiEvent);
  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_17dBm);
  deviceWebSocket.onEvent(handleDeviceGatewayEvent);

  if (homeWifiSSID.length() > 0) {
    Serial.print("-> Connecting to Home Wi-Fi: ");
    Serial.println(homeWifiSSID);
    beginHomeWifiConnection("boot");
    unsigned long wifiStart = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - wifiStart < 12000) {
      delay(250);
    }
    if (WiFi.status() == WL_CONNECTED) {
      Serial.print("-> Home Wi-Fi connected. IP: ");
      Serial.println(WiFi.localIP());
    } else {
      Serial.println("-> Home Wi-Fi unavailable; local AP will start.");
      diagnoseHomeWifiFailure();
    }
  } else {
    Serial.println("-> No Home Wi-Fi credentials configured; skipping STA scans.");
  }

  setupWebServer();
  maintainMdns();
  Serial.println("-> Ensuring local mesh/SoftAP is always available...");
  lastRoleEval = millis() - ROLE_EVAL_INTERVAL;
  mainLoopHeartbeatMs = millis();
  evaluateLocalRole();

  BaseType_t loopWatchdogCreated = xTaskCreatePinnedToCore(
    mainLoopWatchdogTask,
    "loop_watchdog",
    3072,
    nullptr,
    2,
    &mainLoopWatchdogTaskHandle,
    0
  );
  if (loopWatchdogCreated != pdPASS) {
    Serial.println("WARNING: Main-loop supervisor task could not start; task watchdog remains active.");
  }

  BaseType_t taskCreated = pdFAIL;
  if (preferencesMutex && offlineQueueMutex && relayMutex && cloudStateMutex && cloudTransportMutex) {
    taskCreated = xTaskCreatePinnedToCore(
      cloudSyncTask,
      "cloud_sync",
      16384,
      nullptr,
      1,
      &cloudSyncTaskHandle,
      0
    );
  }
  if (taskCreated != pdPASS) {
    Serial.println("ERROR: Cloud sync task failed to start; local control remains active.");
  } else {
    BaseType_t pollTaskCreated = xTaskCreatePinnedToCore(
      cloudPollTask,
      "cloud_poll",
      12288,
      nullptr,
      1,
      &cloudPollTaskHandle,
      1
    );
    if (pollTaskCreated != pdPASS) {
      Serial.println("ERROR: Cloud poll task failed to start; cloud-to-relay sync is disabled.");
    }
  }

  if (isDeviceGatewayConfigured() && cloudTransportMutex) {
    BaseType_t gatewayTaskCreated = xTaskCreatePinnedToCore(
      deviceGatewayTask,
      "device_gateway",
      12288,
      nullptr,
      1,
      &deviceGatewayTaskHandle,
      0
    );
    if (gatewayTaskCreated != pdPASS) {
      Serial.println("ERROR: WSS device gateway task failed to start; remote relay control is disabled.");
    } else {
      Serial.println("-> WSS device gateway task started; MQTT credentials are not used on the ESP32.");
    }
  } else {
    Serial.println("-> WSS device gateway not provisioned; discovery/token settings are missing.");
  }
  Serial.println("===========================================\n");
}

void applyPendingWifiConfiguration() {
  if (!wifiConfigPending) return;
  wifiConfigPending = false;
  if (!isHomeWifiConnected() && localRole != ROLE_LEADER) {
    becomeLeader();
    return;
  }
  if (homeWifiSSID.length() > 0) {
    WiFi.setAutoReconnect(true);
    if (homeWifiSecurity == "open") WiFi.begin(homeWifiSSID.c_str());
    else WiFi.begin(homeWifiSSID.c_str(), homeWifiPassword.c_str());
    Serial.println("-> Home Wi-Fi connection started; local IP REST API remains enabled.");
  }
}

void loop() {
  updateWssLed();
  server.handleClient();
  maintainMdns();
  if (!remoteWifiUpdateInProgress) applyPendingWifiConfiguration();

  for (int i = 0; i < NUM_DEVICES; i++) {
    bool currentRead = digitalRead(INPUT_PINS[i]);
    if (currentRead != lastInputRead[i]) {
      lastDebounceTime[i] = millis();
    }
    if ((millis() - lastDebounceTime[i]) > DEBOUNCE_DELAY) {
      if (currentRead != confirmedInputState[i]) {
        confirmedInputState[i] = currentRead;
        bool isSwitchOn = (confirmedInputState[i] == LOW);
        Serial.printf("!! Physical Switch [%d] -> %s\n", i, isSwitchOn ? "CLOSED (ON)" : "OPEN (OFF)");
        if (localRole == ROLE_MEMBER) {
          HTTPClient http;
          http.begin("http://" + AP_IP.toString() + "/api/mesh/report");
          http.addHeader("Content-Type", "application/json");
          http.setConnectTimeout(500);
          http.setTimeout(800);
          String body = "{\"nodeId\":\"" + String(BOARD_IDENTIFIER) + "\",\"relay_index\":" + String(i) +
                        ",\"feedback_only\":true" +
                        ",\"is_on\":" + String(getRelayState(i) ? "true" : "false") +
                        ",\"feedback_on\":" + String(isSwitchOn ? "true" : "false") + "}";
          http.POST(body);
          http.end();
        }
        enqueueOfflineUpdate(i, isSwitchOn, true);
      }
    }
    lastInputRead[i] = currentRead;
  }

  if (!remoteWifiUpdateInProgress) evaluateLocalRole();
  if (!remoteWifiUpdateInProgress && !isHomeWifiConnected()) {
    const bool sustainedDrop = wifiDisconnectedSince > 0 && (millis() - wifiDisconnectedSince >= 5000);
    if (localRole == ROLE_LEADER) {
      if (sustainedDrop && homeWifiSSID.length() > 0 && WiFi.status() != WL_CONNECTED &&
          millis() - lastLeaderWifiTry >= LEADER_WIFI_RETRY_INTERVAL) {
        lastLeaderWifiTry = millis();
        Serial.println("-> Retrying home Wi-Fi while preserving local AP...");
        beginHomeWifiConnection("leader retry");
      }
    } else if (localRole == ROLE_IDLE && homeWifiSSID.length() > 0 &&
               roleElectionState == ROLE_ELECTION_IDLE &&
               millis() - lastWifiRetry >= WIFI_RETRY_INTERVAL) {
      lastWifiRetry = millis();
      beginHomeWifiConnection("retry");
    }
  }

  static unsigned long lowHeapSince = 0;
  if (ESP.getFreeHeap() < 16000) {
    if (lowHeapSince == 0) lowHeapSince = millis();
    if (millis() - lowHeapSince > 120000) {
      Serial.println("!! CRITICAL WATCHDOG: Free heap critically low (<16KB) for >2 minutes. Rebooting...");
      delay(500);
      ESP.restart();
    }
  } else {
    lowHeapSince = 0;
  }

  if (millis() - lastSerialDumpTime >= SERIAL_DUMP_INTERVAL) {
    lastSerialDumpTime = millis();
    Serial.printf("\n--- NODE MONITOR | Role: %s | Home WiFi: %s | WSS: %s | MQTT: %s | AP clients: %u | Heap free/min/largest: %u/%u/%u bytes ---\n",
      (localRole == ROLE_LEADER) ? "LEADER" : ((localRole == ROLE_MEMBER) ? "MEMBER" : "IDLE"),
      isHomeWifiConnected() ? "CONNECTED" : "OFFLINE",
      deviceGatewayConnected ? "UP" : "DOWN",
      isMqttPathHealthy() ? "HEALTHY" : "FALLBACK",
      WiFi.softAPgetStationNum(), ESP.getFreeHeap(), ESP.getMinFreeHeap(),
      (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT)
    );
    for (int i = 0; i < NUM_DEVICES; i++) {
      Serial.printf("Device %d | Relay: %-3s | Switch: %-3s\n",
        i,
        getRelayState(i) ? "ON" : "OFF",
        (confirmedInputState[i] == LOW) ? "ON" : "OFF"
      );
    }
    Serial.println("-----------------------------------------\n");
  }
  mainLoopHeartbeatMs = millis();
  delay(1);
}

bool deviceAgentPost(const String& payload, DynamicJsonDocument& response) {
  if (WiFi.status() != WL_CONNECTED || !isDeviceAgentConfigured()) return false;

  static unsigned long lastNtpWaitLog = 0;
  if (time(nullptr) < MIN_VALID_EPOCH) {
    if (lastNtpWaitLog == 0 || millis() - lastNtpWaitLog >= 30000) {
      lastNtpWaitLog = millis();
      Serial.println("-> Device-agent HTTPS waiting for NTP time before certificate verification.");
      initSystemTime();
    }
    return false;
  }

  if (!hasEnoughTlsHeap(DEVICE_AGENT_MIN_FREE_HEAP, DEVICE_AGENT_MIN_LARGEST_BLOCK)) {
    static unsigned long lastHeapWarn = 0;
    if (lastHeapWarn == 0 || millis() - lastHeapWarn >= 10000) {
      lastHeapWarn = millis();
      Serial.printf(
        "Low/fragmented internal heap (free=%u, largest=%u); deferring device-agent HTTPS request.\n",
        ESP.getFreeHeap(),
        (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)
      );
    }
    return false;
  }

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  VikaTechSecureClient secureClient;
  HTTPClient http;
  if (!beginBoundedHttps(secureClient, http, String(DEVICE_AGENT_URL), 3500, 6500, 8)) {
    Serial.println("Device-agent HTTPS setup failed.");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", "Bearer " + deviceAuthToken);
  int code = http.POST(payload);
  String body = (code >= 200 && code < 300) ? http.getString() : "";
  char transportError[160] = {0};
  const int transportErrorCode = code < 0
    ? secureClient.lastError(transportError, sizeof(transportError))
    : 0;
  http.end();
  secureClient.stop();

  if (code < 200 || code >= 300) {
    Serial.printf("Device-agent HTTPS request failed (HTTP %d, transport %d: %s).\n",
                  code, transportErrorCode,
                  transportError[0] ? transportError : "no transport detail");
    return false;
  }
  DeserializationError err = deserializeJson(response, body);
  if (err) {
    Serial.println("Device-agent returned invalid JSON.");
    return false;
  }
  return true;
#else
  Serial.println("Device-agent disabled: update to Arduino-ESP32 core 3.x for validated HTTPS CA-bundle support.");
  return false;
#endif
}

bool sendDeviceAgentAction(DynamicJsonDocument& requestDoc, DynamicJsonDocument& response) {
  if (!isDeviceAgentConfigured()) return false;
  requestDoc["board_identifier"] = BOARD_IDENTIFIER;
  String payload;
  serializeJson(requestDoc, payload);
  return deviceAgentPost(payload, response) && (response["ok"] | false);
}

bool updateDeviceInDB(int index, bool state) {
  if (!hasEnoughTlsHeap(36000, 15000)) return false;
  CloudTransportGuard cloudGuard;
  if (!cloudGuard.acquired()) return false;
  if (!isCloudConfigured() || index < 0 || index >= NUM_DEVICES ||
      getDeviceUUIDSnapshot(index).length() == 0) return false;

  DynamicJsonDocument requestDoc(512), response(512);
  requestDoc["action"] = "set_relay";
  requestDoc["relay_index"] = index;
  requestDoc["state"] = state;
  return sendDeviceAgentAction(requestDoc, response);
}

bool updateFeedbackInDB(int index, bool feedback) {
  if (!hasEnoughTlsHeap(36000, 15000)) return false;
  CloudTransportGuard cloudGuard;
  if (!cloudGuard.acquired()) return false;
  if (!isCloudConfigured() || index < 0 || index >= NUM_DEVICES ||
      getDeviceUUIDSnapshot(index).length() == 0) return false;

  DynamicJsonDocument requestDoc(512), response(512);
  requestDoc["action"] = "set_feedback";
  requestDoc["relay_index"] = index;
  requestDoc["state"] = feedback;
  return sendDeviceAgentAction(requestDoc, response);
}

void sendHeartbeat() {
  if (!hasEnoughTlsHeap(DEVICE_AGENT_MIN_FREE_HEAP, DEVICE_AGENT_MIN_LARGEST_BLOCK)) return;
  CloudTransportGuard cloudGuard;
  if (!cloudGuard.acquired()) return;
  if (!isCloudConfigured() || !hasBoardUUID()) return;

  DynamicJsonDocument requestDoc(384), response(512);
  requestDoc["action"] = "heartbeat";
  requestDoc["wifiConnected"] = isHomeWifiConnected();
  requestDoc["mqttConnected"] = isMqttPathHealthy();
  requestDoc["deviceGatewayConnected"] = deviceGatewayConnected;
  requestDoc["pollIntervalMs"] = activePollingIntervalMs;
  requestDoc["ip"] = WiFi.localIP().toString();
  requestDoc["boot_id"] = deviceBootId;
  requestDoc["uptime_ms"] = millis();
  if (lastDeviceError.length()) requestDoc["last_error"] = lastDeviceError;
  sendDeviceAgentAction(requestDoc, response);
}

bool reportDeviceConfigStatus(int version, const String& status, const String& error) {
  if (status == "failed") {
    if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
    preferences.putInt("failed_cfg_ver", version);
    preferences.putString("failed_cfg_msg", error);
    if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  }

  DynamicJsonDocument requestDoc(768);
  requestDoc["action"] = "config_status";
  requestDoc["board_identifier"] = BOARD_IDENTIFIER;
  requestDoc["version"] = version;
  requestDoc["status"] = status;
  if (error.length()) requestDoc["error"] = error;
  String payload;
  serializeJson(requestDoc, payload);
  DynamicJsonDocument response(512);
  const bool reported = deviceAgentPost(payload, response) && (response["ok"] | false);

  if (reported && status == "failed") {
    if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
    if (preferences.getInt("failed_cfg_ver", 0) == version) {
      preferences.remove("failed_cfg_ver");
      preferences.remove("failed_cfg_msg");
    }
    if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  }
  return reported;
}

static bool decodeBase64Url(const String& encoded, uint8_t* output, size_t outputCapacity, size_t& decodedLength) {
  String normalized = encoded;
  normalized.replace("-", "+");
  normalized.replace("_", "/");
  while (normalized.length() % 4) normalized += "=";
  decodedLength = 0;
  const int rc = mbedtls_base64_decode(
    output, outputCapacity, &decodedLength,
    reinterpret_cast<const unsigned char*>(normalized.c_str()),
    normalized.length()
  );
  return rc == 0;
}

bool decryptDeviceConfigEnvelope(JsonObject envelope, DynamicJsonDocument& configOut) {
  if (String(envelope["scheme"] | "") != "A256GCM" ||
      (envelope["schema_version"] | 0) != 1) {
    Serial.println("Device-agent configuration envelope uses an unsupported scheme.");
    return false;
  }

  const uint32_t version = envelope["config_version"] | 0;
  const String ivText = envelope["iv"] | "";
  const String ciphertextText = envelope["ciphertext"] | "";
  if (version == 0 || ivText.length() == 0 || ciphertextText.length() == 0 ||
      deviceAuthToken.length() < 32 || strcmp(BOARD_IDENTIFIER, "esp32-unconfigured") == 0) {
    Serial.println("Device-agent configuration envelope is incomplete.");
    return false;
  }

  uint8_t iv[12] = {0};
  size_t ivLength = 0;
  uint8_t ciphertextAndTag[2048] = {0};
  size_t ciphertextAndTagLength = 0;
  if (!decodeBase64Url(ivText, iv, sizeof(iv), ivLength) || ivLength != sizeof(iv) ||
      !decodeBase64Url(ciphertextText, ciphertextAndTag, sizeof(ciphertextAndTag), ciphertextAndTagLength) ||
      ciphertextAndTagLength <= 16) {
    Serial.println("Device-agent configuration envelope has invalid Base64 framing.");
    memset(ciphertextAndTag, 0, sizeof(ciphertextAndTag));
    return false;
  }

  // Must match supabase/functions/_shared/device-config-crypto.mjs exactly.
  String keyMaterial = "vikatech-device-config-v1:" + deviceAuthToken;
  uint8_t key[32] = {0};
  const mbedtls_md_info_t* digest = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  if (!digest || mbedtls_md(digest,
      reinterpret_cast<const unsigned char*>(keyMaterial.c_str()),
      keyMaterial.length(), key) != 0) {
    memset(key, 0, sizeof(key));
    memset(ciphertextAndTag, 0, sizeof(ciphertextAndTag));
    Serial.println("Could not derive the device configuration decryption key.");
    return false;
  }

  const String additionalData = "VikaTech-ESP32-Config-v1|" +
      String(BOARD_IDENTIFIER) + "|" + String(version);
  const size_t ciphertextLength = ciphertextAndTagLength - 16;
  const unsigned char* tag = ciphertextAndTag + ciphertextLength;
  uint8_t plaintext[2048] = {0};

  mbedtls_gcm_context context;
  mbedtls_gcm_init(&context);
  int rc = mbedtls_gcm_setkey(&context, MBEDTLS_CIPHER_ID_AES, key, 256);
  if (rc == 0) {
    rc = mbedtls_gcm_auth_decrypt(
      &context,
      ciphertextLength,
      iv, sizeof(iv),
      reinterpret_cast<const unsigned char*>(additionalData.c_str()), additionalData.length(),
      tag, 16,
      ciphertextAndTag, plaintext
    );
  }
  mbedtls_gcm_free(&context);
  memset(key, 0, sizeof(key));
  keyMaterial = "";

  if (rc != 0) {
    memset(plaintext, 0, sizeof(plaintext));
    memset(ciphertextAndTag, 0, sizeof(ciphertextAndTag));
    Serial.println("Device configuration authentication failed; refusing to apply it.");
    return false;
  }

  configOut.clear();
  const DeserializationError parseError = deserializeJson(
    configOut, reinterpret_cast<const char*>(plaintext), ciphertextLength);
  memset(plaintext, 0, sizeof(plaintext));
  memset(ciphertextAndTag, 0, sizeof(ciphertextAndTag));
  if (parseError || (uint32_t)(configOut["version"] | 0) != version) {
    configOut.clear();
    Serial.println("Decrypted device configuration failed JSON/version validation.");
    return false;
  }
  return true;
}

bool applyRemoteWifiConfiguration(JsonObject configuration) {
  const int newVersion = configuration["version"] | 0;
  String newSSID = configuration["wifi_ssid"] | "";
  String newSecurity = configuration["wifi_security"] | "";
  String newPassword = configuration["wifi_password"] | "";
  newSSID.trim();

  int appliedVersion = 0;
  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  appliedVersion = readConfigVersion(0);
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  if (newVersion <= appliedVersion) return true;
  if (newVersion <= 0 || newSSID.length() == 0 || newSSID.length() > 32 ||
      (newSecurity != "open" && newSecurity != "wpa2_psk") ||
      (newSecurity == "wpa2_psk" && (newPassword.length() < 8 || newPassword.length() > 63)) ||
      (newSecurity == "open" && newPassword.length() > 0)) {
    reportDeviceConfigStatus(newVersion, "failed", "Configuration fields failed validation.");
    return false;
  }

  remoteWifiUpdateInProgress = true;
  reportDeviceConfigStatus(newVersion, "checking_wifi");
  Serial.printf("-> Checking configured network '%s' before applying version %d.\n",
                newSSID.c_str(), newVersion);

  int networkCount = WiFi.scanNetworks(false, true);
  bool ssidFound = false;
  for (int i = 0; i < networkCount; ++i) {
    if (WiFi.SSID(i) == newSSID) { ssidFound = true; break; }
  }
  WiFi.scanDelete();
  if (!ssidFound) {
    reportDeviceConfigStatus(newVersion, "failed", "Requested Wi-Fi network was not found by the ESP32 scan.");
    remoteWifiUpdateInProgress = false;
    return false;
  }

  const String oldSSID = homeWifiSSID;
  const String oldPassword = homeWifiPassword;
  const String oldSecurity = homeWifiSecurity;

  reportDeviceConfigStatus(newVersion, "applying");
  WiFi.disconnect(false, false);
  delay(250);
  if (newSecurity == "open") WiFi.begin(newSSID.c_str());
  else WiFi.begin(newSSID.c_str(), newPassword.c_str());

  const unsigned long connectStart = millis();
  bool connectedToNew = false;
  while (millis() - connectStart < 18000) {
    if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == newSSID) {
      connectedToNew = true;
      break;
    }
    vTaskDelay(pdMS_TO_TICKS(250));
  }

  if (!connectedToNew) {
    Serial.println("-> New Wi-Fi failed; attempting rollback to last known-good network.");
    WiFi.disconnect(false, false);
    delay(250);
    if (oldSSID.length()) {
      if (oldSecurity == "open") WiFi.begin(oldSSID.c_str());
      else WiFi.begin(oldSSID.c_str(), oldPassword.c_str());
      const unsigned long rollbackStart = millis();
      while (millis() - rollbackStart < 15000) {
        if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == oldSSID) break;
        vTaskDelay(pdMS_TO_TICKS(250));
      }
    }
    const bool oldNetworkRestored =
      oldSSID.length() && WiFi.status() == WL_CONNECTED && WiFi.SSID() == oldSSID;
    const String failureMessage = oldNetworkRestored
      ? "New Wi-Fi failed; previous network restored."
      : "New Wi-Fi failed and the previous network could not be restored.";
    reportDeviceConfigStatus(newVersion, "failed", failureMessage);
    remoteWifiUpdateInProgress = false;
    return false;
  }

  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  homeWifiSSID = newSSID;
  homeWifiPassword = newPassword;
  homeWifiSecurity = newSecurity;
  preferences.putString("wifi_ssid", homeWifiSSID);
  preferences.putString("wifi_pass", homeWifiPassword);
  preferences.putString("wifi_sec", homeWifiSecurity);
  writeConfigVersion(newVersion);
  preferences.putBool("wifi_registered", true);
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  deviceConfigVersion = (uint32_t)newVersion;

  Serial.printf("-> Wi-Fi connected; configuration version %d saved to NVS.\n", newVersion);
  reportDeviceConfigStatus(newVersion, "applied");
  remoteWifiUpdateInProgress = false;
  return true;
}

bool requestDeviceAgentSnapshot(DynamicJsonDocument& response) {
  DynamicJsonDocument requestDoc(1536);
  requestDoc["action"] = "poll";
  requestDoc["board_identifier"] = BOARD_IDENTIFIER;

  bool wifiRegistered = false;
  int appliedVersion = 0;
  String currentWifiSSID;
  String currentWifiPassword;
  String currentWifiSecurity;
  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  wifiRegistered = preferences.getBool("wifi_registered", false);
  appliedVersion = readConfigVersion(0);
  currentWifiSSID = homeWifiSSID;
  currentWifiPassword = homeWifiPassword;
  currentWifiSecurity = homeWifiSecurity;
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  if (currentWifiSSID.length()) {
    requestDoc["current_wifi_ssid"] = currentWifiSSID;
    requestDoc["current_wifi_security"] = currentWifiSecurity;
    if (!wifiRegistered && currentWifiSecurity == "wpa2_psk") {
      requestDoc["current_wifi_password"] = currentWifiPassword;
    }
  }
  requestDoc["applied_config_version"] = appliedVersion;
  requestDoc["boot_id"] = deviceBootId;
  requestDoc["uptime_ms"] = millis();
  requestDoc["ip"] = WiFi.localIP().toString();
  requestDoc["mesh_gateway"] = localRole == ROLE_LEADER;

  String payload;
  serializeJson(requestDoc, payload);
  const bool ok = deviceAgentPost(payload, response) && (response["ok"] | false);
  if (ok && (response["wifi_config_registered"] | false)) {
    if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
    const bool wasRegistered = preferences.getBool("wifi_registered", false);
    const String serverStatus = response["server_config_status"] | "";
    const uint32_t serverVersion = response["server_config_version"] | 0;
    if (!wasRegistered && serverStatus == "applied" && serverVersion > 0 &&
        serverVersion >= (uint32_t)readConfigVersion(0)) {
      writeConfigVersion((int)serverVersion);
      deviceConfigVersion = serverVersion;
    }
    preferences.putBool("wifi_registered", true);
    if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  }
  return ok;
}

void applyDeviceSnapshot(JsonDocument& response, bool applyRelayStates, unsigned long pollStartedMs) {
  const String incomingBoardId = response["board_id"] | "";
  const String incomingUserId = response["user_id"] | "";

  JsonArray rows = response["devices"].as<JsonArray>();
  if (rows.isNull()) return;

  String nextIds[NUM_DEVICES] = {"", "", "", ""};
  String nextNames[NUM_DEVICES] = {"Device 1", "Device 2", "Device 3", "Device 4"};
  bool nextStates[NUM_DEVICES] = {false, false, false, false};
  String changedAt[NUM_DEVICES] = {"", "", "", ""};

  for (JsonObject row : rows) {
    const int relayIndex = row["relay_index"] | -1;
    const String id = row["id"] | "";
    if (relayIndex < 0 || relayIndex >= NUM_DEVICES || id.length() == 0) continue;
    nextIds[relayIndex] = id;
    const String name = row["name"] | "";
    nextNames[relayIndex] = name.length() ? name : "Device " + String(relayIndex + 1);
    nextStates[relayIndex] = row["is_on"] | false;
    changedAt[relayIndex] = row["last_changed"] | "";
  }

  bool foundAny = false;
  if (cloudStateMutex) xSemaphoreTake(cloudStateMutex, portMAX_DELAY);
  if (incomingBoardId.length()) boardUUID = incomingBoardId;
  if (incomingUserId.length()) boardUserUUID = incomingUserId;
  for (int i = 0; i < NUM_DEVICES; ++i) {
    deviceUUIDs[i] = nextIds[i];
    deviceNames[i] = nextNames[i];
    if (deviceUUIDs[i].length()) foundAny = true;
  }
  const bool hasBoard = boardUUID.length() > 0;
  if (cloudStateMutex) xSemaphoreGive(cloudStateMutex);

  if (!hasBoard || !foundAny) {
    cloudDevicesReady = false;
    return;
  }

  if (applyRelayStates) {
    for (int i = 0; i < NUM_DEVICES; ++i) {
      if (nextIds[i].length() == 0) continue;

      unsigned long latestCmdMs = 0;
      bool latestCmdState = false;
      bool currentRelay = false;
      if (relayMutex) xSemaphoreTake(relayMutex, portMAX_DELAY);
      latestCmdMs = relayLastCommandMs[i];
      latestCmdState = relayLastCommandState[i];
      currentRelay = isRelayOn[i];
      if (relayMutex) xSemaphoreGive(relayMutex);

      if (latestCmdMs > pollStartedMs) {
        forceImmediateCloudPoll = true;
        continue;
      }
      if (latestCmdMs > 0 && (millis() - latestCmdMs < CLOUD_COMMAND_SETTLE_GRACE_MS) &&
          nextStates[i] != latestCmdState) {
        continue;
      }

      PendingUpdate queued;
      bool updatePending = getPendingRelayUpdate(i, queued);
      if (updatePending && nextStates[i] != queued.state &&
          cloudStateSupersedesQueue(queued, changedAt[i])) {
        if (discardPendingRelayUpdate(queued)) {
          Serial.printf("Discarded obsolete queued relay state for device %d; server state is newer.\n", i);
        }
        updatePending = getPendingRelayUpdate(i, queued);
      }
      const bool targetState = updatePending ? queued.state : nextStates[i];
      if (targetState != currentRelay) {
        Serial.printf("Device-agent desired state [%d] -> %s\n", i, targetState ? "ON" : "OFF");
        setRelay(i, targetState);
      }
    }
  }
  cloudDevicesReady = true;
}

void processDeviceAgentResponse(JsonDocument& response, unsigned long pollStartedMs) {
  int failedVersion = 0;
  String failedMessage;
  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  failedVersion = preferences.getInt("failed_cfg_ver", 0);
  failedMessage = preferences.getString("failed_cfg_msg", "The ESP32 could not apply the Wi-Fi configuration.");
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);

  const int serverConfigVersion = response["server_config_version"] | 0;
  const String serverConfigStatus = response["server_config_status"] | "";
  if (failedVersion > 0 && serverConfigVersion > failedVersion) {
    if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
    preferences.remove("failed_cfg_ver");
    preferences.remove("failed_cfg_msg");
    if (preferencesMutex) xSemaphoreGive(preferencesMutex);
    failedVersion = 0;
  }
  if (failedVersion > 0 && failedVersion == serverConfigVersion) {
    reportDeviceConfigStatus(failedVersion, "failed", failedMessage);
  }

  applyDeviceSnapshot(response, true, pollStartedMs);

  JsonObject envelope = response["configuration_envelope"].as<JsonObject>();
  bool configurationEnvelopeFailed = false;
  if (!envelope.isNull()) {
    const uint32_t envelopeVersion = envelope["config_version"] | 0;
    DynamicJsonDocument decryptedConfig(1536);
    if (decryptDeviceConfigEnvelope(envelope, decryptedConfig)) {
      applyRemoteWifiConfiguration(decryptedConfig.as<JsonObject>());
    } else if (envelopeVersion > 0) {
      configurationEnvelopeFailed = true;
      reportDeviceConfigStatus(envelopeVersion, "failed",
        "The device could not authenticate/decrypt the configuration envelope. Check firmware and device credential.");
    }
  }

  int cachedConfigVersion = 0;
  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  cachedConfigVersion = readConfigVersion(0);
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);
  if (!configurationEnvelopeFailed && serverConfigVersion > 0 &&
      cachedConfigVersion == serverConfigVersion &&
      (serverConfigStatus == "pending" || serverConfigStatus == "sending" ||
       serverConfigStatus == "checking_wifi" || serverConfigStatus == "applying")) {
    reportDeviceConfigStatus(serverConfigVersion, "applied", "");
  }
}

void pollDatabase() {
  if (!hasEnoughTlsHeap(36000, 15000)) {
    static unsigned long lastHeapDeferralLog = 0;
    if (millis() - lastHeapDeferralLog >= 30000) {
      lastHeapDeferralLog = millis();
      Serial.printf("-> Cloud poll deferred: internal TLS heap too fragmented | free=%u largest_internal=%u\n",
                    ESP.getFreeHeap(),
                    static_cast<unsigned>(heap_caps_get_largest_free_block(
                      MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)));
    }
    return;
  }
  if (!isCloudConfigured()) return;

  const unsigned long pollStartedMs = millis();
  DynamicJsonDocument response(6144);
  if (requestDeviceAgentSnapshot(response)) {
    processDeviceAgentResponse(response, pollStartedMs);
  }
}

void cloudSyncTask(void* parameter) {
  (void)parameter;
  unsigned long lastNtpAttempt = 0;
  unsigned long lastCloudHeartbeat = 0;
  bool heartbeatSentOnce = false;
  unsigned long nextQueueAttempt = 0;
  unsigned long queueRetryDelay = 2000;

  if (preferencesMutex) xSemaphoreTake(preferencesMutex, portMAX_DELAY);
  if (preferences.isKey("sched_cache")) preferences.remove("sched_cache");
  if (preferencesMutex) xSemaphoreGive(preferencesMutex);

  for (;;) {
    if (!isHomeWifiConnected() || !isCloudConfigured()) {
      cloudDevicesReady = false;
      vTaskDelay(pdMS_TO_TICKS(1000));
      continue;
    }

    const time_t nowEpoch = time(nullptr);
    if (nowEpoch < MIN_VALID_EPOCH &&
        (lastNtpAttempt == 0 || millis() - lastNtpAttempt >= 30000)) {
      Serial.println("-> Cloud worker syncing time with NTP...");
      initSystemTime();
      lastNtpAttempt = millis();
    }

    if (hasBoardUUID()) {
      if ((long)(millis() - nextQueueAttempt) >= 0) {
        const bool feedbackPending = hasPendingFeedbackUpdate();
        const bool queueOk = flushOfflineQueue();
        if (queueOk || feedbackPending) {
          queueRetryDelay = feedbackPending ? FEEDBACK_RETRY_INTERVAL : 2000;
        } else {
          queueRetryDelay = min(queueRetryDelay * 2, (unsigned long)60000);
        }
        nextQueueAttempt = millis() + queueRetryDelay;
      }

      if (nowEpoch >= MIN_VALID_EPOCH &&
          (!heartbeatSentOnce || millis() - lastCloudHeartbeat >= HEARTBEAT_INTERVAL)) {
        lastCloudHeartbeat = millis();
        heartbeatSentOnce = true;
        sendHeartbeat();
      }
    }
    vTaskDelay(pdMS_TO_TICKS(250));
  }
}

void cloudPollTask(void* parameter) {
  (void)parameter;
  bool pollStatusInitialized = false;
  bool previousMqttHealthy = false;
  bool pollScheduled = false;
  unsigned long lastPollStarted = 0;

  for (;;) {
    const bool mqttHealthy = isMqttPathHealthy();
    activePollingIntervalMs = mqttHealthy ? 0 : MQTT_FALLBACK_POLL_INTERVAL;
    if (!pollStatusInitialized || mqttHealthy != previousMqttHealthy) {
      if (mqttHealthy) Serial.println("-> MQTT path healthy; fallback cloud polling paused.");
      else Serial.printf("-> MQTT path offline/fallback; cloud polling interval=%lu ms\n",
                         MQTT_FALLBACK_POLL_INTERVAL);
      pollScheduled = false;
      previousMqttHealthy = mqttHealthy;
      pollStatusInitialized = true;
    }

    // Keep an initial device-agent poll active until boardUUID/relays are linked,
    // and whenever the WSS/MQTT path is unhealthy or an explicit refresh is requested.
    if (mqttHealthy && cloudDevicesReady && !forceImmediateCloudPoll) {
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }

    if (!isHomeWifiConnected() || !isCloudConfigured() || time(nullptr) < MIN_VALID_EPOCH) {
      pollScheduled = false;
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }

    if (wssHandshakeInProgress && (millis() - wssHandshakeStartedAt < 4000)) {
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    }

    const unsigned long now = millis();
    const bool dueNow = forceImmediateCloudPoll || !pollScheduled ||
                        (now - lastPollStarted >= MQTT_FALLBACK_POLL_INTERVAL);
    if (dueNow) {
      CloudTransportGuard guard(pdMS_TO_TICKS(600));
      if (guard.acquired()) {
        if (isMqttPathHealthy() && cloudDevicesReady && !forceImmediateCloudPoll) {
          continue;
        }
        forceImmediateCloudPoll = false;
        lastPollStarted = millis();
        pollScheduled = true;
        const uint32_t pollStartMs = millis();
        const uint32_t freeBefore = ESP.getFreeHeap();
        const uint32_t largestBefore = heap_caps_get_largest_free_block(
          MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
        Serial.printf("-> Cloud poll start | free=%u largest_internal=%u\n",
                      freeBefore, largestBefore);
        pollDatabase();
        Serial.printf("-> Cloud poll finished | duration=%lu ms | free=%u largest_internal=%u\n",
                      static_cast<unsigned long>(millis() - pollStartMs),
                      ESP.getFreeHeap(),
                      static_cast<unsigned>(heap_caps_get_largest_free_block(
                        MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)));
      }
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}
