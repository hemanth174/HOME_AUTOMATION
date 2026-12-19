/*
 * VikaTech local Wi-Fi remote
 *
 * Assumed hardware: ESP32-C3 SuperMini, 0.96-inch SSD1306 I2C OLED, six
 * momentary buttons. The pin map is configurable below.
 *
 * This remote joins the VikaTech mesh leader's WPA2 SoftAP and talks to its
 * existing local HTTP API. It does not use the Internet or cloud services.
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

// Replace these with the mesh network values provisioned for this installation.
// Keep the password private; do not commit customer credentials to the repository.
const char* REMOTE_WIFI_SSID = "REPLACE_WITH_VIKATECH_MESH_SSID";
const char* REMOTE_WIFI_PASSWORD = "REPLACE_WITH_VIKATECH_MESH_PASSWORD";

// The VikaTech leader currently serves its local API at this fixed SoftAP IP.
const char* LEADER_IP = "192.168.4.1";
constexpr uint8_t CHANNELS_PER_BOARD = 4;
constexpr uint8_t MAX_BOARDS = 9;  // Leader plus up to eight mesh members.

// ESP32-C3 SuperMini pin map. Buttons connect their GPIO to GND when pressed.
// Avoid GPIO 2, 8, and 9 here because they are boot-strapping pins on the C3.
constexpr uint8_t BUTTON_PREVIOUS_PIN = 0;
constexpr uint8_t BUTTON_NEXT_PIN = 1;
constexpr uint8_t BUTTON_CHANNEL_PINS[CHANNELS_PER_BOARD] = {3, 4, 5, 6};
constexpr uint8_t OLED_SDA_PIN = 7;
constexpr uint8_t OLED_SCL_PIN = 10;
constexpr uint8_t OLED_ADDRESS = 0x3C;

// This is an approximate near-range lock. Calibrate it at the installation;
// RSSI varies with walls, antenna orientation, interference, and the remote.
constexpr int MIN_COMMAND_RSSI_DBM = -76;

constexpr uint32_t BUTTON_DEBOUNCE_MS = 35;
constexpr uint32_t WIFI_RETRY_MS = 7000;
constexpr uint32_t STATUS_REFRESH_MS = 4000;
constexpr uint32_t HTTP_TIMEOUT_MS = 1500;

Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool displayReady = false;

struct DebouncedButton {
  uint8_t pin;
  bool rawState;
  bool stableState;
  uint32_t changedAt;
};

DebouncedButton previousButton{BUTTON_PREVIOUS_PIN, HIGH, HIGH, 0};
DebouncedButton nextButton{BUTTON_NEXT_PIN, HIGH, HIGH, 0};
DebouncedButton channelButtons[CHANNELS_PER_BOARD] = {
  {BUTTON_CHANNEL_PINS[0], HIGH, HIGH, 0},
  {BUTTON_CHANNEL_PINS[1], HIGH, HIGH, 0},
  {BUTTON_CHANNEL_PINS[2], HIGH, HIGH, 0},
  {BUTTON_CHANNEL_PINS[3], HIGH, HIGH, 0}
};

String boardIds[MAX_BOARDS];
uint8_t boardCount = 0;
uint8_t selectedBoard = 0;
bool channelKnown[CHANNELS_PER_BOARD] = {false, false, false, false};
bool channelOn[CHANNELS_PER_BOARD] = {false, false, false, false};
String notice = "A-D toggle  < > board";
uint32_t noticeUntil = 0;
uint32_t lastWifiBegin = 0;
uint32_t lastStatusRefresh = 0;

void setNotice(const String& message, uint32_t durationMs = 2200) {
  notice = message;
  noticeUntil = millis() + durationMs;
}

void renderDisplay() {
  if (!displayReady) return;

  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.print("VikaTech Remote");

  display.setCursor(0, 10);
  if (WiFi.status() == WL_CONNECTED) {
    display.print("Wi-Fi ");
    display.print(WiFi.RSSI());
    display.print("dBm  ");
    if (boardCount > 0) {
      display.print(selectedBoard + 1);
      display.print('/');
      display.print(boardCount);
    } else {
      display.print("searching");
    }
  } else {
    display.print("Connecting to home mesh");
  }

  display.setCursor(0, 20);
  if (boardCount > 0 && selectedBoard < boardCount) {
    String id = boardIds[selectedBoard];
    if (id.length() > 20) id = id.substring(0, 20);
    display.print("Board: ");
    display.print(id);
  } else {
    display.print("Board: unavailable");
  }

  display.setCursor(0, 32);
  display.print("A: ");
  display.print(channelKnown[0] ? (channelOn[0] ? "ON" : "OFF") : "--");
  display.print("     B: ");
  display.print(channelKnown[1] ? (channelOn[1] ? "ON" : "OFF") : "--");

  display.setCursor(0, 42);
  display.print("C: ");
  display.print(channelKnown[2] ? (channelOn[2] ? "ON" : "OFF") : "--");
  display.print("     D: ");
  display.print(channelKnown[3] ? (channelOn[3] ? "ON" : "OFF") : "--");

  display.setCursor(0, 55);
  if (noticeUntil != 0 && static_cast<int32_t>(noticeUntil - millis()) > 0) {
    display.print(notice.substring(0, 21));
  } else if (WiFi.status() == WL_CONNECTED && WiFi.RSSI() < MIN_COMMAND_RSSI_DBM) {
    display.print("Move closer to control");
  } else {
    display.print("A-D toggle  < > board");
  }
  display.display();
}

void beginButton(DebouncedButton& button) {
  pinMode(button.pin, INPUT_PULLUP);
  button.rawState = digitalRead(button.pin);
  button.stableState = button.rawState;
  button.changedAt = millis();
}

bool pressed(DebouncedButton& button) {
  const uint32_t now = millis();
  const bool reading = digitalRead(button.pin);
  if (reading != button.rawState) {
    button.rawState = reading;
    button.changedAt = now;
  }
  if ((now - button.changedAt) < BUTTON_DEBOUNCE_MS || reading == button.stableState) {
    return false;
  }
  button.stableState = reading;
  return button.stableState == LOW;
}

bool getJson(const String& path, DynamicJsonDocument& document) {
  if (WiFi.status() != WL_CONNECTED) return false;
  HTTPClient http;
  const String url = String("http://") + LEADER_IP + path;
  if (!http.begin(url)) return false;
  http.setConnectTimeout(900);
  http.setTimeout(HTTP_TIMEOUT_MS);
  const int code = http.GET();
  bool ok = false;
  if (code == HTTP_CODE_OK) {
    ok = !deserializeJson(document, http.getStream());
  }
  http.end();
  return ok;
}

bool safeNodeId(const String& nodeId) {
  if (nodeId.length() == 0 || nodeId.length() > 48) return false;
  for (size_t i = 0; i < nodeId.length(); ++i) {
    const char c = nodeId[i];
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
          (c >= '0' && c <= '9') || c == '_' || c == '-')) return false;
  }
  return true;
}

bool refreshBoards() {
  DynamicJsonDocument document(2048);
  if (!getJson("/api/mesh/nodes", document) || !document.is<JsonArray>()) return false;

  String oldSelection;
  if (boardCount > 0 && selectedBoard < boardCount) oldSelection = boardIds[selectedBoard];

  String nextIds[MAX_BOARDS];
  uint8_t nextCount = 0;
  JsonArray nodes = document.as<JsonArray>();
  for (JsonObject node : nodes) {
    String id = node["nodeId"] | "";
    if (!safeNodeId(id)) continue;
    bool duplicate = false;
    for (uint8_t i = 0; i < nextCount; ++i) duplicate = duplicate || nextIds[i] == id;
    if (!duplicate && nextCount < MAX_BOARDS) nextIds[nextCount++] = id;
  }
  if (nextCount == 0) return false;

  boardCount = nextCount;
  selectedBoard = 0;
  for (uint8_t i = 0; i < boardCount; ++i) {
    boardIds[i] = nextIds[i];
    if (boardIds[i] == oldSelection) selectedBoard = i;
  }
  return true;
}

bool refreshChannelStates() {
  if (boardCount == 0 || selectedBoard >= boardCount) return false;
  DynamicJsonDocument document(4096);
  if (!getJson("/api/devices", document) || !document.is<JsonArray>()) return false;

  for (uint8_t i = 0; i < CHANNELS_PER_BOARD; ++i) channelKnown[i] = false;
  JsonArray devices = document.as<JsonArray>();
  const String selectedId = boardIds[selectedBoard];
  for (JsonObject device : devices) {
    String nodeId = device["node_id"] | "";
    const int relayIndex = device["relay_index"] | -1;
    if (nodeId != selectedId || relayIndex < 0 || relayIndex >= CHANNELS_PER_BOARD ||
        !device["is_on"].is<bool>()) continue;
    channelOn[relayIndex] = device["is_on"].as<bool>();
    channelKnown[relayIndex] = true;
  }
  return true;
}

bool commandWithinRange() {
  if (WiFi.status() != WL_CONNECTED) {
    setNotice("Wi-Fi disconnected");
    return false;
  }
  if (WiFi.RSSI() < MIN_COMMAND_RSSI_DBM) {
    setNotice("Move closer to control");
    return false;
  }
  return true;
}

bool setChannelState(uint8_t channel, bool targetState) {
  if (!commandWithinRange() || boardCount == 0 || selectedBoard >= boardCount ||
      channel >= CHANNELS_PER_BOARD) return false;
  const String nodeId = boardIds[selectedBoard];
  if (!safeNodeId(nodeId)) return false;

  HTTPClient http;
  const String path = "/api/node/" + nodeId + "/device/" + String(channel) + "/state";
  const String url = String("http://") + LEADER_IP + path;
  if (!http.begin(url)) return false;
  http.addHeader("Content-Type", "application/json");
  http.setConnectTimeout(900);
  http.setTimeout(HTTP_TIMEOUT_MS);
  const String body = String("{\"state\":") + (targetState ? "true}" : "false}");
  const int code = http.POST(body);
  http.end();
  if (code != HTTP_CODE_OK) {
    setNotice("Command failed: " + String(code));
    return false;
  }

  channelOn[channel] = targetState;
  channelKnown[channel] = true;
  Serial.printf("Remote set %s channel %u to %s\n", nodeId.c_str(), channel,
                targetState ? "ON" : "OFF");
  setNotice(String("Channel ") + char('A' + channel) +
            (targetState ? " turned ON" : " turned OFF"));
  return true;
}

void selectBoard(int direction) {
  if (boardCount == 0) {
    setNotice("No boards found");
    return;
  }
  if (direction < 0) selectedBoard = (selectedBoard == 0) ? boardCount - 1 : selectedBoard - 1;
  else selectedBoard = (selectedBoard + 1) % boardCount;
  refreshChannelStates();
  setNotice(String("Board ") + String(selectedBoard + 1) + " of " + String(boardCount));
  Serial.printf("Selected board %u/%u: %s\n", selectedBoard + 1, boardCount,
                boardIds[selectedBoard].c_str());
}

void toggleChannel(uint8_t channel) {
  if (!commandWithinRange()) return;
  if (!refreshChannelStates() || !channelKnown[channel]) {
    setNotice("State unavailable; try again");
    return;
  }
  setChannelState(channel, !channelOn[channel]);
  refreshChannelStates();
}

void maintainWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  const uint32_t now = millis();
  if (now - lastWifiBegin < WIFI_RETRY_MS) return;
  lastWifiBegin = now;
  Serial.println("Connecting to VikaTech mesh AP...");
  WiFi.disconnect(false, false);
  WiFi.begin(REMOTE_WIFI_SSID, REMOTE_WIFI_PASSWORD);
}

void setup() {
  Serial.begin(115200);
  delay(100);

  beginButton(previousButton);
  beginButton(nextButton);
  for (uint8_t i = 0; i < CHANNELS_PER_BOARD; ++i) beginButton(channelButtons[i]);

  Wire.begin(OLED_SDA_PIN, OLED_SCL_PIN);
  displayReady = display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDRESS);
  if (!displayReady) Serial.println("SSD1306 not found; continuing with Serial feedback.");

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(REMOTE_WIFI_SSID, REMOTE_WIFI_PASSWORD);
  lastWifiBegin = millis();
  renderDisplay();
}

void loop() {
  maintainWiFi();
  const uint32_t now = millis();

  if (WiFi.status() == WL_CONNECTED && now - lastStatusRefresh >= STATUS_REFRESH_MS) {
    lastStatusRefresh = now;
    if (refreshBoards()) {
      refreshChannelStates();
    } else {
      setNotice("Leader not reachable");
    }
    renderDisplay();
  }

  if (pressed(previousButton)) {
    selectBoard(-1);
    renderDisplay();
  }
  if (pressed(nextButton)) {
    selectBoard(1);
    renderDisplay();
  }
  for (uint8_t i = 0; i < CHANNELS_PER_BOARD; ++i) {
    if (pressed(channelButtons[i])) {
      toggleChannel(i);
      renderDisplay();
    }
  }

  delay(4);
}
