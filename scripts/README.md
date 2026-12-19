# Maintenance scripts

## Feature announcements

Run `npm run announce-feature -- --title "..." --message "..." [--url "/path"]`.
Before the first announcement, apply
[`../supabase/feature_announcements.sql`](../supabase/feature_announcements.sql)
to the application Supabase project. The command requires the server-only
Supabase service key and SMTP settings; keep those values in an ignored local
environment file or the deployment provider's secret store.

## Product guide PDF

`generate-product-guide.py` renders the curated product corpus at
`src/lib/vikatech-product-guide.json` to `public/vikatech-product-guide.pdf`.
Install its Python dependency and run it from the repository root:

```bash
python -m pip install -r scripts/requirements.txt
python scripts/generate-product-guide.py
```
