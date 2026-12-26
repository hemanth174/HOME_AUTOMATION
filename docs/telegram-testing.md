# Telegram device control through n8n

Each user connects their own private Telegram chat to their own VikaTech account.

```
Telegram -> n8n -> /api/telegram/webhook?reply=n8n -> Supabase devices.is_on -> MQTT -> ESP32
Telegram <- n8n <- reply text
```

n8n never touches Supabase or MQTT. The app finds the device, saves the state and writes the activity log. The existing `devices_mqtt_dispatch` trigger sends the command to the board.

## How users connect

1. The user presses Start. A chat that is not connected only gets instructions.
2. They log in on the website, open Settings > Telegram and press Connect Telegram.
3. They press Open Telegram and Start, or send the 10-character code to the bot. A code works once, for 10 minutes.

Only an approved account on an approved device can create a code. `/disconnect` or Settings > Telegram removes a chat. One account can connect 5 chats. Groups are ignored.

Run `supabase/telegram_links.sql` once before deploying. In n8n, remove "Restrict to Chat IDs" from the Telegram Trigger, or new users never reach the app.

## Gemini assistant

Messages that are not an exact command go to Gemini, which returns a small JSON plan. The server checks every device ID, time and day, then does the work and writes the confirmation. Gemini never writes to the database.

- It can answer questions about devices, boards, schedules, alarms, presets and recent activity.
- It can switch devices, set one-time alarms and create weekly schedules.
- It cannot delete or edit anything, or report energy use.
- Unrelated questions and attempts to change its rules get one fixed reply. Nothing is switched.
- It keeps the last few messages for up to 10 minutes. This memory can be lost when the server restarts.
- Device names, states, timers, presets and the last 40 activity entries are sent to the AI provider with each such message.

Set `GEMINI_API_KEY` (Google AI Studio) on the server. If it is missing, `OPENROUTER_API_KEY` is used and needs credits. `TELEGRAM_AI_MODEL` is optional. If the AI is down, exact commands still work.

## Exact commands (no AI)

| Message | Result |
| --- | --- |
| `/devices` or `/status` | Lists devices, their set state and offline boards |
| `/on Bedroom Light`, `turn on Bedroom Light` | Turns one device on |
| `/off Bedroom Light`, `turn Bedroom Light off` | Turns one device off |
| `/on all`, `/off all` | Switches every device, including fans |
| `/help` | Shows the commands |

If two devices share a name, use `<board name> <device name>`. Commands older than two minutes are not run.

## Setup

1. Set these on the server (Vercel > Settings > Environment Variables), then redeploy. Never use a `NEXT_PUBLIC_` prefix.
   - `TELEGRAM_WEBHOOK_SECRET`: 32 or more letters and digits, no spaces.
   - `TELEGRAM_ALLOWED_CHAT_ID` and `TELEGRAM_TEST_USER_ID` (optional): one test chat that works without connecting.
   - `TELEGRAM_AI_DAILY_LIMIT` (optional): assistant messages per account per day. Default 30.
   - `SUPABASE_SERVICE_ROLE_KEY`: already used by the app.
2. In n8n, import `docs/n8n-telegram-light-control.json`.
3. In **Telegram Trigger**, add a Telegram credential with the BotFather token. Choose the same credential in **Send Reply** and **Send Error**.
4. In **Send Command to VikaTech**, add a Header Auth credential. Name: `X-Telegram-Bot-Api-Secret-Token`. Value: the same `TELEGRAM_WEBHOOK_SECRET`.
5. Publish (activate) the workflow and send `/devices` to the bot.

Telegram allows one webhook per bot. Pressing "Test" in n8n moves the bot to the test URL; publish the workflow again afterwards. n8n must have a public HTTPS address.

## Without n8n

Telegram can call the app directly. Also set `TELEGRAM_BOT_TOKEN` on the server, then register the webhook. Do not do this while the n8n workflow is active.

```powershell
$body = @{ url = 'https://<your-domain>/api/telegram/webhook'; secret_token = $env:TELEGRAM_WEBHOOK_SECRET; allowed_updates = @('message') } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$($env:TELEGRAM_BOT_TOKEN)/setWebhook" -ContentType 'application/json' -Body $body
```
