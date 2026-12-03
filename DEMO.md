# DEMO.md

The exact click-by-click demo, about 2 minutes. This is the spec: build only what this script needs (see `AGENTS.md`).

Hackathon: NS27 Arctic Express, main track Creem × Keenable. Same script for the 2-minute YouTube video and for the 1:30 live pitch (cut step 5 live if short on time).

Three screens, always in this order: **the interface** (the merchant's dashboard), **the site** (the store with the chat), **the message feed** (the two agents talking over MCP). We start and end on the interface.

## Before going on stage

- `DEMO_MODE` on, cache warm: every LLM and API response of this script recorded once, replayable if the wifi drops.
- Seeded store: **Joulu & Co.** (open `/store/santa-suit.html` on the app). Hero product: the **deluxe velvet Santa Claus suit, 10-piece set** (`prod_demo_down_parka`, list €120, floor €79, deluxe competitors at about €190 to €340 on Keenable). Floor, costs and margin already set.
- Morning run already done, so the interface shows today's price changes and why. Seeded history for the past days.
- Tabs open, in order: (1) the interface `/admin/overview`, (2) the site `/store/santa-suit.html`, (3) the message feed `/live`.
- Lewis's phone: Instinct connected to the store's MCP server, brief ready: "Buy 2 deluxe Santa suits, best price, budget €200."
- Creem test card ready: `4111 1111 1111 1111`, any future date, any CVC.

## 1. The interface: what the agent did this morning (0:00 to 0:25)

- **Click:** nothing, start on the interface (`/admin/overview`).
- **See:** every product with its price, the price changes of the morning, and for each one why: the competitor prices Keenable found, with their sources. One product held at its floor: the agent refused to follow a competitor below it, and says so.
- **Say:** "This is the merchant's view. Every morning the agent checks every competitor, reprices every product within the margin floor, and explains each change."

## 2. The site: a customer haggles in the chat (0:25 to 0:50)

- **Click:** the site tab. Open the chat bubble on the Santa suit and type: "I'll take two suits if you cut me a deal."
- **See:** the store agent answers right away: a concession first (free shipping or a better price on the second suit), never below the floor. Leave the negotiation open.
- **Click:** back to the interface, reload.
- **See:** a negotiation in progress on the Santa suit.
- **Say:** "A human shopper negotiates with the store, 24/7, and the merchant sees it live."

## 3. The message feed: two agents negotiate (0:50 to 1:35)

- **Click:** the message feed tab (`/live`). On Lewis's phone, launch Instinct with its brief.
- **See:** the feed follows the new negotiation, transcribed from MCP: the buyer agent's tool calls and messages, the store agent's answers.
  - Instinct claims a competitor sells it cheaper. The store agent checks with Keenable and answers with the real competitor price and its source.
  - Instinct asks for the minimum price. The store agent can't reveal it: it doesn't know it. Each offer it makes is accepted or refused by the server.
  - A concession first, then a small move on price. The agents agree.
- **See:** the Creem checkout link is created by the server at the agreed price and appears in the feed and on the phone.
- **Say:** "Today shoppers send agents to compare prices. Tomorrow those agents will haggle. This store can answer: its agent checks every claim on the web, never goes below the floor, and closes the sale."

## 4. The sale (1:35 to 1:55)

- **Click:** the Creem link on the phone, pay with the test card.
- **See:** "Payment confirmed" in the feed (Creem webhook `checkout.completed`).
- **Click:** back to the interface, reload.
- **See:** the negotiation is now paid, and the sale shows in the negotiation revenue.
- **Say:** "Real Creem checkout, at the negotiated price. The model never writes the link; the server creates it after checking the floor."

## 5. Who pays (1:55 to 2:00)

- **See:** the interface header, or one slide: "€199/month".
- **Say:** "Independent stores with 50 to 500 products. €199 a month. It pays for itself in the first week."
