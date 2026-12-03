# FAKES.md

Everything faked for the hackathon demo, so we can answer "is this live?" honestly. Rule from `AGENTS.md`: the agent-to-agent negotiation and the repricing decision run live; the periphery can be faked.

## Faked in the code

Add a row every time you fake something.

| What's faked | How | How we'd make it real |
|---|---|---|
| Seller side of the chat, while the widget is on the mock adapter | `public/widget/adapters/mock.js`: scripted replies, sample competitor rows (example.com links), a made-up floor in the browser. `/store` uses it only while `POST /api/negotiations` answers 501; the chat header then shows a "mock" tag. | Nothing to do once #5 answers the negotiation routes: `/store` switches to the real API by itself. `?adapter=http` forces it. |
| Checkout and "paid", on the mock adapter only | `public/widget/mock-checkout.html`, a page with a "simulate payment" button | Creem checkout and webhook (#8): the widget reads the `checkout_link` message and the paid deal |
| Buyer agent on the store page | `src/features/widget/BuyerAgentConsole.tsx`: fixed lines and simple bidding, driving the widget's real agent API (`window.NegotiationChat`) | Our buyer agent over MCP (#7), or a third-party agent over WebMCP |
| Seller's answer "streaming" on the real adapter | The API answers whole; `adapters/http.js` reveals the text word by word | Stream `POST …/messages` (see `docs/widget.md`) |
| Store page details | The product illustration in `src/app/store/page.tsx` is drawn when the catalog has no image; the page is a test page for the widget, not a store | Real catalog fields |

## Probably faked (to confirm when built)

Move a row to the table above once it's in the code.

| What's faked | How | How we'd make it real |
|---|---|---|
| Store catalog | Seeded products, costs and margins | Import from Shopify or the merchant's Creem products |
| Report history | Seeded past days and past negotiations for the weekly numbers | Accumulate real daily runs and closed deals |
| Buyer agent "Instinct" | Our own buyer agent over MCP, playing a buyer persona | A real third-party personal agent connecting through MCP or WebMCP |
| Daily schedule | "Run now" button instead of a cron | A daily cron job per store |
| Network on stage | `DEMO_MODE` replays cached LLM, Keenable and Creem responses | Turn `DEMO_MODE` off |
