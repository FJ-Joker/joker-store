# Joker store

Node 22 + Express, served as a Netlify Function. Data in Turso (libSQL over HTTP). Static assets from /public.

Env vars (Netlify site settings, never in code): TURSO_URL, TURSO_TOKEN, SESSION_SECRET (32+ random chars),
ADMIN_EMAIL, ADMIN_PASSWORD (12+ chars; only creates the admin on first run if none exists).
Payment numbers and the WhatsApp number are edited in Admin > Settings.
