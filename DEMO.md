# DEMO.md

The exact click-by-click demo, about 2 minutes. This is the spec: build only what this script needs (see `AGENTS.md`).

Hackathon: NS27 Arctic Express, main track Creem × Keenable. Same script for the 2-minute YouTube video and for the 1:30 live pitch (cut step 5 live if short on time).

## Before going on stage

- `DEMO_MODE` on, cache warm: every LLM and API response of this script recorded once, replayable if the wifi drops.
- Seeded store: **Joulu & Co.** (`demo-store/`, served on port 8791, chat bubble from the app). Hero product: the **deluxe velvet Santa Claus suit, 10-piece set** (`prod_demo_down_parka`, list €120, floor €79, deluxe competitors at about €190 to €340 on Keenable). Floor, costs and margin already set.
- Seeded history for the report (past days, past negotiations).
- Tabs open, in order: (1) store page with the widget + buyer agent view, (2) Creem checkout (opens from the chat), (3) admin dashboard, (4) daily report.
- Creem test card ready: `4111 1111 1111 1111`, any future date, any CVC.

## 1. Wow: two agents haggle live (0:00 to 0:40)

- **Click:** on the store page, start the buyer agent (Instinct) with its brief: "Buy 2 deluxe Santa costumes, best price, budget €200."
- **See:** split screen, buyer agent on the left, store agent on the right. Offers and counter-offers stream in live.
  - The buyer agent claims "the competitor sells it cheaper". The store agent checks with Keenable and answers with the real competitor price and a link to the source.
  - The buyer agent asks for the minimum price. The store agent can't reveal it: it doesn't know it. Each offer it makes is accepted or refused by the server.
  - The store agent offers a concession first (free shipping, or a second item), then moves a little on price. Deal agreed.
- **See:** the server posts the Creem checkout link in the chat, at the agreed price.
- **Say:** "Today your customers send AI agents to compare prices. Tomorrow those agents will haggle. This store can answer: its agent checks every claim on the web, never goes below the floor, and closes the sale."

## 2. Paid (0:40 to 0:55)

- **Click:** the Creem link, pay with the test card.
- **See:** the chat shows "Paid" (Creem webhook `checkout.completed`).
- **Say:** "Real Creem checkout, at the negotiated price. The model never writes the link; the server creates it after checking the floor."

## 3. Visible agent work: the morning run (0:55 to 1:30)

- **Click:** admin dashboard. Show the hero product line: production cost, shipping, minimum margin, list price. Then click **Run now**.
- **See:** the daily run replays step by step: Keenable searches per product, competitor prices found (with sources), the new list prices with the reason for each change. One product hits its floor: the agent refuses to follow a competitor below it, and says so.
- **Say:** "Every morning it does what the owner does by hand once a month: check every competitor, reprice every product, explain every change."

## 4. Money moment: the report (1:30 to 1:50)

- **Click:** the daily report.
- **See:** "23 prices changed, +€1,840 margin this week, 4 deals closed by negotiation that would have been lost", with the list of changes and their sources.
- **Say:** "Two margin points on a million euros of revenue is twenty thousand euros a year."

## 5. Who pays (1:50 to 2:00)

- **See:** one slide or the dashboard header: "€199/month".
- **Say:** "Independent stores with 50 to 500 products. €199 a month. It pays for itself in the first week."
