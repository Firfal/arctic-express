# FAKES.md

Everything faked for the hackathon demo, so we can answer "is this live?" honestly. Rule from `AGENTS.md`: the agent-to-agent negotiation and the repricing decision run live; the periphery can be faked.

## Faked in the code

Add a row every time you fake something.

| What's faked | How | How we'd make it real |
|---|---|---|
| Seller side of the chat, when the widget runs with `adapter: "mock"` | `public/widget/adapters/mock.js`: scripted replies, sample competitor rows (example.com links), a made-up floor in the browser. The chat header shows a "mock" tag. | Set `adapter: "http"` (the default) once the negotiation API of #5 answers the routes in `docs/widget.md` |
| Checkout and "paid", on the mock adapter only | `public/widget/mock-checkout.html`, a page with a "simulate payment" button | Creem checkout and webhook (#8) through the `checkout` and `payment` events |
| Buyer agent on the demo store page | Fixed lines in `public/demo-store/index.html`, driving the real agent API (`window.NegotiationChat`) | Our buyer agent over MCP (#7), or a third-party agent over WebMCP |

## Probably faked (to confirm when built)

Move a row to the table above once it's in the code.

| What's faked | How | How we'd make it real |
|---|---|---|
| Store catalog | Seeded products, costs and margins | Import from Shopify or the merchant's Creem products |
| Report history | Seeded past days and past negotiations for the weekly numbers | Accumulate real daily runs and closed deals |
| Buyer agent "Instinct" | Our own buyer agent over MCP, playing a buyer persona | A real third-party personal agent connecting through MCP or WebMCP |
| Daily schedule | "Run now" button instead of a cron | A daily cron job per store |
| Network on stage | `DEMO_MODE` replays cached LLM, Keenable and Creem responses | Turn `DEMO_MODE` off |
