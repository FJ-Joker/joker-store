# Joker store

Node 22 + Express running on Cloudflare Workers (nodejs_compat). Data in Turso (libSQL over HTTP). Static assets from /public.
Views are precompiled by `npm run build-views` (output lib/views.gen.js is committed; run it after editing views/*.ejs).
Passwords: PBKDF2-SHA256, 100k iterations (Workers limit), via lib/passwords.js.

Secrets (Cloudflare Worker settings, never in code): TURSO_URL, TURSO_TOKEN, SESSION_SECRET (32+ random chars),
ADMIN_EMAIL, ADMIN_PASSWORD (12+ chars; creates the admin on first run if none exists).
Payment numbers and the WhatsApp number are edited in Admin > Settings.
Local dev: put the secrets in .dev.vars (git-ignored) and run `npx wrangler dev`.
