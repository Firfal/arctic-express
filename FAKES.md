# FAKES.md

Everything faked for the hackathon demo, so we can answer "is this live?" honestly. Rule from `AGENTS.md`: the agent-to-agent negotiation and the repricing decision run live; the periphery can be faked.

## Faked in the code

Add a row every time you fake something.

| What's faked | How | How we'd make it real |
|---|---|---|
| Joulu & Co. and Square desk | The storefronts use sample products, photos, stock copy, options and shipping promises. SQLite serves the catalog prices. The demonstration carts use local storage and purchases close through the live Creem test checkout in chat | Connect the storefront and catalog to a merchant's inventory and fulfillment system |
| Merchant overview `/admin/overview`, parts with no data yet | The page reads the database (`src/features/admin/overview/load.ts`): latest pricing run and its Keenable sources, negotiations, deals, payments; "Run now" calls `POST /api/pricing/run`. Until a run has competitor prices, the pricing half (KPIs, price chart, products) shows the sample in `data.ts`; until a negotiation exists, the negotiation half (list, revenue, buyer trends) does too | Nothing to change in the page: it switches to live data on its own once Keenable (#2) returns prices and the first negotiation is stored |
| "Runs every morning" on the overview | The run only happens when someone presses "Run now" | A daily cron job per store (see below) |
| Seller side of the chat, while the widget is on the mock adapter | `public/widget/adapters/mock.js`: scripted replies, sample competitor rows (example.com links), a made-up floor in the browser. `/store` uses it only while `POST /api/negotiations` answers 501; the chat header then shows a "mock" tag. | Nothing to do once #5 answers the negotiation routes: `/store` switches to the real API by itself. `?adapter=http` forces it. |
| Checkout and "paid", on the mock adapter only | `public/widget/mock-checkout.html`, a page with a "simulate payment" button | Creem checkout and webhook (#8): the widget reads the `checkout_link` message and the paid deal |
| Seller's answer "streaming" on the real adapter | The API answers whole; `adapters/http.js` reveals the text word by word | Stream `POST …/messages` (see `docs/widget.md`) |

## Probably faked (to confirm when built)

Move a row to the table above once it's in the code.

| What's faked | How | How we'd make it real |
|---|---|---|
| Store catalog | Seeded products, costs and margins | Import from Shopify or the merchant's Creem products |
| Report history | Seeded past days and past negotiations for the weekly numbers | Accumulate real daily runs and closed deals |
| Buyer agent "Instinct" | Our own buyer agent over MCP, playing a buyer persona | A real third-party personal agent connecting through MCP or WebMCP |
| Daily schedule | "Run now" button instead of a cron | A daily cron job per store |
| Network on stage | `DEMO_MODE` replays cached LLM, Keenable and Creem responses | Turn `DEMO_MODE` off |
