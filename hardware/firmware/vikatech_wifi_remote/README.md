# VikaTech Wi-Fi Remote

This handheld remote joins the VikaTech mesh leader's local WPA2 access point. It reads the leader's board/device state and sends an explicit ON/OFF state to a selected board. It does not use the Internet or cloud services.

## Assumed hardware

- ESP32-C3 SuperMini
- 0.96-inch SSD1306 I2C OLED, address `0x3C`
- Six momentary push buttons

The GPIO assignments are at the top of `vikatech_wifi_remote.ino`. If the remote uses another ESP32 model, check that model's pinout and change the constants before wiring.

| Function | ESP32-C3 GPIO | Wiring |
| --- | ---: | --- |
| Previous board | 0 | Button between GPIO and GND |
| Next board | 1 | Button between GPIO and GND |
| Channel A | 3 | Button between GPIO and GND |
| Channel B | 4 | Button between GPIO and GND |
| Channel C | 5 | Button between GPIO and GND |
| Channel D | 6 | Button between GPIO and GND |
| OLED SDA | 7 | OLED SDA |
| OLED SCL | 10 | OLED SCL |
| OLED power | 3V3 | OLED VCC |
| Common ground | GND | OLED GND and one side of every button |

The sketch uses internal pull-ups; each button's other leg goes to ground. Do not connect an ESP32 GPIO to 5 V.

## Configure and flash

1. In `vikatech_wifi_remote.ino`, set `REMOTE_WIFI_SSID` and `REMOTE_WIFI_PASSWORD` to the `MESH_SSID` and `MESH_PASS` used by the installed VikaTech boards. Keep these installation credentials private.
2. Install the Arduino libraries **ArduinoJson**, **Adafruit GFX Library**, and **Adafruit SSD1306**.
3. In Arduino IDE, select an ESP32-C3 board profile matching the remote, choose its USB port, and flash the sketch.
4. The leader board must run the current `esp32.cpp` firmware. Its local mesh address is `192.168.4.1`.

Press **Previous/Next** to select an active board. The display shows the selected board identifier and four current channel states. Press **A-D** to toggle the corresponding channel. The leader forwards a command to follower boards.

## Near-range behavior

The remote sends commands only when the leader's signal is at least `MIN_COMMAND_RSSI_DBM` (initially `-76 dBm`). Calibrate this value at the intended site. RSSI is only an approximate proximity check: walls, antenna orientation, interference, and Wi-Fi repeaters can change the usable distance, so it cannot enforce a precise 50-60 metre boundary. Outside the leader AP's radio coverage, the remote has no network path to the devices.

The existing local API uses the mesh Wi-Fi password as its access gate. Anyone who knows that password and is within the AP's coverage can reach its local control API; use a unique strong password for each installation and do not share the downloaded firmware or remote.
