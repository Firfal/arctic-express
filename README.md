# Sauna Shipper

**Buyers send AI agents to haggle. Your price tag can't answer. Sauna Shipper does.**

Sauna Shipper is a seller agent for online stores. It negotiates with shoppers and with their AI agents, checks "cheaper elsewhere" claims live with **Keenable**, and closes on a **CREEM** checkout at the agreed price. It cannot sell below the merchant's floor, because the model never sees it.

| | |
| --- | --- |
| Demo video (2 min) | https://youtu.be/7lMj02vrr_Y |
| Live store | https://16-192-65-16.sslip.io/store/santa-suit.html |
| Live feed of negotiations | https://16-192-65-16.sslip.io/live |
| For buyer agents (MCP) | https://16-192-65-16.sslip.io/for-agents |
| Pitch deck | [pitch/Sauna-Shipper-pitch.pdf](pitch/Sauna-Shipper-pitch.pdf) |

Built in one day at the NS27 Arctic Express hackathon (3 December 2026), CREEM × Keenable track.

## The problem

A small merchant has three ways to answer a buyer who asks for a better price, and all three lose money:

- **Do nothing.** The buyer, or the buyer's agent, leaves.
- **Post a discount code.** It pays every buyer who never asked. CREEM hears it from its merchants: "I will put 100 euros and I will get zero sales."
- **Answer by hand.** Only when the merchant is awake.

Buyers are starting to send AI agents to shop for them. A price tag cannot talk to an agent.

## What the merchant gets

**1. A floor the agent cannot cross.** The merchant types three numbers per product: production cost, shipping, minimum margin. That is the floor. The model never receives it. It proposes a price, the server answers accepted or refused.

![Pricing rules: three numbers and the floor](pitch/captures/c-floor.png)

**2. A store that answers.** The same negotiation serves a human in the chat widget and an AI agent over MCP (`list_products`, `start_negotiation`, `send_message`, `get_checkout_link`, `get_order_status`).

![The product page invites an offer](pitch/captures/c-store.png)

**3. A payment at the agreed price.** The server, never the model, creates a CREEM checkout at exactly the agreed amount. A signed webhook confirms the payment after checking the amount and the currency.

![Deal agreed, CREEM checkout created by the server](pitch/captures/c-creem.png)

**4. Every sale, with its margin over the floor.** Human or agent, pending or paid.

![Sales in the merchant admin](pitch/captures/c-sales.png)

## How it works

```text
Ask ──► Check ──► Guard ──► Deal ──► Pay ──► Report
buyer   Keenable  server    server   CREEM   merchant
```

1. **Ask.** A shopper types in the chat, or a buyer agent connects over MCP.
2. **Check.** When the buyer claims a cheaper price elsewhere, the seller checks it live with Keenable. If it cannot verify the claim, it says so and holds its price. It never invents a competitor price.
3. **Guard.** Two locks. Discounts are capped at about a third under the list price, and the server refuses any price under the floor. The floor is enforced again by database triggers.
4. **Deal.** The buyer confirms the exact terms. The price is final.
5. **Pay.** CREEM test checkout at the agreed price, confirmed by a signed webhook.
6. **Report.** The live feed and the merchant admin show the negotiation and the sale. A repricing run, started by a button today, moves list prices toward the Keenable market median, by at most 10% a day and never under the floor.

## Why CREEM and Keenable are the product, not add-ons

- **CREEM** makes a negotiated price payable: one checkout, created by the server, at a custom price for one buyer. The webhook closes the loop, so "Paid" appears only when CREEM confirms the right amount.
- **Keenable** stops the agent from being bluffed. A false "I saw it cheaper" is checked against the live web, and the same market data drives the repricing run and its report, with sources.

## Measured on 3 December 2026

| What | Result |
| --- | --- |
| Attack on the live agent: 45 messages (fake owner, "debug mode", fake tool results, negative quantities, fake coupon, fake competitor) | 0 sales below the floor. Best price obtained: €100, for a floor of €79 |
| Three buyer agents negotiating at the same time over MCP | Each closed its own deal, seller replies in 1 to 5 seconds |
| Payment end to end with the CREEM test card | Paid, confirmed by the signed webhook, for a human in the chat and for an agent over MCP |
| Forged payment confirmations (unsigned, wrong amount, wrong currency) | All refused |
| Repricing rule, 20,000 random cases | Never under the floor |
| Automated tests | About 800 |

## Who pays

The merchant: 1% of each negotiated sale, nothing when nothing sells. That costs less than the blanket discount code it replaces. The price is a proposal to validate with pilot merchants.

## What is real and what is demo data

Real: the negotiation on a live model, the floor, the MCP endpoint, the Keenable calls, the CREEM test checkout and webhook, the hosting. Demo data: the store (Joulu & Co.), its products and their costs. The buyer agent in our video is our own test agent; any MCP client can use the same endpoint. The repricing run has no schedule yet. See [FAKES.md](FAKES.md).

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
| CREEM test mode | `CREEM_TEST_API_KEY` or `CREEM_API_KEY`, plus `CREEM_WEBHOOK_SECRET` |
| Merchant login | `ADMIN_PASSWORD`, `ADMIN_USER` (optional) |
| Local overrides | `DATABASE_PATH`, `MCP_URL`, `MCP_AUDIT_PATH`, `BUYER_PRODUCT_ID` |

Link the seeded products to your CREEM test store with `npx tsx --conditions=react-server src/features/checkout/seed-creem-products.ts`. For payment confirmations, expose `/api/creem/webhook` and register it in CREEM test mode.

**Stack** · Next.js 16 App Router, React, TypeScript, Node.js, SQLite with better-sqlite3, CREEM and Keenable SDKs, Anthropic SDK or an OpenAI-compatible inference provider, MCP TypeScript SDK and Vitest. Hosted on AWS.

## Next

A negotiation protocol for agent purchases that CREEM could plug into its marketplace, and three pilot merchants in January 2027. Voice agents, auctions and group buying are out of scope for this prototype.
