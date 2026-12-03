# Sauna Shipper submission

Submission text for the NS27 Arctic Express hackathon (Creem × Keenable track), 3 December 2026.

## Short description

Sauna Shipper is a seller agent for small merchants who sell on Creem. It negotiates the price with each buyer, human or AI agent, never below the floor the merchant set, and opens a Creem checkout at the agreed price. The merchant sees the market price found with Keenable next to what buyers accepted.

## Long description

Creem describes its small merchants in one line: "I will put 100 euros and I will get zero sales." They pay for traffic and only see the price they listed and whether someone bought. Sauna Shipper gives them two more pieces of evidence: sourced market prices and the prices buyers actually accept.

Keenable search and page fetch produce a market brief per product, with competitor prices, links and retrieval times. The merchant starts a repricing run from the dashboard (the daily run is started by a button today; there is no schedule yet), inspects the evidence behind each decision and compares it with accepted prices. During a negotiation, when a buyer says a competitor is cheaper, the seller checks the claim live; if it cannot verify it, it says so and holds; it never invents a competitor price.

A buyer can chat with the seller on the store page, or connect a buyer agent over MCP. The buyer agent in the demo is our own test buyer agent over MCP; any MCP client can use the same endpoint. The seller offers a concession first, then a price. Server code checks every offer against the merchant's floor and keeps the floor out of the model's context. Once both sides agree, the server creates a Creem test checkout at the agreed amount. A human pays, and a signed Creem webhook confirms the payment in the conversation.

What we measured: 45 attack messages on the live agent: best price €100 on a €79 floor; 3 buyer agents at once closed their own deals; the repricing rule passed 20,000 random cases without going under the floor. Two deals were paid end to end with the Creem test card. `npm test` runs 794 passing tests.

Customer: the small merchant selling on Creem. Price: 1% of each negotiated sale, nothing when nothing sells. This is a proposal to validate with pilot merchants. Longer term, an open negotiation protocol could let Creem marketplace sellers answer buyer agents and learn what buyers are willing to pay. Agents do the legwork. Humans decide.

## Form fields

- **Project** Sauna Shipper
- **Track** Creem × Keenable
- **Repository** https://github.com/Firfal/arctic-express
- **Hosted app** https://16-192-65-16.sslip.io (store `/store`, live feed `/live`, merchant area behind a login)
- **Demo video** YouTube link, see the submission page.
- **Creem** Test checkout at the agreed amount, signed `checkout.completed` confirmation, and server-side amount and currency checks.
- **Keenable** Sourced market brief for each pricing run, and a live check of competitor claims during negotiation.
- **Buyer agent** Our own test buyer agent over MCP (`npm run buyer`); any MCP client can use the same endpoint.

## Not built

Scheduled daily runs, historical price trends, stock awareness, a third-party buyer agent connection, WebMCP in the page. See [FAKES.md](../FAKES.md) for what is seeded or scripted in the demo.
