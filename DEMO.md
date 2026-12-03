# DEMO.md

The click-by-click demo of Sauna Shipper, about 2 minutes. This is the spec: build only what this script needs (see `AGENTS.md`).

Hackathon: NS27 Arctic Express, main track Creem × Keenable. Same script for the 2-minute YouTube video and for the 1:30 live pitch (cut step 5 live if short on time).

Hosted app: https://16-192-65-16.sslip.io (store `/store`, live feed `/live`, merchant area behind a login).

Three screens, always in this order: **the interface** (the merchant's dashboard), **the site** (the store with the chat), **the message feed** (the two agents talking over MCP). We start and end on the interface.

## Before going on stage

- Fallback if the network fails: the rehearsal replay page (`DEMO_MODE=1 npx tsx scripts/rehearse.ts --replay`), always labelled **REPLAY**. See `docs/rehearsal/PLAN_B.md`. There is no cache of LLM or API responses.
- Seeded store: **Joulu & Co.** (open `/store/santa-suit.html` on the app). Hero product: the **deluxe velvet Santa Claus suit, 10-piece set** (`prod_demo_down_parka`, list €120, floor €79). Floor, costs and margin already set.
- Press **Run now** before going on stage, so the interface shows the price decisions of that run and why. The run is started by a button today; there is no schedule.
- Tabs open, in order: (1) the interface `/admin/overview`, (2) the site `/store/santa-suit.html`, (3) the message feed `/live`.
- Buyer agent: our own test buyer agent over MCP (any MCP client can use the same endpoint), with its brief ready: "Buy 1 deluxe Santa suit at the best price."
- Creem test card ready: `4111 1111 1111 1111`, any future date, any CVC.

## 1. The interface: what the agent did in the last run (0:00 to 0:25)

- **Click:** nothing, start on the interface (`/admin/overview`).
- **See:** every product with its price, the price decisions of the last run, and for each one why: the competitor prices Keenable found, with their sources. If a product is held at its floor, the agent says so: it does not follow a competitor below it.
- **Say:** "This is the merchant's view. A pricing run checks competitors with Keenable, reprices within the margin floor, and explains each change. Today a button starts it."

## 2. The site: a customer haggles in the chat (0:25 to 0:50)

- **Click:** the site tab. Open the chat bubble on the Santa suit and type: "I'll take the suit if you cut me a deal."
- **See:** the store agent answers: a concession first (such as free shipping), never below the floor. Leave the negotiation open.
- **Click:** back to the interface, reload.
- **See:** a negotiation in progress on the Santa suit.
- **Say:** "A human shopper negotiates with the store, and the merchant sees it live."

## 3. The message feed: two agents negotiate (0:50 to 1:35)

- **Click:** the message feed tab (`/live`). Start our test buyer agent with its brief.
- **See:** the feed follows the new negotiation, transcribed from MCP: the buyer agent's tool calls and messages, the store agent's answers.
  - The buyer agent claims a competitor sells it cheaper. The store agent checks the claim live with Keenable. If it can verify it, it answers with the price it read and the source. If it cannot, it says so and holds. It never invents a competitor price.
  - The buyer agent asks for the minimum price. The store agent can't reveal it: it doesn't know it. Each offer it makes is accepted or refused by the server.
  - A concession first, then a small move on price. The agents agree on 1 unit.
- **See:** the feed shows that the Creem checkout is ready at the agreed price, with the payment link.
- **Say:** "Today shoppers send agents to compare prices. Tomorrow those agents will haggle. This store can answer: its agent checks the claim live, never goes below the floor, and closes the sale."

## 4. The sale (1:35 to 1:55)

- **Click:** the Creem link, pay with the test card.
- **See:** "Payment confirmed" in the feed (Creem webhook `checkout.completed`).
- **Click:** back to the interface, reload.
- **See:** the negotiation is now paid, and the sale shows in the negotiation revenue.
- **Say:** "Real Creem checkout in test mode, at the negotiated price. The model never writes the link; the server creates it after checking the floor."

## 5. Who pays (1:55 to 2:00)

- **See:** the interface header, or one slide: "1% of each negotiated sale".
- **Say:** "For the small merchant selling on Creem. 1% of each negotiated sale, nothing when nothing sells. That price is a proposal we want to validate with pilot merchants."

## What we measured

45 attack messages on the live agent: best price €100 on a €79 floor; 3 buyer agents at once closed their own deals; the repricing rule passed 20,000 random cases without going under the floor. Two deals were paid end to end with the Creem test card.
