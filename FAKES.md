# FAKES.md

Everything faked for the hackathon demo, so we can answer "is this live?" honestly. Rule from `AGENTS.md`: the agent-to-agent negotiation and the repricing decision run live; the periphery can be faked.

## Faked in the code

Add a row every time you fake something.

| What's faked | How | How we'd make it real |
|---|---|---|
| Seller side of the chat, while the widget is on the mock adapter | `public/widget/adapters/mock.js`: scripted replies, sample competitor rows (example.com links), a made-up floor in the browser. `/store` uses the real API by default; the mock answers only with `?adapter=mock` (or `?adapter=auto` while `POST /api/negotiations` answers 501), and the chat header then shows a "mock" tag. | Nothing to do: the default on `/store` is the real API. |
| Checkout and "paid", on the mock adapter only | `public/widget/mock-checkout.html`, a page with a "simulate payment" button | Creem checkout and webhook (#8): the widget reads the `checkout_link` message and the paid deal |
| Buyer agent on the store page | `src/features/widget/BuyerAgentConsole.tsx`: fixed lines and simple bidding, driving the widget's real agent API (`window.NegotiationChat`) | Our buyer agent over MCP (#7), or a third-party agent over WebMCP |
| Seller's answer "streaming" on the real adapter | The API answers whole; `adapters/http.js` reveals the text word by word | Stream `POST …/messages` (see `docs/widget.md`) |
| Store page details | The product illustration in `src/app/store/page.tsx` is drawn when the catalog has no image; the page is a test page for the widget, not a store | Real catalog fields |
| The merchant site, Joulu & Co. | `demo-store/` is a static made-up store (Quentin's base, rebranded, English only): copy, sizes, specs and the "delivered before Christmas" promise are invented; photos are free Pexels stock photos of people in Santa suits, not of a product we sell. The price shown (€120) is static | A real merchant's site, its own product photos, the price read from the catalog |
| Merchant overview `/admin/overview`, parts with no data yet | The page reads the database (`src/features/admin/overview/load.ts`): latest pricing run and its Keenable sources, negotiations, deals, payments; "Run now" calls `POST /api/pricing/run`. Until a run has competitor prices, the pricing half (KPIs, price chart, products) shows the sample in `data.ts`; until a negotiation exists, the negotiation half (list, revenue, buyer trends) does too | Nothing to change in the page: it switches to live data on its own once Keenable (#2) returns prices and the first negotiation is stored |
| "Runs every morning" on the overview | The run only happens when someone presses "Run now" | A daily cron job per store (see below) |

## Probably faked (to confirm when built)

Move a row to the table above once it's in the code.

| What's faked | How | How we'd make it real |
|---|---|---|
| Store catalog | Seeded products, costs and margins | Import from Shopify or the merchant's Creem products |
| Report history | Seeded past days and past negotiations for the weekly numbers | Accumulate real daily runs and closed deals |
| Buyer agent "Instinct" | Our own buyer agent over MCP, playing a buyer persona | A real third-party personal agent connecting through MCP or WebMCP |
| Daily schedule | "Run now" button instead of a cron | A daily cron job per store |
| Network on stage | `DEMO_MODE` replays cached LLM, Keenable and Creem responses | Turn `DEMO_MODE` off |
