/** Link the demo catalog to the Creem test store: reuse by external_id, create only if absent. */
import "server-only";
import { Creem } from "creem";
import { databasePath, openDb } from "@/lib/db";
import { linkCreemProducts } from "./creem-products";

try {
  process.loadEnvFile();
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
const apiKey = process.env.CREEM_TEST_API_KEY || process.env.CREEM_API_KEY;
if (!apiKey) throw new Error("Set CREEM_TEST_API_KEY (or CREEM_API_KEY to a test-mode key) in .env.");

const creem = new Creem({ apiKey, server: "test" });
const db = openDb(databasePath());

async function main() {
try {
  const count = (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  if (count === 0) throw new Error("Run npm run db:seed before linking Creem products.");

  for (const product of await linkCreemProducts(db, creem)) {
    console.log(`Ready: ${product.productId} (${product.outcome})`);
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
