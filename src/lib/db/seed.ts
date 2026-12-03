/**
 * Demo data (issue #11): one demo store with 3 products and their pricing rules.
 *
 * The store is Joulu & Co., the demo merchant site in demo-store/ (issue #9):
 * its hero product is the Santa suit (prod_demo_down_parka). Names and
 * descriptions stay plain and searchable, since Keenable looks for competitors
 * with them. Ids and cents are the historical ones (tests rely on them), hence
 * the id prod_demo_down_parka for the suit.
 *
 *   npm run db:seed     add the Joulu and Square demo stores (keeps everything else)
 *   npm run db:reset    delete the local database file, then seed both stores
 *
 * Ids are fixed so that links, tests and the demo script can rely on them.
 */
import "server-only";
import { rmSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { databasePath, nowIso, openDb, type Db } from "./index";

export const DEMO_STORE = {
  id: "store_demo",
  name: "Joulu & Co.",
  url: "http://localhost:3000/store/",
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
    // Hero of the demo, sold on Joulu & Co. Never write "costume" here: the leak tests reject any "cost" in the public catalog.
    // Priced at €120, under the deluxe velvet suits on the market (about €190 to €340): room to move up.
    name: "Deluxe velvet Santa Claus suit, 10-piece set",
    description:
      "Adult Santa suit in plush velvet with white faux fur: jacket, trousers, hat, belt, gloves, boot covers, beard, wig, eyebrows and gift sack. Sizes M to 3XL.",
    imageUrl: "/store/assets/img/santa-tree-800.jpg",
    listPriceCents: 12000,
    productionCostCents: 5400,
    shippingCostCents: 900,
    minMarginCents: 1600, // floor 7900
  },
] as const;

const SQUARE_STORE = {
  id: "store_square",
  name: "Square desk",
  url: "http://localhost:3000/store/square/",
};

const SQUARE_PRODUCTS = [
  {
    id: "prod_square_support_square",
    name: "Le Support Square",
    description: "Foldable wooden laptop stand, in beech or walnut.",
    imageUrl: "/store/square/assets/img/support-hetre-a-800.jpg",
    listPriceCents: 5900,
    productionCostCents: 2300,
    shippingCostCents: 500,
    minMarginCents: 1000,
  },
  {
    id: "prod_square_support_vertical",
    name: "Le Support Vertical",
    description: "Wooden vertical laptop stand in oak, or black with two slots.",
    imageUrl: "/store/square/assets/img/vertical-chene-800.jpg",
    listPriceCents: 6900,
    productionCostCents: 2700,
    shippingCostCents: 500,
    minMarginCents: 1200,
  },
  {
    id: "prod_square_porte_cartes",
    name: "Le Porte-cartes",
    description: "Solid walnut card holder for a desk.",
    imageUrl: "/store/square/assets/img/porte-cartes-800.jpg",
    listPriceCents: 3900,
    productionCostCents: 1300,
    shippingCostCents: 400,
    minMarginCents: 700,
  },
  {
    id: "prod_square_etagere_ecran",
    name: "L’Étagère d’écran",
    description: "Walnut desktop monitor shelf.",
    imageUrl: "/store/square/assets/img/etagere-800.jpg",
    listPriceCents: 19900,
    productionCostCents: 8700,
    shippingCostCents: 1700,
    minMarginCents: 2800,
  },
];

interface SeedProduct {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  listPriceCents: number;
  productionCostCents: number;
  shippingCostCents: number;
  minMarginCents: number;
}

export function seedDemoStore(db: Db): void {
  seedStore(db, DEMO_STORE, DEMO_PRODUCTS);
}

/** Idempotent: existing catalog prices and pricing rules are retained. */
function seedStore(db: Db, store: typeof DEMO_STORE, products: readonly SeedProduct[]): void {
  const now = nowIso();
  db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO stores (id, name, url, created_at) VALUES (?, ?, ?, ?)").run(
      store.id,
      store.name,
      store.url,
      now,
    );
    const insertProduct = db.prepare(
      `INSERT OR IGNORE INTO products (id, store_id, name, description, image_url, list_price_cents, currency, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'EUR', ?)`,
    );
    const insertRules = db.prepare(
      `INSERT OR IGNORE INTO pricing_rules
         (product_id, production_cost_cents, shipping_cost_cents, min_margin_cents, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const p of products) {
      insertProduct.run(p.id, store.id, p.name, p.description, p.imageUrl ?? null, p.listPriceCents, now);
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
  seedStore(db, SQUARE_STORE, SQUARE_PRODUCTS);
  db.prepare("UPDATE products SET image_url = ? WHERE id = ? AND image_url = ?")
    .run("/store/assets/img/santa-tree-800.jpg", "prod_demo_down_parka", "http://localhost:8791/assets/img/santa-tree-800.jpg");
  const count = (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  db.close();
  console.log(`Seeded ${path}: ${count} products.`);
}
