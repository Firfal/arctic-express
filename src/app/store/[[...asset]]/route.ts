import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { redirect } from "next/navigation";
import type { Product } from "@/lib/contract";
import { listProducts } from "@/lib/db/products";

export const dynamic = "force-dynamic";

const SANTA = {
  slug: "santa-suit",
  productId: "prod_demo_down_parka",
  brand: "Joulu & Co.",
  color: "#b3121f",
  locale: "en-IE",
  duoMultiplier: 1.7,
};
const SQUARE = {
  brand: "Square desk",
  color: "#252523",
  locale: "fr-FR",
  duoMultiplier: 99 / 59,
};
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};
const WIDGET_MARKER = "<!-- negotiation-widget -->";

function productId(slug: string): string {
  return slug === SANTA.slug ? SANTA.productId : `prod_square_${slug.replaceAll("-", "_")}`;
}

function orderPrice(product: Product, format: string, duoMultiplier: number): number {
  return format === "duo" ? Math.round(product.listPriceCents * duoMultiplier) : product.listPriceCents;
}

function renderTemplate(source: string, store: typeof SQUARE, products: Map<string, Product>): string {
  return source.replace(
    /"\{\{number:([a-z-]+):(solo|duo)\}\}"|\{\{(price|decimal):([a-z-]+):(solo|duo)\}\}/g,
    (_, numberSlug, numberFormat, kind, htmlSlug, htmlFormat) => {
      const product = products.get(productId(numberSlug || htmlSlug));
      if (!product) throw new Error("Unseeded demo product.");
      const cents = orderPrice(product, numberFormat || htmlFormat, store.duoMultiplier);
      if (numberSlug || kind === "decimal") return (cents / 100).toFixed(2);
      return new Intl.NumberFormat(store.locale, {
        style: "currency",
        currency: product.currency,
        minimumFractionDigits: cents % 100 ? 2 : 0,
        maximumFractionDigits: 2,
      }).format(cents / 100);
    },
  );
}

function widget(product: Product, store: typeof SQUARE): string {
  const config = JSON.stringify({
    websiteId: product.storeId,
    adapter: "http",
    product: {
      id: product.id,
      name: product.name,
      priceCents: product.listPriceCents,
      currency: product.currency,
      image: product.imageUrl,
    },
    brand: { name: store.brand, color: store.color },
  }).replaceAll("<", "\\u003c");

  return `<script>window.NegotiationChatConfig = ${config};</script>
<script src="/widget/widget.js" data-product-id="${product.id}"></script>
<script>
  document.querySelectorAll('[data-negotiate]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      window.NegotiationChat.open();
    });
  });
</script>`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ asset?: string[] }> },
): Promise<Response> {
  const { asset = [] } = await params;
  const square = asset[0] === "square";
  const parts = square ? asset.slice(1) : asset;
  if (!parts.length) {
    redirect(`${square ? "/store/square" : "/store"}/index.html${new URL(request.url).search}`);
  }
  const last = parts.at(-1)!;
  const extension = extname(last);
  const contentType = MIME[extension];
  const html = extension === ".html";
  if (
    !contentType ||
    !parts.every((part) => /^[a-z0-9][a-z0-9._-]*$/i.test(part)) ||
    (html ? parts.length !== 1 : parts[0] !== "assets")
  ) {
    return new Response(null, { status: 404 });
  }

  const root = square ? join(process.cwd(), "demo-store", "square") : join(process.cwd(), "demo-store");
  let source;
  try {
    source = await readFile(join(root, ...parts));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    if (!html) return new Response(null, { status: 404 });
    return new Response(await readFile(join(root, "404.html"), "utf8"), {
      status: 404,
      headers: { "content-type": contentType },
    });
  }

  const dynamicFile = html || last === "catalogue.js";
  const headers = {
    "content-type": contentType,
    "cache-control": dynamicFile ? "no-store" : "public, max-age=3600",
  };
  if (!dynamicFile) return new Response(new Uint8Array(source), { headers });

  const text = source.toString("utf8");
  if (!text.includes("{{") && !text.includes(WIDGET_MARKER)) return new Response(text, { headers });
  const store = square ? SQUARE : SANTA;
  const products = new Map(listProducts().map((product) => [product.id, product]));
  const product = products.get(productId(last.slice(0, -5)));
  try {
    const rendered = renderTemplate(text, store, products);
    return new Response(
      product ? rendered.replace(WIDGET_MARKER, () => widget(product, store)) : rendered,
      { headers },
    );
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "Unseeded demo product.") throw error;
    return new Response("Run npm run db:seed to populate the demo store.", { status: 503 });
  }
}
