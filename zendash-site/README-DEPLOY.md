# ZenDash site (git auto-deploy)
Vercel project root directory: zendash-site, Framework: Other.
Future update: edit index.html/data.json/sw.js here, push to main via github push-files, Vercel auto-deploys. No drag-drop.
PNG logos/icons are binary and cannot go through push-files (UTF-8 only); Logos/icons are embedded as base64 data URIs in index.html/manifest.json (old deployment URLs are SSO-protected, so redirects would break).
Excluded on purpose: *.sql, update-zendash.py, __pycache__ (tooling/secrets stay local).
Live data source is Supabase (anon key in index.html, public by design); data.json is fallback only.
