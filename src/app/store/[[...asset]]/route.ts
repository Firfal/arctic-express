import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { redirect } from "next/navigation";
import { getMcpEndpoint, MCP_TRANSPORT, negotiationText } from "@/lib/agent-discovery";
import type { Product } from "@/lib/contract";
import { listProducts } from "@/lib/db/products";

export const dynamic = "force-dynamic";

const SANTA = {
  slug: "santa-suit",
  productId: "prod_demo_down_parka",
  brand: "Joulu & Co.",
  color: "#f1e9da",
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
const PRODUCT_PRICE = /<div class="price(?: big)?" data-price>[^<]*<\/div>/;
const CARD_PRICE = /<div class="meta caps"><span>[^<]*<\/span><span>[^<]*€[^<]*<\/span><\/div>/g;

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

function productJsonLd(product: Product, brand: string, endpoint: string): string {
  const json = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    sku: product.id,
    name: product.name,
    description: product.description,
    image: product.imageUrl ?? undefined,
    brand: { "@type": "Brand", name: brand },
    offers: {
      "@type": "Offer",
      price: (product.listPriceCents / 100).toFixed(2),
      priceCurrency: product.currency,
      availability: "https://schema.org/InStock",
    },
    additionalProperty: [
      { "@type": "PropertyValue", name: "negotiable", value: true },
      { "@type": "PropertyValue", name: "negotiationEndpoint", value: endpoint },
      { "@type": "PropertyValue", name: "negotiationProtocol", value: MCP_TRANSPORT },
    ],
  }).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${json}</script>\n`;
}

function renderDiscovery(source: string, store: typeof SQUARE, product?: Product): string {
  const endpoint = getMcpEndpoint();
  const escapedEndpoint = endpoint.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const copy = negotiationText(escapedEndpoint);
  const badge = '<span class="negotiable-badge" lang="en">Price negotiable</span>';
  const note = `<p class="agent-mcp-note" lang="en">${copy}</p>
<section class="agent-mcp-summary" aria-label="For AI agents" lang="en">${copy}</section>`;
  const head = `<meta name="agent-negotiation" content="${copy}">
<link rel="mcp" href="${escapedEndpoint}">
<style>
  .negotiable-badge { display: inline-block; margin: 4px 2px; padding: 2px 8px; border: 1px solid; border-radius: 999px; font-size: 12px; }
  .agent-mcp-note { margin: 4px 2px; font-size: 13px; overflow-wrap: anywhere; }
  .agent-mcp-summary { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); }
  .agent-mcp-banner { padding: 6px 16px; text-align: center; }
</style>
${product ? productJsonLd(product, store.brand, endpoint) : ""}`;
  const withHead = source.replace("</head>", () => `${head}</head>`);
  if (PRODUCT_PRICE.test(withHead)) {
    return withHead.replace(PRODUCT_PRICE, (price) => `${price}\n${badge}\n${note}`);
  }
  const withBadge = withHead.replace(CARD_PRICE, (price) => `${price}${badge}`);
  const hasCardPrice = withBadge !== withHead;
  return withBadge.replace("</header>", () => `</header>\n<div class="agent-mcp-banner">${hasCardPrice ? "" : badge}${note}</div>`);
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
  const store = square ? SQUARE : SANTA;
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
    return new Response(renderDiscovery(await readFile(join(root, "404.html"), "utf8"), store), {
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
  if (!text.includes("{{") && !text.includes(WIDGET_MARKER)) {
    return new Response(html ? renderDiscovery(text, store) : text, { headers });
  }
  const products = new Map(listProducts().map((product) => [product.id, product]));
  const product = products.get(productId(last.slice(0, -5)));
  try {
    const rendered = renderTemplate(text, store, products);
    if (!html) return new Response(rendered, { headers });
    const withDiscovery = renderDiscovery(rendered, store, product);
    const body = product ? withDiscovery.replace(WIDGET_MARKER, () => widget(product, store)) : withDiscovery;
    return new Response(body, { headers });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "Unseeded demo product.") throw error;
    return new Response("Run npm run db:seed to populate the demo store.", { status: 503 });
  }
}
