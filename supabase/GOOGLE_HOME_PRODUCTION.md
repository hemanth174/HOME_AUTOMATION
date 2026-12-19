# VikaTech Google Home production checklist

The working test integration is still a draft. Google requires Request Sync,
Report State, a completed company profile, and a passing Test Suite result
before certification review.

## OAuth URLs for Google Home Developer Console

Use the same public origin as `NEXT_PUBLIC_SITE_URL`:

- Authorization URL: `<origin>/api/google-home/oauth/authorize`
- Token URL: `<origin>/api/google-home/oauth/token`
- Client ID and client secret: the confidential Supabase OAuth client configured
  for Google Home, matching `GOOGLE_HOME_OAUTH_CLIENT_ID` and
  `GOOGLE_HOME_OAUTH_CLIENT_SECRET` in the VikaTech deployment.

For production, set `GOOGLE_HOME_OAUTH_CALLBACK_URL` to
`<origin>/api/google-home/oauth/callback`; for local development, use
`http://localhost:3000/api/google-home/oauth/callback`. Add each exact callback
URL to Supabase Auth's allowed redirect URLs. This is VikaTech's callback
endpoint; it is not Supabase's `/auth/v1/callback` provider URL. Configure the
production values in Vercel and local values in `.env.local`. Generate
`GOOGLE_HOME_OAUTH_BRIDGE_SECRET` as base64 for exactly 32 random bytes. Keep it
consistent across instances that serve the same callback URL so an OAuth flow
can finish on the instance that began it.

## HomeGraph credentials and deployment

1. In Google Cloud Console, select the GCP project that matches the Google
   Home Developer project ID `vikatech-lighting`. Enable the HomeGraph API.
2. Create a dedicated service account for HomeGraph and grant the role Google
   lists in its Request Sync / Report State setup guide. Create a JSON key and
   keep the downloaded file private.
3. Deploy the new event function:

   ```powershell
   supabase functions deploy google-home-events --project-ref ojuvphlkzbxwjhqzexbt --no-verify-jwt
   ```

4. In Supabase Dashboard > Edge Functions > Secrets, set:
   - `GOOGLE_HOMEGRAPH_SERVICE_ACCOUNT_JSON` to the complete JSON key file.
   - `GOOGLE_HOMEGRAPH_WEBHOOK_SECRET` to a strong random value.
   - Keep the built-in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` available.
5. Run `supabase/google_homegraph.sql` in the Supabase SQL Editor. It creates
   private link-state and board-presence tables, sends Request Sync for device
   add/remove/rename/trash/restore, and reports relay plus online/offline state
   changes only while the user's Google Home account is linked. It also
   enables `pg_cron` and schedules a one-minute presence check; unlinking marks
   the account inactive so queued events are skipped. The existing MQTT trigger
   remains in place.
6. Store the same webhook secret in Supabase Vault:

   ```sql
   select vault.create_secret(
     'PASTE_THE_SAME_RANDOM_VALUE_HERE',
     'google_homegraph_webhook_secret',
     'HMAC key for the VikaTech Google HomeGraph event function'
   );
   ```

7. Set `GOOGLE_HOMEGRAPH_ENABLED=true` for the `smarthome` Edge Function, then
   redeploy it so SYNC advertises `willReportState: true`:

   ```powershell
   supabase functions deploy smarthome --project-ref ojuvphlkzbxwjhqzexbt --no-verify-jwt
   ```

Never commit the service-account JSON or webhook secret to Git. Rotate and
remove the service-account key if it is exposed.

## Google certification

1. Complete the Company profile in Google Home Developer Console. Google
   requires company name, website, a 192 x 192 PNG/JPG logo, privacy policy,
   headquarters address, and developer, marketing, and business contacts.
2. Confirm the privacy policy describes Google Home account linking and the
   device identifiers, names, and on/off states shared with Google.
3. Run the integration Test Suite and fix failures. Save the results ID.
4. Submit the test results and verification details under Cloud-to-cloud >
   Certify. Google requires an OAuth screenshot, a test account, and a product
   link showing the branded hardware. Google launches after policy, company
   profile, and certification approval.
