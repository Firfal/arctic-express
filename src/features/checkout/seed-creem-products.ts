/** Create or update the three demo products in the Creem test store. */
import "server-only";
import { Creem } from "creem";
import { databasePath, openDb } from "@/lib/db";

process.loadEnvFile();
const apiKey = process.env.CREEM_TEST_API_KEY || process.env.CREEM_API_KEY;
if (!apiKey) throw new Error("Set CREEM_TEST_API_KEY (or CREEM_API_KEY to a test-mode key) in .env.");

const creem = new Creem({ apiKey, server: "test" });
const db = openDb(databasePath());

async function main() {
try {
  const products = db
    .prepare("SELECT id, name, description, list_price_cents, creem_product_id FROM products ORDER BY id")
    .all() as {
    id: string;
    name: string;
    description: string;
    list_price_cents: number;
    creem_product_id: string | null;
  }[];

  if (products.length !== 3) throw new Error(`Expected three seeded products; found ${products.length}.`);

  for (const product of products) {
    if (product.creem_product_id) continue;
    const result = await creem.products.create({
      createProductRequestEntity: {
        name: product.name,
        description: product.description,
        price: product.list_price_cents,
        currency: "EUR",
        billingType: "onetime",
        externalId: `arctic-express-${product.id}`,
      },
    });
    db.prepare("UPDATE products SET creem_product_id = ? WHERE id = ? AND creem_product_id IS NULL")
      .run(result.result.id, product.id);
    console.log(`Ready: ${product.id}`);
  }

  console.log("Creem test products are ready.");
} finally {
  db.close();
}
}

main().catch(() => {
  console.error("Creem test product setup failed.");
  process.exitCode = 1;
});
