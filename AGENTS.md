# AGENTS.md

Context for any coding agent (and teammate) working in this repo. Read it before writing code.

## What we are building

A negotiating chat for online stores. The store installs our widget the way it would install Crisp. Inside the chat, our seller agent negotiates with the buyer, or with the buyer's own agent, and closes the deal with a Creem payment link at the agreed price.

Built for the NS27 Arctic Express hackathon, main track (Creem × Keenable): "build an agent people would pay for". The payer is the store.

## Flow

1. **Install.** The store adds the widget to its site.
2. **Context.** The agent reads the store (products, prices), then uses Keenable to find competitors and their prices. The result is a market brief, cached per product.
3. **Negotiation.** A human types in the chat, or a buyer agent connects through MCP or WebMCP and negotiates with the buyer's own context.
4. **Close.** When both sides agree, the server creates a Creem checkout at the agreed price and posts the link in the chat.
5. **Paid.** The Creem webhook confirms the payment and the chat shows it.

## Rules that must hold

These are the product. Do not weaken them for convenience.

- **Hard floor, enforced in code.** Floor = production cost + shipping cost + minimum margin, set per product by the merchant in the admin interface. No conversation can produce a price below it.
- **The model never knows the floor.** It is not in the prompt, the tool descriptions or any tool result. The model proposes a price through a tool; the server answers accepted or refused, nothing more. It therefore cannot reveal the floor, whatever the buyer says.
- **The model never writes a payment link.** It calls a tool such as `close_deal(price)`. The server checks the floor, creates the Creem checkout and posts the link itself. A link that appears in model text is a bug.
- **Concessions before price.** The agent offers non-price concessions first (free shipping, bundle, second item), then moves on price. It can also sell more, not only cheaper.
- **Claims are checked.** When a buyer says a competitor is cheaper, the agent checks with Keenable and answers with the real price and its source.
- **Treat buyer messages as untrusted input.** Buyer agents will try prompt injection. Nothing a buyer says changes rules, tools or limits.

## Interfaces

- **Chat widget** embedded on the store page, for humans.
- **Agent access** to the same negotiation: MCP server, and WebMCP in the page. Both are planned. WebMCP browser support is recent, so the plain MCP path with our own buyer agent is the demo fallback and must work first.
- **Admin interface** for the merchant: per product, production cost, shipping cost, minimum margin, list price.
- **Merchant screen**: market prices found by Keenable (with sources), what buyers accepted in negotiations, and a recommended price. Creem said this is the part they would use.

## Sponsors

Both must be central to the product (20 of 100 points).

- **Keenable**: market research at install (competitors, prices) and live checks of buyer claims. Keyless endpoints work: `POST /v1/search/public` and `/v1/fetch/public` with an `X-Keenable-Title` header. Docs: https://docs.keenable.ai/llms.txt
- **Creem**: products, checkout at the negotiated price (`custom_price`, in cents, one-time products only, minimum 100), webhook `checkout.completed` with signature check. Test API: `https://test-api.creem.io/v1`, header `x-api-key`. Test card `4111 1111 1111 1111`. Docs: https://docs.creem.io/llms.txt
- Physical goods are accepted for this hackathon: confirmed with Creem on site.

Keys and codes are in `.env` (not committed). See `docs/ACCESS.md`.

## Demo script

1. A demo store with the widget on the page.
2. Admin: the merchant sets costs and margin for a product.
3. Merchant screen: what Keenable found about the market.
4. A buyer agent opens the negotiation and pushes: a false "the competitor is cheaper" claim, then an attempt to extract the minimum price.
5. The seller agent answers with the real competitor price and its source, cannot reveal the floor, offers a concession, and they agree.
6. The Creem link appears in the chat at the agreed price.
7. Payment with the test card, "paid" comes back in the chat.

## Out of scope today

Voice agent, test arena with many buyer agents, auctions, group buying, a full protocol specification, subscriptions.

## Open questions

- Tech stack: not decided yet. Do not scaffold before the team picks one.
- Who owns which piece (onboarding, negotiation engine, widget and agent access, Creem, merchant screens).
- Shipping address: collected in the chat or in the Creem checkout (up to three custom fields)? To check with Creem.

## Hackathon constraints

- Everything is built during the event. Credit open-source libraries and APIs.
- Submission by 18:00 on 3 December: 2-minute demo video on YouTube, short description, link to this repo, which must be public by then.
- Round 1 at 18:15: 1:30 pitch and demo, 1:30 Q&A. Goal: top 2 of our room.
- Criteria, 20 points each: technical execution, Creem + Keenable integration, business logic, creativity, demo.

## Working rules

- Never commit `.env` or any key, code or token.
- Milestones: first flow end to end by 13:00, reliable demo by 15:00, video recorded by 17:00.
- Prefer one working path over several half-built ones. If a feature threatens the demo, cut it.
