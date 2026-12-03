/**
 * Demo data (issue #11): one demo store with 3 products and their pricing rules.
 *
 *   npm run db:seed     add the demo store if it is missing (keeps everything else)
 *   npm run db:reset    delete the local database file, then seed
 *
 * Ids are fixed so that links, tests and the demo script can rely on them.
 */
import "server-only";
import { rmSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { databasePath, nowIso, openDb, type Db } from "./index";

export const DEMO_STORE = {
  id: "store_demo",
  name: "Aurora Outfitters",
  url: "http://localhost:3000/store",
};

/** Cents. Floor = production + shipping + minimum margin. */
export const DEMO_PRODUCTS = [
  {
    id: "prod_demo_base_layer",
    name: "Merino base layer",
    description: "Long-sleeve merino wool base layer, 200 g/m2. Warm when wet, no itch.",
    listPriceCents: 8900,
    productionCostCents: 3200,
    shippingCostCents: 600,
    minMarginCents: 1500, // floor 5300
  },
  {
    id: "prod_demo_winter_boots",
    name: "Insulated winter boots",
    description: "Waterproof leather boots rated to -30 °C, removable felt liner.",
    listPriceCents: 15900,
    productionCostCents: 6800,
    shippingCostCents: 1200,
    minMarginCents: 2500, // floor 10500
  },
  {
    id: "prod_demo_down_parka",
    name: "Arctic down parka",
    description: "800-fill down parka with a storm hood, built for polar nights.",
    listPriceCents: 34900,
    productionCostCents: 14500,
    shippingCostCents: 1500,
    minMarginCents: 6000, // floor 22000
  },
] as const;

/** Idempotent: rows that already exist are left untouched. */
export function seedDemoStore(db: Db): void {
  const now = nowIso();
  db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO stores (id, name, url, created_at) VALUES (?, ?, ?, ?)").run(
      DEMO_STORE.id,
      DEMO_STORE.name,
      DEMO_STORE.url,
      now,
    );
    const insertProduct = db.prepare(
      `INSERT OR IGNORE INTO products (id, store_id, name, description, list_price_cents, currency, updated_at)
       VALUES (?, ?, ?, ?, ?, 'EUR', ?)`,
    );
    const insertRules = db.prepare(
      `INSERT OR IGNORE INTO pricing_rules
         (product_id, production_cost_cents, shipping_cost_cents, min_margin_cents, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const p of DEMO_PRODUCTS) {
      insertProduct.run(p.id, DEMO_STORE.id, p.name, p.description, p.listPriceCents, now);
      insertRules.run(p.id, p.productionCostCents, p.shippingCostCents, p.minMarginCents, now);
    }
  })();
}

// Run as a script: `tsx --conditions=react-server src/lib/db/seed.ts [--reset]`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = databasePath();
  if (process.argv.includes("--reset")) {
    for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
  }
  const db = openDb(path);
  seedDemoStore(db);
  const count = (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  db.close();
  console.log(`Seeded ${path}: ${count} products.`);
}
