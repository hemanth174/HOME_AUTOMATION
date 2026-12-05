# VikaTech Android app

This is a separate Capacitor Android project. It does not replace or modify the
main Next.js website. The Android shell opens the deployed VikaTech web app so
the existing Supabase login, device approval flow, MQTT controls, and backend
API routes remain in one place.

## First setup

From this `mobile` directory:

```powershell
npm install
npx cap add android
New-Item -ItemType Directory .\resources -Force | Out-Null
Copy-Item ..\public\icon-rounded-512.png .\resources\icon.png -Force
Copy-Item ..\public\icon-rounded-512.png .\www\icon-rounded-512.png -Force
npm run assets
```

The Android project is generated once by `npx cap add android`. It is then
updated with `npm run sync`. The assets command applies the VikaTech logo to
the launcher and splash screen.

## Build a debug APK

```powershell
npm run build:debug
```

The APK is written to:

```text
android\app\build\outputs\apk\debug\app-debug.apk
```

The build script automatically uses Android Studio's bundled Java and the
standard Android SDK path on Windows.

## Open in Android Studio

```powershell
npm run open
```

The production URL is configured in `capacitor.config.ts`. Changing that URL
does not change the website source; it only changes which deployed VikaTech
site the Android shell opens.

## Google and GitHub sign-in

The Android shell returns OAuth to the app through this deep link:

```text
com.vikatech.smarthome://login-callback
```

Add that exact value to Supabase Dashboard → Authentication → URL Configuration
→ Redirect URLs. Google and GitHub still use the normal Supabase provider
callback, but the final session is exchanged inside the VikaTech app instead of
being left in Chrome.

The provider page may still open in Chrome or an Android Custom Tab because
Google and GitHub do not allow embedded password pages. After approval, Android
returns automatically to VikaTech and the signed-in page continues in the app.

The Android shell uses immersive fullscreen mode, so the phone status and
navigation bars do not cover the VikaTech content. Swipe from the screen edge
to temporarily reveal system bars when needed.
