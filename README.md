# Joker store

Node 22 + Express + SQLite. Run locally: `npm ci && ADMIN_EMAIL=you@x.com ADMIN_PASSWORD='...12+ chars' node boot.js`.

Free hosting without a card: Render free web service (ephemeral disk) + Turso free database for durability.
Set TURSO_URL, TURSO_TOKEN, SNAPSHOT_KEY (encrypts snapshots), ADMIN_EMAIL, ADMIN_PASSWORD (first boot only creates the admin if none exists; remove it afterwards).
Keep the service awake with a free uptime pinger hitting /healthz every 5 minutes.
All numbers (Vodafone Cash, InstaPay, WhatsApp) are edited in Admin > Settings.
