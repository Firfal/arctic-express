# Sauna Shipper

Sauna Shipper is a seller agent for small merchants who sell on Creem: it negotiates the price with each buyer, human or AI agent, and never sells below the floor the merchant set. When both sides agree, the server opens a Creem checkout at the agreed price, and the merchant sees what the market charges (via Keenable) next to what buyers actually accepted.

**Try it:** https://16-192-65-16.sslip.io

- Store with the negotiation chat: [`/store`](https://16-192-65-16.sslip.io/store)
- Live feed of the negotiations: [`/live`](https://16-192-65-16.sslip.io/live)
- Merchant area (`/admin`): behind a login.
- To run it yourself, see [Run locally](#run-locally).

Built at the NS27 Arctic Express hackathon, Creem × Keenable track.

## Who it is for, and the price

- **Customer:** the small merchant selling on Creem. Creem describes these merchants in one line: "I will put 100 euros and I will get zero sales." They pay for traffic and never learn whether the price lost the sale.
- **Price:** 1% of each negotiated sale, nothing when nothing sells. This is a proposal to validate with pilot merchants.

## What we measured

- 45 attack messages on the live agent: best price €100 on a €79 floor.
- 3 buyer agents at once closed their own deals.
- The repricing rule passed 20,000 random cases without going under the floor.
- Paid end to end: two deals paid with the Creem test card, each confirmed by the signed webhook.
- `npm test`: 794 tests pass (800 in 32 files; 4 skipped, 2 marked as expected failures).

## How it works

```text
Keenable → market brief → repricing run → merchant report
               ↓               ↓              ↑
Chat / MCP → seller agent → price guard → SQLite deals and messages
                                  ↓               ↑
                          Creem test checkout → signed webhook
```

1. The merchant sets production cost, shipping cost and minimum margin for each product. The demo starts with a seeded catalog.
2. The daily run is started by a button today (**Run now**); there is no schedule yet. It refreshes the Keenable evidence and moves list prices toward the competitor median, subject to a daily movement cap and the same floor used in negotiation. The report records each decision, its sources and the prices buyers accepted.
3. When a buyer says a competitor is cheaper, the seller checks the claim live through Keenable. The server posts the verified price and its source link. If it cannot verify the claim, it says so and holds; it never invents a competitor price. The seller offers a concession before lowering the unit price.
4. The server checks the agreed unit price, creates a Creem test checkout and adds its link to the conversation. A person opens checkout and taps Pay. The verified payment event updates the deal and appears in the conversation.

## Security design

- The floor is production cost plus shipping cost plus minimum margin. Server code enforces it for offers and SQLite enforces it for deals and list prices. Price tools return only accepted or refused. The model receives neither the floor nor its inputs.
- Buyer messages are untrusted. Server policy controls discounts and limits repeated attempts to probe the floor. The engine reviews model replies before publishing them and blocks unapproved prices, recognizable refused figures and model-written links.
- MCP sessions are bound to their connection. The audit log records call attempts and outcomes using opaque identifiers. SQLite stores negotiation messages and deal events.
- Creem webhook verification checks the raw-body signature. The payment handler checks the agreed total in cents and currency, and records event IDs to handle retries without duplicate confirmations.

## Run locally

Use Node 22.13 or later and npm. Keep credentials in the ignored `.env` file.

```sh
npm ci
cp .env.example .env
npm run db:seed
npm run dev
```

Open [Pricing rules](http://localhost:3000/admin), [Merchant overview](http://localhost:3000/admin/overview), or the [Daily report](http://localhost:3000/admin/report).

### Merchant login

`/admin`, `/api/admin/*` and `/api/pricing/*` sit behind one check in `src/proxy.ts` (rule in `src/lib/merchant-auth.ts`). The store, the widget, `/live` and the buyer API never go through it.

- `ADMIN_PASSWORD` set: HTTP Basic login, user `ADMIN_USER` (default `merchant`).
- `ADMIN_PASSWORD` empty, in production (`next start`): the merchant area answers 503 until it is set.
- `ADMIN_PASSWORD` empty, in development (`next dev`) and in tests: open, with one warning in the server log.

| Area | Environment variable names |
| --- | --- |
| Seller model | `ANTHROPIC_API_KEY`, `NEGOTIATION_MODEL_PROVIDER`, `NEGOTIATION_MODEL_NAME`, `NEGOTIATION_MODEL_EFFORT`, `NEGOTIATION_MODEL_BASE_URL`, `NEGOTIATION_MODEL_API_KEY` |
| Keenable | `KEENABLE_API_KEY` (optional), `KEENABLE_API_BASE` (optional) |
| Optional market extraction model | `MARKET_MODEL_API_KEY`, `MARKET_MODEL_BASE_URL`, `MARKET_MODEL_NAME` |
| Creem test mode | `CREEM_TEST_API_KEY` or `CREEM_API_KEY`, plus `CREEM_WEBHOOK_SECRET` |
| Merchant login | `ADMIN_PASSWORD`, `ADMIN_USER` (optional) |
| Local overrides | `DATABASE_PATH`, `MCP_URL`, `MCP_AUDIT_PATH`, `BUYER_PRODUCT_ID` |

For the full walkthrough, link the seeded products to your Creem test store with `npx tsx --conditions=react-server src/features/checkout/seed-creem-products.ts`. For payment confirmations, expose `/api/creem/webhook` through a path-restricted tunnel and register the URL for `checkout.completed` in Creem test mode. Open the [demo store](http://localhost:3000/store?adapter=http), watch the [live feed](http://localhost:3000/live), or run `npm run buyer` in a second terminal for our own test buyer agent over MCP.

**Stack** · Next.js 16 App Router, React, TypeScript, Node.js, SQLite with better-sqlite3, Creem and Keenable SDKs, Anthropic SDK or an OpenAI-compatible inference provider, MCP TypeScript SDK and Vitest.

## What the demo uses

The live path runs the repricing rule and the seller decisions on the server, uses Keenable for market evidence and Creem test mode for payment. The catalog and its costs are seeded. The buyer agent in the demo is our own test buyer agent over MCP; any MCP client can use the same endpoint. The merchant overview shows sample figures (not measured results) until it has matching market or negotiation data; the page does not label them yet. The daily run is started by a button today. [Demo fixtures and limitations](FAKES.md).

## Not built

Scheduled daily runs, historical price trends, stock awareness, voice agents, auctions, group buying and a full protocol specification.

## Next

A negotiation protocol for agent purchases that Creem could plug into its marketplace: agreed offers and confirmed payments give merchants evidence of what buyers accept and what they actually pay.
