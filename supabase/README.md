# Supabase files

This directory contains the VikaTech Edge Functions and standalone SQL setup
scripts. The root-level `.sql` files are **not** an ordered Supabase migration
history, so do not bulk-run them or expect `supabase db push` to apply them.
Follow the deployment guide for the feature you are configuring. The SQL paths
are kept stable because the guides refer to them directly.

## Deployment guides

- [`admin_staff_support.md`](admin_staff_support.md) — admin roles, feature
  permissions, and support tickets.
- [`device_management.md`](device_management.md) — authenticated board
  management and the `device-agent` function.
- [`analytics_email_reports.md`](analytics_email_reports.md) — scheduled
  analytics email reports.
- [`GOOGLE_HOME_PRODUCTION.md`](GOOGLE_HOME_PRODUCTION.md) — Google Home
  integration setup.
- [`server_automation.md`](server_automation.md) — scheduled device
  automation.
- [`ESP32_FEATURE_ACCEPTANCE_TESTS.md`](ESP32_FEATURE_ACCEPTANCE_TESTS.md) —
  ESP32 feature acceptance checklist.

## SQL catalogue

| Area | Scripts |
| --- | --- |
| Admin and support | `admin_staff_support.sql`, `admin_feature_permissions.sql`, `admin_meeting_realtime.sql`, `approve_initial_sub_admin.sql`, `support_ticket_lifecycle.sql`, `user_trash.sql` |
| Device and ESP32 | `device_management.sql`, `esp32_management.sql`, `board_presence_server_time.sql`, `device_power_notifications.sql`, `esp32_automation_fallback.sql` |
| MQTT and schedules | `mqtt_server_control.sql`, `mqtt_dispatch.sql`, `schedules_one_time.sql` |
| App data and reports | `app_settings.sql`, `app_feedback.sql`, `feature_announcements.sql`, `analytics_email_reports.sql`, `activity_log_retention.sql` (14-day logs with emailed PDF), `live_updates.sql` (live changes on every screen), `analytics_runtime_case_fix.sql` |
| Integrations | `google_homegraph.sql`, `vikatech_meetings_release.sql` |
| Checks and tuning | `security_audit_checks.sql` (read-only), `performance_indexes.sql` (optional) |

`analytics_runtime_case_fix.sql` is a targeted repair script. Apply it only
when its documented runtime issue is present. Apply `approve_initial_sub_admin.sql`
only as described in the admin setup guide.

## Edge Functions

Deployable functions live under [`functions/`](functions/). Shared function
code is in [`functions/_shared/`](functions/_shared/).
