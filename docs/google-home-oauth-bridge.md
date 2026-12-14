# Google Home OAuth bridge

Google Home's account-linking authorization request does not include PKCE, while the
Supabase OAuth server requires PKCE. These three server routes adapt the flow while
keeping Supabase Auth as the user, consent, authorization-code, and token provider.
The bridge does not create users, store passwords, or replace the existing Supabase
login/consent page.

## Vercel environment variables

Set these in the Vercel project's **Production** environment, then redeploy:

- `GOOGLE_HOME_OAUTH_CLIENT_ID`: the confidential Supabase OAuth app client ID
  already entered in Google Home.
- `GOOGLE_HOME_OAUTH_CLIENT_SECRET`: the same OAuth app secret configured in
  Supabase and Google Home. Store it in Vercel's environment settings; do not commit it.
- If you no longer have the existing client secret, rotate it in the existing OAuth
  app and update the same new value in Google Home and Vercel before testing.
- `GOOGLE_HOME_OAUTH_BRIDGE_SECRET`: generate a separate 32-byte key with
  `openssl rand -base64 32`. This encrypts short-lived state and authorization codes.
- `GOOGLE_HOME_OAUTH_CALLBACK_URL`: `https://home-automation-mauve-one.vercel.app/api/google-home/oauth/callback`
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or the server-only
  equivalents `SUPABASE_URL` and `SUPABASE_ANON_KEY`) for the existing Supabase project.

The optional `GOOGLE_HOME_OAUTH_REDIRECT_URIS` variable overrides the allowlist. By
default, only these exact Google callbacks are accepted:

- `https://oauth-redirect-sandbox.googleusercontent.com/r/vikatech-lighting`
- `https://oauth-redirect.googleusercontent.com/r/vikatech-lighting`

## Supabase OAuth app

In **Authentication → OAuth Server → OAuth Apps**, open the existing Google Home app
and add the callback URL above to its allowed Redirect URLs. Keep the existing Google
callback URLs too. Keep the OAuth Server's Site URL as
`https://home-automation-mauve-one.vercel.app` and Authorization Path as
`/oauth-consent/index.html`.

## Google Home Developer Console

For the existing VikaTech Cloud-to-cloud integration, set:

- Authorization URL: `https://home-automation-mauve-one.vercel.app/api/google-home/oauth/authorize`
- Token URL: `https://home-automation-mauve-one.vercel.app/api/google-home/oauth/token`
- Client ID and client secret: keep the existing Supabase OAuth app credentials.
- “Transmit client credentials using HTTP Basic”: leave unchecked (the bridge also
  supports Basic if this is enabled later).
- Fulfillment URL: keep `https://ojuvphlkzbxwjhqzexbt.supabase.co/functions/v1/smarthome`.

The fulfillment function remains deployed with JWT verification disabled for the
legacy Supabase JWT check; it validates the Supabase-issued user access token itself.

## Routes and checks

- `GET /api/google-home/oauth/authorize` validates Google's client and callback,
  creates PKCE, then forwards the request to Supabase.
- `GET /api/google-home/oauth/callback` receives Supabase's authorization code and
  returns a short-lived encrypted code to Google's callback.
- `POST /api/google-home/oauth/token` authenticates Google's client and exchanges the
  code (or refresh token) with Supabase. Supabase-issued bearer tokens continue to be
  validated by `supabase/functions/smarthome/index.ts`.

Authorization state expires after 15 minutes; the wrapped code expires after 5
minutes. The Supabase authorization code remains single-use. Responses are marked
`no-store`, secrets/tokens are not logged, and redirect URIs are checked against an
exact allowlist.
