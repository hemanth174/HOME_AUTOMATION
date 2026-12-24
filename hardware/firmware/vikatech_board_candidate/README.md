# VikaTech board firmware 2.1.0 (candidate)

This is a candidate update of the root `esp32.cpp`. No feature was removed, and
relay pins, Wi-Fi roles, mesh, WSS and the Admin Panel placeholders are the same.

**Status:** compiled with Arduino-ESP32 3.3.12, ArduinoJson 6.21.5 and WebSockets
2.7.0 (the versions CI uses). It fits the default partition at 95%. The new path
matching was tested on a computer. **It has not been run on an ESP32 or a relay.**

## Changes

| Change | Why |
| --- | --- |
| Commands for a follower board now reach it through the leader | The old route compared the pattern as plain text, so `/api/node/{board}/device/{n}/state` always returned 404. The handheld remote uses this route for every command. |
| Only approved websites can use the local API from a browser | The old firmware accepted commands from any web page open on the same network. |
| `/api/devices` sizes its reply to the boards present | The fixed 4 KB buffer dropped devices with about seven or more followers. |
| The saved Wi-Fi configuration version uses one storage type | Mixed types could make a saved version read back as 0. |
| `/api/status` reports `firmwareVersion` | You can see which build a board runs. |

If the website moves to another domain, add it to `ALLOWED_WEB_ORIGINS` before flashing.

## Bench test before using it

Disconnect mains loads first. Use one leader and one follower board.

1. Flash both boards with credentials from Admin > Hardware.
2. Switch each relay from the website, then from `/local` on the board's Wi-Fi.
3. Switch the follower's relays from `/local` and from the handheld remote.
4. Use All On and All Off. Operate each wall switch and check the reported state.
5. Turn off the router. Check local control, then turn it on and check that states sync.
6. Stop the MQTT server. Check that cloud commands still arrive within about 10 seconds.
7. Change Wi-Fi from the Admin Panel, once correctly and once with a wrong password.
8. Restart the board and check that every relay starts OFF.

When every step passes, copy the `.ino` contents over the root `esp32.cpp`. The
Admin Panel generates customer firmware from that file.
