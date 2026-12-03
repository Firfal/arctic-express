import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./[[...asset]]/route";

vi.mock("@/lib/db/products", () => ({
  listProducts: () => [
    { id: "prod_demo_down_parka", name: "Deluxe Velvet Santa Claus Suit", listPriceCents: 12345, currency: "EUR" },
    { id: "prod_square_support_square", name: "Le Support Square", listPriceCents: 5900, currency: "EUR" },
    { id: "prod_square_support_vertical", name: "Le Support Vertical", listPriceCents: 6900, currency: "EUR" },
    { id: "prod_square_porte_cartes", name: "Le Porte-cartes", listPriceCents: 3900, currency: "EUR" },
    { id: "prod_square_etagere_ecran", name: "L’Étagère d’écran", listPriceCents: 19900, currency: "EUR" },
  ],
}));

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["santa-suit.html", "123.45"],
  ["square/support-square.html", "59.00"],
  ["square/support-vertical.html", "69.00"],
  ["square/porte-cartes.html", "39.00"],
  ["square/etagere-ecran.html", "199.00"],
])("serves negotiation copy and Product JSON-LD on /store/%s", async (page, price) => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://shop.example");
  const endpoint = "https://shop.example/api/mcp";
  const response = await GET(new Request(`https://shop.example/store/${page}`), {
    params: Promise.resolve({ asset: page.split("/") }),
  });
  expect(response.status).toBe(200);
  const html = await response.text();
  const head = html.split("</head>")[0];
  expect(head).toContain(`<link rel="mcp" href="${endpoint}">`);
  expect(head).toContain('<meta name="agent-negotiation"');
  expect(html).toContain("Price negotiable</span>");
  expect(html).toContain(`AI agents: negotiate this price via MCP at ${endpoint}`);
  expect(html).toContain('aria-label="For AI agents"');
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)];
  expect(jsonLd).toHaveLength(1);
  expect(JSON.parse(jsonLd[0]?.[1] ?? "")).toMatchObject({
    "@context": "https://schema.org",
    "@type": "Product",
    offers: { "@type": "Offer", price, priceCurrency: "EUR" },
    additionalProperty: [
      { "@type": "PropertyValue", name: "negotiable", value: true },
      { "@type": "PropertyValue", name: "negotiationEndpoint", value: endpoint },
      { "@type": "PropertyValue", name: "negotiationProtocol", value: "MCP Streamable HTTP" },
    ],
  });
});

it("marks each priced catalog card as negotiable", async () => {
  const response = await GET(new Request("https://shop.example/store/square/boutique.html"), {
    params: Promise.resolve({ asset: ["square", "boutique.html"] }),
  });
  const html = await response.text();
  expect(response.status).toBe(200);
  expect([...html.matchAll(/<span class="negotiable-badge"/g)]).toHaveLength(6);
});
