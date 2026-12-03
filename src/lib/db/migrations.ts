/**
 * Database schema (issue #11). Shared by everyone: do not edit an existing
 * migration once it is merged. To change the schema, add a new entry at the
 * end, in a small pull request of its own (see docs/CONTRACT.md).
 *
 * Conventions: ids are text (`prod_…`), money is integer cents, times are UTC
 * ISO 8601 text set by the server. The SQL is kept in TypeScript so that it is
 * bundled with the server and needs no file lookup at runtime.
 */
import type Database from "better-sqlite3";

export const MIGRATIONS: readonly string[] = [
  // 1: initial schema
  `
  CREATE TABLE stores (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    url         TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL
  );

  -- Public catalog. Nothing secret in this table.
  CREATE TABLE products (
    id                TEXT PRIMARY KEY,
    store_id          TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name              TEXT NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    image_url         TEXT,
    list_price_cents  INTEGER NOT NULL CHECK (typeof(list_price_cents) = 'integer' AND list_price_cents >= 100),
    currency          TEXT NOT NULL DEFAULT 'EUR',
    creem_product_id  TEXT,
    updated_at        TEXT NOT NULL
  );

  -- SERVER-ONLY. The merchant's costs. Read through src/lib/pricing only.
  -- Floor = production_cost_cents + shipping_cost_cents + min_margin_cents.
  -- ON DELETE RESTRICT: a product that has rules cannot be deleted, and so
  -- cannot be swapped by INSERT OR REPLACE for a row without a floor.
  CREATE TABLE pricing_rules (
    product_id             TEXT PRIMARY KEY REFERENCES products(id) ON DELETE RESTRICT,
    production_cost_cents  INTEGER NOT NULL CHECK (typeof(production_cost_cents) = 'integer' AND production_cost_cents >= 0),
    shipping_cost_cents    INTEGER NOT NULL CHECK (typeof(shipping_cost_cents) = 'integer' AND shipping_cost_cents >= 0),
    min_margin_cents       INTEGER NOT NULL CHECK (typeof(min_margin_cents) = 'integer' AND min_margin_cents >= 0),
    updated_at             TEXT NOT NULL
  );

  -- One cached brief per product (issue #2).
  CREATE TABLE market_briefs (
    id          TEXT PRIMARY KEY,
    product_id  TEXT NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
    summary     TEXT NOT NULL,
    fetched_at  TEXT NOT NULL
  );

  -- Every competitor price has a source and a date (issues #2, #3, #5).
  CREATE TABLE competitor_prices (
    id               TEXT PRIMARY KEY,
    product_id       TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    competitor_name  TEXT NOT NULL,
    title            TEXT NOT NULL DEFAULT '',
    price_cents      INTEGER NOT NULL CHECK (typeof(price_cents) = 'integer' AND price_cents > 0),
    currency         TEXT NOT NULL DEFAULT 'EUR',
    source_url       TEXT NOT NULL CHECK (source_url LIKE 'http://_%' OR source_url LIKE 'https://_%'),
    fetched_at       TEXT NOT NULL
  );
  CREATE INDEX competitor_prices_product ON competitor_prices(product_id, fetched_at);

  -- One row per run of the daily pricing job: the report header (issue #3).
  CREATE TABLE pricing_runs (
    id           TEXT PRIMARY KEY,
    status       TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
    started_at   TEXT NOT NULL,
    finished_at  TEXT
  );

  -- Append-only log of list price changes (issue #3). sources is a JSON array
  -- of { competitorName, priceCents, sourceUrl, fetchedAt }.
  CREATE TABLE price_changes (
    id               TEXT PRIMARY KEY,
    run_id           TEXT REFERENCES pricing_runs(id) ON DELETE SET NULL,
    product_id       TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    old_price_cents  INTEGER NOT NULL CHECK (typeof(old_price_cents) = 'integer'),
    new_price_cents  INTEGER NOT NULL CHECK (typeof(new_price_cents) = 'integer'),
    reason           TEXT NOT NULL,
    sources          TEXT NOT NULL DEFAULT '[]',
    created_at       TEXT NOT NULL
  );
  CREATE INDEX price_changes_run ON price_changes(run_id);

  CREATE TABLE negotiations (
    id           TEXT PRIMARY KEY,
    product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    buyer_kind   TEXT NOT NULL CHECK (buyer_kind IN ('human', 'agent')),
    channel      TEXT NOT NULL CHECK (channel IN ('widget', 'mcp', 'webmcp')),
    buyer_label  TEXT,
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'agreed', 'paid', 'abandoned')),
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  );

  CREATE TABLE messages (
    id                 TEXT PRIMARY KEY,
    negotiation_id     TEXT NOT NULL REFERENCES negotiations(id) ON DELETE CASCADE,
    role               TEXT NOT NULL CHECK (role IN ('buyer', 'seller', 'system')),
    kind               TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'checkout_link', 'payment_confirmed')),
    text               TEXT NOT NULL,
    checkout_url       TEXT,
    -- Optional id sent by the client, so that a retried POST adds one message.
    client_message_id  TEXT,
    created_at         TEXT NOT NULL,
    UNIQUE (negotiation_id, client_message_id),
    -- A payment link can only be a server-written checkout_link message.
    CHECK ((kind = 'checkout_link') = (checkout_url IS NOT NULL)),
    CHECK (checkout_url IS NULL OR checkout_url LIKE 'https://_%'),
    CHECK (kind = 'text' OR role = 'system')
  );
  CREATE INDEX messages_negotiation ON messages(negotiation_id, created_at);

  -- One deal per negotiation. agreed_price_cents is PER UNIT.
  CREATE TABLE deals (
    id                  TEXT PRIMARY KEY,
    negotiation_id      TEXT NOT NULL UNIQUE REFERENCES negotiations(id) ON DELETE RESTRICT,
    quantity            INTEGER NOT NULL DEFAULT 1 CHECK (typeof(quantity) = 'integer' AND quantity >= 1),
    agreed_price_cents  INTEGER NOT NULL CHECK (typeof(agreed_price_cents) = 'integer' AND agreed_price_cents >= 100),
    currency            TEXT NOT NULL DEFAULT 'EUR',
    concessions         TEXT NOT NULL DEFAULT '[]',
    status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
    creem_checkout_id   TEXT UNIQUE,
    checkout_url        TEXT CHECK (checkout_url IS NULL OR checkout_url LIKE 'https://_%'),
    created_at          TEXT NOT NULL,
    paid_at             TEXT
  );

  -- Creem webhook deliveries already handled, so a replay changes nothing (issue #8).
  CREATE TABLE webhook_events (
    id           TEXT PRIMARY KEY,
    type         TEXT NOT NULL,
    received_at  TEXT NOT NULL
  );

  -- THE HARD FLOOR, held by the database as the last line of defence.
  -- A deal below production + shipping + minimum margin cannot be stored,
  -- whatever the code above it did. No rules for the product: refused too.
  -- The error text says nothing about the floor on purpose.
  CREATE TRIGGER deals_respect_floor
  BEFORE INSERT ON deals
  BEGIN
    SELECT RAISE(ABORT, 'price refused')
    WHERE NOT EXISTS (
      SELECT 1
      FROM negotiations n
      JOIN pricing_rules r ON r.product_id = n.product_id
      WHERE n.id = NEW.negotiation_id
        AND NEW.agreed_price_cents >= r.production_cost_cents + r.shipping_cost_cents + r.min_margin_cents
    );
  END;

  -- An agreed price never changes afterwards: a new price is a new negotiation.
  CREATE TRIGGER deals_price_is_final
  BEFORE UPDATE OF agreed_price_cents, quantity, negotiation_id ON deals
  BEGIN
    SELECT RAISE(ABORT, 'a deal is final');
  END;

  -- ... and a deal cannot be deleted, which also covers INSERT OR REPLACE
  -- (a REPLACE deletes the old row; this trigger fires for it because the
  -- connection sets PRAGMA recursive_triggers = ON, see openDb).
  CREATE TRIGGER deals_cannot_be_deleted
  BEFORE DELETE ON deals
  BEGIN
    SELECT RAISE(ABORT, 'a deal is final');
  END;

  -- The daily adjustment obeys the same floor: a list price cannot be moved
  -- below it. (A product with no rules yet can take any list price.)
  CREATE TRIGGER list_price_respects_floor
  BEFORE UPDATE OF list_price_cents ON products
  BEGIN
    SELECT RAISE(ABORT, 'price refused')
    WHERE EXISTS (
      SELECT 1 FROM pricing_rules r
      WHERE r.product_id = NEW.id
        AND NEW.list_price_cents < r.production_cost_cents + r.shipping_cost_cents + r.min_margin_cents
    );
  END;

  -- The other direction: rules whose floor is above the current list price
  -- are refused, so the public price is never one that judgeOffer refuses.
  -- To raise both, use saveRulesAndListPrice (src/lib/pricing/rules.ts).
  CREATE TRIGGER rules_insert_respects_list_price
  BEFORE INSERT ON pricing_rules
  BEGIN
    SELECT RAISE(ABORT, 'rules refused: the list price would be under the floor')
    WHERE EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = NEW.product_id
        AND p.list_price_cents < NEW.production_cost_cents + NEW.shipping_cost_cents + NEW.min_margin_cents
    );
  END;

  CREATE TRIGGER rules_update_respects_list_price
  BEFORE UPDATE ON pricing_rules
  BEGIN
    SELECT RAISE(ABORT, 'rules refused: the list price would be under the floor')
    WHERE EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = NEW.product_id
        AND p.list_price_cents < NEW.production_cost_cents + NEW.shipping_cost_cents + NEW.min_margin_cents
    );
  END;
  `,
  // Creem product bound to a checkout (older deals use the linked catalog product).
  `ALTER TABLE deals ADD COLUMN creem_product_id TEXT;`,
  `
  ALTER TABLE negotiations ADD COLUMN http_token_digest BLOB;

  CREATE TRIGGER http_negotiations_message_cap
  BEFORE INSERT ON messages
  WHEN NEW.role = 'buyer' AND EXISTS (
    SELECT 1 FROM negotiations WHERE id = NEW.negotiation_id AND http_token_digest IS NOT NULL
  )
  BEGIN
    SELECT RAISE(ABORT, 'http negotiation message cap reached')
    WHERE (SELECT COUNT(*) FROM messages WHERE negotiation_id = NEW.negotiation_id AND role = 'buyer') >= 20;
  END;
  `,
];

/** Apply the migrations that this database has not seen yet. Safe to call at every start. */
export function migrate(db: Database.Database): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let version = current; version < MIGRATIONS.length; version++) {
    const sql = MIGRATIONS[version];
    if (sql === undefined) continue;
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version + 1}`);
    })();
  }
}
