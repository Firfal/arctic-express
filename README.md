# Arctic Express

Arctic Express is a pricing layer and an open negotiation agent for independent stores that use CREEM. Keenable finds comparable products and builds a market brief with competitor prices, source links and retrieval times. Shoppers can haggle with the seller agent in chat, and buyer agents can use the same negotiation over MCP. When both sides agree, the server creates a CREEM checkout at the agreed price and the buyer decides whether to pay.

Built for the NS27 Arctic Express hackathon, CREEM × Keenable track.

## How it works

```text
Keenable → market brief → repricing run → merchant report
               ↓               ↓              ↑
Chat / MCP → seller agent → price guard → SQLite deals and messages
                                  ↓               ↑
                          CREEM test checkout → signed webhook
```

1. The merchant sets production cost, shipping cost and minimum margin for each product. The demo starts with a seeded catalog.
2. **Run now** refreshes the Keenable evidence and moves list prices toward the competitor median, subject to a daily movement cap and the same floor used in negotiation. The report records each decision, its sources and the prices buyers accepted.
3. The seller checks claims about cheaper competitors through Keenable. The server posts verified prices and their source links. The seller offers a concession before lowering the unit price.
4. The server checks the agreed unit price, creates a CREEM test checkout and adds its link to the conversation. A person opens checkout and taps Pay. The verified payment event updates the deal and appears in the conversation.

## The negotiation chat

The chat is an embeddable widget, like Crisp: a merchant adds one script tag to an existing site, with no build step and no dependency.

```html
<script src="https://your-arctic-express-host/widget/widget.js" data-product-id="prod_…" async></script>
```

- **For a person:** ask about the price, see competitor prices with their source links, receive an offer, accept it or make a counteroffer, pay through the CREEM link, and see the payment confirmed.
- **For a buyer's AI agent:** the same negotiation over MCP at `/api/mcp`, or in the browser through `window.NegotiationChat` and seven WebMCP tools. The **AI Connect** tab of the chat shows the endpoint and a configuration to copy. An agent's conversation appears in the chat as agent-to-agent; add `?negotiation=neg_…` to a store page to watch one live.
- **For the merchant:** name, colour, logo, tagline and starter questions are set in `window.NegotiationChatConfig`. The product is read from the page (config, JSON-LD, `data-product-id` or meta tags).
- **What it does not do:** decide anything about prices. It runs in its own iframe, shows what the server sends, and sends buyer text back. Offer and pay buttons only send a sentence or open the server's link.

Try it on the demo stores at [/store](http://localhost:3000/store), or with no backend and a scripted seller at [/widget/demo/index.html](http://localhost:3000/widget/demo/index.html). Installation, options, the agent interface and what was tested are in [docs/widget.md](docs/widget.md).

## Security design

- The floor is production cost plus shipping cost plus minimum margin. Server code enforces it for offers and SQLite enforces it for deals and list prices. Price tools return only accepted or refused. The model receives neither the floor nor its inputs.
- Buyer messages are untrusted. Server policy controls discounts and limits repeated attempts to probe the floor. The engine reviews model replies before publishing them and blocks unapproved prices, recognizable refused figures and model-written links.
- MCP sessions are bound to their connection. The audit log records call attempts and outcomes using opaque identifiers. SQLite stores negotiation messages and deal events.
- CREEM webhook verification checks the raw-body signature. The payment handler checks the agreed total in cents and currency, and records event IDs to handle retries without duplicate confirmations.

## Run locally

Use Node 22.13 or later and npm. Keep credentials in the ignored `.env` file.

```sh
npm ci
cp .env.example .env
npm run db:seed
npm run dev
```

Open [Pricing rules](http://localhost:3000/admin), [Merchant overview](http://localhost:3000/admin/overview), or the [Daily report](http://localhost:3000/admin/report). Keep this demo on a trusted machine. The merchant pages have no authentication.

| Area | Environment variable names |
| --- | --- |
| Seller model | `ANTHROPIC_API_KEY`, `NEGOTIATION_MODEL_PROVIDER`, `NEGOTIATION_MODEL_NAME`, `NEGOTIATION_MODEL_EFFORT`, `NEGOTIATION_MODEL_BASE_URL`, `NEGOTIATION_MODEL_API_KEY` |
| Keenable | `KEENABLE_API_KEY` (optional), `KEENABLE_API_BASE` (optional) |
| Optional market extraction model | `MARKET_MODEL_API_KEY`, `MARKET_MODEL_BASE_URL`, `MARKET_MODEL_NAME` |
| CREEM test mode | `CREEM_TEST_API_KEY` or `CREEM_API_KEY`, plus `CREEM_WEBHOOK_SECRET` |
| Local overrides | `DATABASE_PATH`, `MCP_URL`, `MCP_AUDIT_PATH`, `BUYER_PRODUCT_ID` |

The full walkthrough uses Keenable market research, CREEM checkout, the MCP buyer and the interactive demo store. The feature PRs track their integration. [Keenable #17](https://github.com/Firfal/arctic-express/pull/17), [CREEM #19](https://github.com/Firfal/arctic-express/pull/19), [MCP #24](https://github.com/Firfal/arctic-express/pull/24), [widget #29](https://github.com/Firfal/arctic-express/pull/29).

With those changes present, link the seeded products to your CREEM test store using `npx tsx --conditions=react-server src/features/checkout/seed-creem-products.ts`. For payment confirmations, expose `/api/creem/webhook` through a path-restricted tunnel and register the URL for `checkout.completed` in CREEM test mode. Open the [demo store](http://localhost:3000/store?adapter=http) or run `npm run buyer` in a second terminal for the scripted MCP buyer.

**Stack** · Next.js 16 App Router, React, TypeScript, Node.js, SQLite with better-sqlite3, CREEM and Keenable SDKs, Anthropic SDK or an OpenAI-compatible inference provider, MCP TypeScript SDK and Vitest.

## What the demo uses

The live path runs the repricing rule and seller decisions on the server, uses Keenable for market evidence and CREEM test mode for payment. The catalog and its costs are seeded. The buyer follows our own script. The merchant overview shows sample figures until it has matching market or negotiation data. Use the HTTP widget for a live take. The widget mock, where available, is a rehearsal fixture. The daily job runs from **Run now**. [Demo fixtures and limitations](FAKES.md).

Voice agents, auctions, group buying and a full protocol specification are outside this prototype's scope.

We want to define a negotiation protocol for agent purchases that CREEM could plug into its marketplace. Agreed offers and confirmed payments give merchants evidence of what buyers accept and what they actually pay.
