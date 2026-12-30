-- Bread & Salt database schema. Safe to run more than once (npm run db:setup).
-- Menu tables are seeded from data/menu.json and data/restaurant.json by backend/db/setup.js.

CREATE TABLE IF NOT EXISTS restaurant_info (
  id         SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  data       JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menus (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  note       TEXT,
  sort_order INT NOT NULL,
  active     BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS menu_sections (
  id         SERIAL PRIMARY KEY,
  menu_id    INT NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  note       TEXT,
  sort_order INT NOT NULL,
  active     BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (menu_id, name)
);

CREATE TABLE IF NOT EXISTS menu_items (
  id          SERIAL PRIMARY KEY,
  section_id  INT NOT NULL REFERENCES menu_sections(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  sort_order  INT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (section_id, name)
);

-- One row per price option, kept exactly as listed (e.g. "5 pieces $9.99").
-- amount_cents is the dollar figure read from that label, used only for order subtotals.
CREATE TABLE IF NOT EXISTS menu_item_prices (
  id           SERIAL PRIMARY KEY,
  item_id      INT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  label        TEXT NOT NULL,
  amount_cents INT,
  sort_order   INT NOT NULL,
  UNIQUE (item_id, label)
);

CREATE TABLE IF NOT EXISTS reservations (
  id          BIGSERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  email       TEXT,
  party_size  INT NOT NULL CHECK (party_size BETWEEN 1 AND 50),
  date        DATE NOT NULL,
  time        TIME NOT NULL,
  notes       TEXT,
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'completed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reservations_date_idx ON reservations (date, time);

-- Catering and private event enquiries.
CREATE TABLE IF NOT EXISTS enquiries (
  id          BIGSERIAL PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN ('catering', 'private_event')),
  name        TEXT NOT NULL,
  phone       TEXT,
  email       TEXT,
  event_date  DATE,
  guests      INT CHECK (guests BETWEEN 1 AND 2000),
  details     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'new'
              CHECK (status IN ('new', 'contacted', 'booked', 'closed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (phone IS NOT NULL OR email IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id          BIGSERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT,
  email       TEXT,
  message     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'replied', 'closed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (phone IS NOT NULL OR email IS NOT NULL)
);

-- Pickup orders. No payment is taken online; the customer pays at the restaurant.
CREATE TABLE IF NOT EXISTS orders (
  id             BIGSERIAL PRIMARY KEY,
  lookup_token   TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL,
  email          TEXT,
  pickup_time    TIMESTAMPTZ,
  notes          TEXT,
  subtotal_cents INT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'received'
                 CHECK (status IN ('received', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, created_at);

-- Item name and price label are copied at order time so later menu changes don't alter old orders.
CREATE TABLE IF NOT EXISTS order_items (
  id           BIGSERIAL PRIMARY KEY,
  order_id     BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  price_id     INT REFERENCES menu_item_prices(id) ON DELETE SET NULL,
  item_name    TEXT NOT NULL,
  price_label  TEXT NOT NULL,
  amount_cents INT NOT NULL,
  quantity     INT NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  notes        TEXT
);

CREATE TABLE IF NOT EXISTS chat_logs (
  id           BIGSERIAL PRIMARY KEY,
  user_message TEXT NOT NULL,
  reply        TEXT NOT NULL,
  fallback     BOOLEAN NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Why the chatbot sent its fallback reply (shown to staff only). Added after launch.
ALTER TABLE chat_logs ADD COLUMN IF NOT EXISTS error TEXT;

-- Per-visitor submission counts for basic spam protection. Stores a salted hash, never the raw IP.
CREATE TABLE IF NOT EXISTS rate_limits (
  id         BIGSERIAL PRIMARY KEY,
  ip_hash    TEXT NOT NULL,
  action     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rate_limits_lookup_idx ON rate_limits (ip_hash, action, created_at);

-- Row-level security with no policies: Supabase's public API can read and change nothing here.
-- The site's own connection owns these tables, so it is not affected.
ALTER TABLE restaurant_info ENABLE ROW LEVEL SECURITY;
ALTER TABLE menus ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_item_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
