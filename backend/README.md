# Backend

API and database for the Bread & Salt site. The same route handlers run in two places:

- **Vercel** (production): each file in `/api` is a serverless function that loads a handler from `backend/routes/`.
- **Local**: `backend/server.js` (Express) serves `frontend/` and mounts the same handlers.

The database is any hosted Postgres: Supabase (Transaction pooler URL, port 6543) or Neon (pooled URL). Tables are in `db/schema.sql`; `db/setup.js` creates them and seeds the menu and restaurant info from `data/`.

## Environment variables

See `.env.example` at the repo root. Never commit real values.

| Name | Used for |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Supabase Transaction pooler or Neon pooled URL; `POSTGRES_URL` from Vercel's Supabase integration also works). Without it, `/api/menu` serves `data/` files and form endpoints answer 503. |
| `ADMIN_TOKEN` | Password for `/admin.html` and `/api/admin`. At least 24 characters, or admin stays locked. |
| `IP_HASH_SALT` | Salt for hashing visitor IPs in spam limits (raw IPs are never stored). |
| `ANTHROPIC_API_KEY` | Chatbot (`/api/chat`). Optional: without it, or when the API fails (for example no credit), the chat answers from `data/` with the free built-in helper (`backend/faqBot.js`), and switches back to Claude automatically once the key works. |
| `CHAT_DAILY_LIMIT` | AI chat replies per 24 hours for the whole site (default 300). Beyond it, or without a database, the built-in helper answers. |
| `RESEND_API_KEY`, `ALERT_FROM`, `ALERT_TO` | Email alerts to staff about new requests. Optional: without them, staff must check the admin page. |
| `ORDERS_ENABLED` | `true` opens `/api/orders`; otherwise it answers 404. |

## Run locally

```sh
cp .env.example .env            # fill in DATABASE_URL and ADMIN_TOKEN
cd backend && npm install
npm run db:setup                # create tables and seed the menu (safe to re-run)
npm start                       # http://localhost:3000, admin at /admin.html
```

Re-run `npm run db:setup` whenever `data/menu.json` or `data/restaurant.json` changes. Items removed from the JSON are hidden, not deleted, so past orders keep their history.

## API

All request bodies are JSON (`Content-Type: application/json`). Validation errors return `400` with `{ error, fields }`. Form endpoints accept 5 submissions per visitor per hour (orders: 10), then answer `429`. A hidden `website` field acts as a bot trap.

| Method & path | What it does |
| --- | --- |
| `GET /api/health` | `{ ok, database }` |
| `GET /api/menu` | Restaurant info and menus → sections → items → prices (`{ id, label, orderable }`). |
| `POST /api/reservations` | `{ name, phone, email?, partySize, date: "YYYY-MM-DD", time: "HH:MM", notes? }` |
| `POST /api/enquiries` | Catering / private events: `{ type: "catering" \| "private_event", name, phone? , email?, eventDate?, guests?, details }` (phone or email required) |
| `POST /api/contact` | `{ name, phone?, email?, message }` (phone or email required) |
| `POST /api/orders` | Off unless `ORDERS_ENABLED=true`. Pickup order, paid at the restaurant: `{ name, phone, email?, pickupTime?: "HH:MM" (today), notes?, items: [{ priceId, quantity, notes? }] }`. Returns `id`, `lookupToken`, items and a pre-tax `subtotal`. |
| `GET /api/orders?id=&token=` | Order status for the customer. |
| `GET /api/admin?resource=orders\|reservations\|enquiries\|contact\|chat[&status=][&limit=]` | Staff list (Bearer `ADMIN_TOKEN`). `&id=` with `orders` returns one order with items. |
| `PATCH /api/admin` | `{ resource, id, status }` updates a record's status. |
| `POST /api/admin` | `{ action: "setup" }` creates tables and re-seeds from `data/` (same as `npm run db:setup`; also a button on the admin page). |
| `POST /api/chat` | Chatbot; each exchange is saved to `chat_logs` when a database is configured. |

No payments are taken online. Prices are stored exactly as listed in `menu.json`; the dollar figure in each label is read only to show an order subtotal.
