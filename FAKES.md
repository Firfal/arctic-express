# FAKES.md

Everything faked for the hackathon demo, so we can answer "is this live?" honestly. Rule from `AGENTS.md`: the agent-to-agent negotiation and the repricing decision run live; the periphery can be faked.

## Faked in the code

Add a row every time you fake something.

| What's faked | How | How we'd make it real |
|---|---|---|
| Joulu & Co. and Square desk | The storefronts use sample products, photos, stock copy, options and shipping promises. SQLite serves the catalog prices. The demonstration carts use local storage and purchases close through the live Creem test checkout in chat | Connect the storefront and catalog to a merchant's inventory and fulfillment system |
| Merchant overview `/admin/overview`, parts with no data yet | The page reads the database (`src/features/admin/overview/load.ts`): latest pricing run and its Keenable sources, negotiations, deals, payments; "Run now" calls `POST /api/pricing/run`. Until a run has competitor prices, the pricing half (KPIs, price chart, products) shows the sample in `data.ts`; until a negotiation exists, the negotiation half (list, revenue, buyer trends) does too | Nothing to change in the page: it switches to live data on its own once Keenable (#2) returns prices and the first negotiation is stored |
| Daily run | The run is started by a button today ("Run now"). There is no schedule | A scheduled job per store |

## Seeded or scripted in the demo

| What's faked | How | How we'd make it real |
|---|---|---|
| Store catalog | Seeded products, costs and margins | Import the merchant's Creem products |
| Overview history | Sample past days and negotiations (not measured results, not labelled on the page yet) until real data exists (`src/features/admin/overview/data.ts`) | Accumulate real runs and closed deals |
| Buyer agent | Our own test buyer agent over MCP, playing a buyer persona | Any MCP client can use the same endpoint; no third-party agent has been connected yet |
| Fallback on stage | `DEMO_MODE=1` enables the rehearsal replay page (labelled REPLAY: archived Keenable result, scripted dialogue, simulated payment) and the simulated payment receipt for seeded deals. It does not replay cached LLM or API responses | Not used when the live path works |
