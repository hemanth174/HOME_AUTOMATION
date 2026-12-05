# VikaTech Windows desktop app

This folder is an isolated Electron shell for the existing VikaTech website.
It does not change the Next.js application, its root `package.json`, the APIs,
Supabase configuration, MQTT controller, or ESP32 firmware.

## Run the deployed website

```powershell
cd .\desktop
npm.cmd install
npm.cmd start
```

The default URL is:

```text
https://home-automation-mauve-one.vercel.app/
```

## Run against local Next.js development

Start the existing website in another terminal, then run:

```powershell
$env:VIKATECH_URL = 'http://localhost:3000'
npm.cmd start
```

## Build the Windows installer

```powershell
cd .\desktop
npm.cmd install
npm.cmd run build:installer
```

The installer is written to `desktop\release\VikaTech-Setup-1.0.12.exe`.

## Taskbar options and updates

Right-click the VikaTech taskbar icon to use **Open VikaTech**, **Check for
updates**, **About VikaTech**, **Restart VikaTech**, or **Quit VikaTech**. A
VikaTech icon is also available in the Windows notification area with the same
actions.

The app checks the latest GitHub Release after startup and every six hours. If a
new release is available, Windows shows a VikaTech update notification with the
release name and version; clicking it opens the installer download.

If the repository has no published release yet, the update check reports that
clearly instead of showing a service error.

To publish an update, create a GitHub Release in `hemanth174/HOME_AUTOMATION`
with a tag such as `v1.0.4` and attach the matching installer named
`VikaTech-Setup-1.0.4.exe`. For another update service, set
`VIKATECH_UPDATE_URL` to its HTTPS JSON endpoint before starting the app.

## Optional kiosk mode

Kiosk mode removes the normal window frame and opens full-screen. Use it only
on a dedicated VikaTech computer because it is intentionally harder to exit.

```powershell
npm.cmd run start:kiosk
```

The kiosk exit shortcut is `Ctrl+Shift+Q`, followed by the confirmation dialog.
The normal app mode is recommended while testing.

## Security boundary

The desktop shell has no Node.js access in the website renderer, blocks embedded
Electron webviews, blocks developer-tools shortcuts, and limits in-app
navigation to VikaTech, the configured development host, authentication hosts,
and Supabase hosts needed by the login flow. Credentials remain in the website
backend and are not packaged into this app.

The MQTT PowerShell controller remains a separate Windows background task. The
desktop app only provides the VikaTech interface that sends the existing
database-backed control requests.
