import { getMarketBrief } from "./index";
import { demoProducts } from "./brief";

async function main() {
  const [title, ...description] = process.argv.slice(2);
  if (!title || title === "--help") {
    process.stdout.write('Usage: npm --prefix src/features/market run brief -- "product title" ["description"]\n');
    return;
  }
  const demo = demoProducts.find((product) => product.title.toLowerCase() === title.trim().toLowerCase());
  const brief = await getMarketBrief(demo ?? { title, description: description.join(" ") });
  process.stdout.write(JSON.stringify(brief, null, 2) + "\n");
}

void main().catch(() => {
  process.stderr.write("Could not build the market brief.\n");
  process.exitCode = 1;
});
