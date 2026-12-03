/** Run against a seeded app configured for Creem test mode. */
import assert from "node:assert/strict";
import type {
  PostMessageRequest, PostMessageResponse, StartNegotiationRequest, StartNegotiationResponse,
} from "@/lib/contract";

const euro = (cents: number) => `€${(cents / 100).toFixed(2)}`;

function quotedUnitPrice(reply: string): number | undefined {
  const amounts = [...reply.matchAll(/€\s*\d+(?:[.,]\d{1,2})?/g)];
  const perUnit = amounts.filter(({ 0: amount, index }) => /^\s*(?:each|per unit)\b/i.test(reply.slice(index + amount.length)));
  const cents = new Set((perUnit.length ? perUnit : amounts).map(([amount]) => Math.round(Number(amount.slice(1).trim().replace(",", ".")) * 100)));
  if (cents.size === 1) return cents.values().next().value;
}

async function main() {
  const pageUrl = new URL(process.argv[2] ?? "http://localhost:3000/store/square/support-square.html");
  const productId = process.argv[3] ?? "prod_square_support_square";
  const pageResponse = await fetch(pageUrl, { signal: AbortSignal.timeout(15_000) });
  assert.ok(pageResponse.ok, `Product page returned HTTP ${pageResponse.status}.`);
  const page = await pageResponse.text();
  assert.ok(page.includes("data-negotiate") && page.includes(`data-product-id="${productId}"`), "Product page is missing its negotiation trigger or product ID.");

  async function post<Result>(path: string, body: StartNegotiationRequest | PostMessageRequest, token?: string): Promise<Result> {
    const headers = new Headers({ "content-type": "application/json" });
    if (token) headers.set("X-Negotiation-Token", token);
    const response = await fetch(new URL(path, pageUrl), {
      method: "POST",
      headers,
      redirect: "error",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
    assert.ok(response.ok, `Negotiation API returned HTTP ${response.status}.`);
    return (await response.json()) as Result;
  }

  const created = await post<StartNegotiationResponse>("/api/negotiations", { productId, buyerKind: "human", channel: "widget" });
  let view = created.view;
  const list = view.product.listPriceCents;
  const messages = `/api/negotiations/${encodeURIComponent(view.negotiation.id)}/messages`;
  async function send(text: string) {
    assert.ok(!view.deal, "Seller closed the deal before the buyer accepted the discount.");
    const priorMessageCount = view.messages.length;
    view = (await post<PostMessageResponse>(messages, { text, clientMessageId: crypto.randomUUID() }, created.token)).view;
    return view.messages.slice(priorMessageCount).findLast((message) => message.role === "seller" && message.kind === "text")?.text ?? "";
  }

  await send("I'd like two units. Can you include free shipping for this order?");
  let discount: number | undefined;
  for (const prompt of [
    "Can you make a small discount if I order two units today? Please quote your current offer in euros per unit.",
    "I can buy two today if there's any room on price. What lower price per unit could you offer?",
  ]) {
    const quote = quotedUnitPrice(await send(prompt));
    if (quote !== undefined && quote < list && quote * 2 > list) {
      discount = quote;
      break;
    }
  }
  assert.ok(discount !== undefined, "Seller did not quote a discount.");
  const accept = `I accept ${euro(discount)} per unit for 2 units with free shipping.`;
  await send(`${accept} Please close the deal.`);
  if (!view.deal) await send(`${accept} Please proceed to checkout.`);

  const deal = view.deal;
  assert.ok(deal?.agreedPriceCents === discount && deal.quantity === 2, "Deal must match the accepted discount and quantity.");
  const checkout = view.messages.find((message) => message.role === "system" && message.kind === "checkout_link");
  const url = checkout?.checkoutUrl;
  assert.ok(url && URL.canParse(url) && new URL(url).protocol === "https:" && deal.checkoutUrl === url, "Missing server-created HTTPS checkout URL.");
  assert.equal(deal.status, "pending");
  console.log(`Product opened. List ${euro(list)}, agreed ${euro(discount)} per unit. Checkout URL received and awaiting human payment.`);
}

void main().catch((error: unknown) => {
  console.error(error instanceof assert.AssertionError ? error.message : "Unable to read the store or negotiation response.");
  process.exitCode = 1;
});
