# Chat widget and agent access (issues #6, #9, part of #7)

The widget is an embeddable script, like Crisp: plain static files, no build step, no dependencies. Next.js serves them from `public/widget/` as they are, and any other site can load them from our host.

```
public/widget/widget.js            loader: the one script a store installs
public/widget/index.html           chat UI, runs inside an iframe (no CSS/JS clash with the store)
public/widget/chat.js|css          rendering only, no pricing logic
public/widget/icons.js             inlined Lucide icons
public/widget/adapters/http.js     the real backend: negotiation routes of src/lib/contract.ts
public/widget/adapters/mock.js     scripted seller for development (FAKES.md)
public/widget/mock-checkout.html   stands in for Creem while on the mock
public/widget/demo/                a third-party store page with no backend (mock only)
src/features/widget/ChatWidget.tsx        mounts the widget in a React page
src/features/widget/BuyerAgentConsole.tsx scripted buyer agent for the demo (FAKES.md)
src/app/store/page.tsx             minimal demo page for the widget (one product from SQLite); not a store
```

## Design

The look comes from the team's Lovable prototype (tokens, sizes, card shapes, copy tone), rewritten as plain CSS in `chat.css`. None of the prototype's mock state or its React/Tailwind/shadcn stack is used. Icons are Lucide paths inlined in `public/widget/icons.js`. The prototype's fashion-store page, branding and copy are not used: the widget takes its name, colour, logo, tagline and starters from the merchant's config, and `/store` is only a test page.

## Run it

```
npm run db:seed && npm run dev
```

- http://localhost:3000/store : the demo store. Add `?product=prod_…` for another product.
- `&agent=1` starts the scripted buyer agent, `&reset=1` forgets the conversation.
- `&adapter=http` or `&adapter=mock` forces the backend. The default on `/store` is `http`, the real API. `&adapter=auto` is the real API with the mock as a fallback only while `POST /api/negotiations` answers `501 not_implemented`. The chat header shows a **mock** tag whenever the mock is answering.
- `&negotiation=neg_…` opens the chat on a negotiation started elsewhere and follows it live. This is the split screen of `DEMO.md` step 1: a buyer agent negotiates over MCP, the store page shows it.
- http://localhost:3000/widget/demo/index.html : the widget on a plain HTML page, product read from JSON-LD, no backend.

## Install on a store

```html
<script>
  window.NegotiationChatConfig = { websiteId: "store_demo" };
</script>
<script src="https://our-host/widget/widget.js" async></script>
```

or in one tag: `<script src="https://our-host/widget/widget.js" data-product-id="prod_…" async></script>`

| Option | Default | What it does |
|---|---|---|
| `websiteId` | `"demo"` | The store. Namespaces the saved session. |
| `product` | auto | `{ id, name, priceCents, currency, image }`. If absent, read from the page: JSON-LD `Product` (`sku`), then `[data-product-id]`, then `og:`/`product:` meta tags. Only `id` matters to the API; the rest is shown until the server answers. |
| `apiUrl` | `<widget origin>/api` | Base URL of the API. |
| `adapter` | `"http"` | `"mock"`, or `"auto"` (see above). |
| `brand` | `{}` | `{ name, color, logo, tagline, placeholder }`. |
| `position` | `"right"` | Or `"left"`. |
| `open` | remembered | `true` opens the chat on load. |
| `negotiationId` | none | Attach to an existing negotiation instead of opening one. |
| `buyerLabel` | none | Sent as `buyerLabel` when the negotiation starts. |
| `sessionId` | generated | Kept in the store page's `localStorage`. The negotiation id is saved per session and product, so a reload resumes the conversation. |
| `starters` | three defaults | Up to four strings shown as quick-start questions on the welcome screen. |
| `webmcp` | `true` | `false` skips WebMCP tool registration. |
| `agentDemo` | `false` | `true` adds a "Preview agent negotiation" button to AI Connect; it emits an `agent_demo` event for the page to run its own buyer agent (the demo store does). |

## Agent access from the page (WebMCP)

Humans and agents use the same negotiation: every call below goes through the same adapter, to the same routes. An agent that speaks first opens the negotiation with `buyerKind: "agent"`, `channel: "webmcp"`.

`window.NegotiationChat`, each method returning a promise:

| Method | WebMCP tool | Result |
|---|---|---|
| `getProduct()` | `negotiation_get_product` | product |
| `startNegotiation()` | `negotiation_start` | state |
| `sendMessage({ text })` | `negotiation_send_message` | turn |
| `submitOffer({ priceCents, quantity?, message? })` | `negotiation_submit_offer` | turn |
| `acceptOffer({ offerId? })` | `negotiation_accept_offer` | turn |
| `getCheckout()` | `negotiation_get_checkout` | checkout or `null` |
| `getPaymentStatus()` | `negotiation_get_payment_status` | `{ status }` |

Also `open()`, `close()`, `toggle()`, `getState()`, `reset()`, `on(eventType, fn)` and `tools` (descriptors with JSON schemas).

- **turn** = `{ negotiationId, reply, offer, market, checkout, payment }`: what the seller answered to this one input.
- The API takes buyer input as text only, so `submitOffer` and `acceptOffer` are sent as a sentence ("I can offer €79.00 per unit for 2.").
- When the browser has `navigator.modelContext.registerTool`, the loader registers the seven tools. Tested by installing an object with that method before the page loads and calling each tool's `execute` (product, message, offer, accept, payment status): the negotiation is recorded as `buyerKind: "agent"`, `channel: "webmcp"`. **Not tested with a browser's own WebMCP implementation:** Chrome 158 as installed here does not expose `navigator.modelContext`.
- The **MCP server** (`/api/mcp`) belongs to issue #7 (branch `issue-7-mcp`) and is not built here. The AI Connect tab only shows its endpoint and tool names (`list_products`, `start_negotiation`, `send_message`, `get_negotiation`, `get_checkout_link`, `get_order_status`); keep that list in step with the server.

## How the widget uses the contract

`adapters/http.js` is the only file that knows the routes:

| Call | When |
|---|---|
| `GET /api/negotiations/[id]` | On load if a negotiation id is saved or given; then every 2 s (paid state, messages from an MCP agent) |
| `POST /api/negotiations` `{ productId, buyerKind, channel, buyerLabel? }` | First time the chat opens |
| `POST /api/negotiations/[id]/messages` `{ text, clientMessageId }` | Each buyer message |
| `GET /api/market-briefs/[productId]` | Once, for the market card |

What it shows from a `NegotiationView`:

- `messages` of kind `text`: chat bubbles, as plain text. Text is never turned into links, so a URL written by the model is not clickable.
- Offer cards with **Accept offer** and **Make a counteroffer**: the contract has no offer message yet, so `http.js` reads them from the seller's text. This is safe because the engine refuses any reply that quotes an amount the server did not accept (`reviewSellerText`), so an amount under the list price is a price the buyer can have. Savings, order totals and the market brief's competitor prices are filtered out. Both buttons only send a sentence; the server closes the deal or not.
- `deal`: the accepted offer card (list price, agreed price, savings, concessions, total).
- a `deal` without `checkoutUrl`: "The payment link is being prepared…", until the link arrives on a later poll.
- the `checkout_link` message: the "Pay securely with Creem" button, from `checkoutUrl` only.
- the `payment_confirmed` message, or `deal.status === "paid"`: the paid state.
- Market card: the contract has no structured evidence on a message yet, so when the buyer asks about competitors, or a seller message names one found in the product's market brief, the widget shows that brief's prices and source links once. The brief's `summary` is pricing advice for the merchant and is never shown.

Nothing in the widget knows or computes a floor.

## Integration status: what is real, what was simulated

Update, merge with `main` (branch `issue-6-integration`): the market brief (#2), the Creem checkout and webhook (#8) and the MCP server (#7) are now on `main` and in this branch, so the "Still needed" column below is history except for the keys. After the merge, checked against a local server without a model key: `/store` renders, the HTTP adapter opens a negotiation (`channel: "widget"`) and posts a message; the engine fails closed (503) and the chat shows its message with a Retry. A full negotiation with a real model, a real Creem link and the paid state were not re-run after the merge.

Before the merge, this branch contained an older `main` only. The checks below ran on a local, throwaway merge of this branch with the open pull requests #17 and #27 (market brief), #19 and #28 (Creem checkout) and #24 (MCP server). That merge was never pushed.

| Integration | Real in the test | Simulated in the test | Still needed |
|---|---|---|---|
| Seller engine (#5, on `main`) | Routes, engine, price guard, store: concession, lower price, counteroffer, deal; offer cards and the accepted deal render | The language model: a scripted stand-in speaking the OpenAI-compatible wire format | `ANTHROPIC_API_KEY`, or `NEGOTIATION_MODEL_PROVIDER=openai-compatible` with its key, in `.env` |
| Keenable brief (#2) | Keenable search with a real key, brief stored by a pricing run, market card with live prices and source links | Nothing | PR #17 merged. On `main`, `GET /api/market-briefs/[productId]` answers 501 and the chat has no market card |
| Creem payment (#8) | Webhook handler and signature check: a `checkout.completed` event turns the card to "Payment successful." within one poll | The event was signed locally with a test secret by #8's own script; the checkout id and URL were written into the test database by hand | PR #19 merged, `CREEM_API_KEY` and `CREEM_WEBHOOK_SECRET`. Creating a real checkout link was **not** tested |
| MCP server (#7) | `npm run buyer` over `/api/mcp`; `/store?negotiation=neg_…` shows that conversation live as agent-to-agent | The model, as above | PR #24 merged. On `main`, `/api/mcp` answers 501. AI Connect lists that server's six tool names: keep them in step |
| WebMCP | The seven tools: registration and each `execute`, recorded as `buyerKind: "agent"`, `channel: "webmcp"` | `navigator.modelContext` itself: an object with `registerTool` installed before page load | A browser that ships WebMCP |
| Script-tag install | A plain HTML page on another origin (product in JSON-LD, custom brand and starters) loads `widget.js` from our host and negotiates, no CORS setup; a reload resumes | The model, as above | Nothing |

On the mock adapter (`&adapter=mock`) everything is simulated in the browser, as logged in `FAKES.md`.

## Proposed additions to the contract (to discuss on #5 and #11)

None of these block the demo. Each makes a part of the UI that already exists light up; `http.js` already reads them if present.

1. **Offers as data.** A message of kind `"offer"` with `offer: { unitPriceCents, quantity, concessions: ConcessionKind[] }`, written by the server when `propose_price` is accepted. Today an offer is only a sentence and the widget reads the price out of it (see above); as data it would also carry the quantity and the concessions exactly.
2. **Evidence as data.** A message of kind `"market_evidence"` with `competitorPrices: CompetitorPrice[]`, written by the server with the result of `check_competitor_claim`. It would replace the name-matching described above and show the live check, not the cached brief.
3. **Echo `clientMessageId`** on `Message`. The widget draws the buyer's message at once and currently matches the server's copy by text.
4. **Streaming** (optional): `POST …/messages` answering `text/event-stream`. Today the answer arrives whole and the widget reveals it word by word.
5. **Who is asking** (optional): the hackathon brief for the widget mentions sending the website id, session id and page URL. `StartNegotiationRequest` has no such fields and the demo does not need them, so the widget does not send them.

## Notes

- Same origin: the iframe is served by our app, so its API calls need no CORS, whatever site embeds the widget.
- On the mock, the conversation lives in the browser's `localStorage`. If the store page and our host are different sites, browsers partition that storage and the mock checkout tab cannot mark the chat as paid. The real adapter is not affected.
