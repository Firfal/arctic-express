# Chat widget and agent access (issues #6, #7, #9)

The widget is an embeddable script, like Crisp: plain static files, no build step, no dependencies. Next.js serves them from `public/widget/` as they are, and any other site can load them from our host.

```
public/widget/widget.js            loader: the one script a store installs
public/widget/index.html           chat UI, runs inside an iframe (no CSS/JS clash with the store)
public/widget/chat.js|css          rendering only, no pricing logic
public/widget/adapters/http.js     the real backend: negotiation routes of src/lib/contract.ts
public/widget/adapters/mock.js     scripted seller for development (FAKES.md)
public/widget/mock-checkout.html   stands in for Creem while on the mock
public/widget/demo/                a third-party store page with no backend (mock only)
src/features/widget/ChatWidget.tsx        mounts the widget in a React page
src/features/widget/BuyerAgentConsole.tsx scripted buyer agent for the demo (FAKES.md)
src/app/store/page.tsx             the demo store, reads the catalog from SQLite
src/features/agent-access/         MCP server for buyer agents, served at /api/mcp
```

## Run it

```
npm run db:seed && npm run dev
```

- http://localhost:3000/store : the demo store. Add `?product=prod_…` for another product.
- `&agent=1` starts the scripted buyer agent, `&reset=1` forgets the conversation.
- `&adapter=http` or `&adapter=mock` forces the backend. The default on `/store` is `auto`: the real API, and the mock only while `POST /api/negotiations` still answers `501 not_implemented`. The chat header shows a **mock** tag whenever the mock is answering.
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
| `webmcp` | `true` | `false` skips WebMCP tool registration. |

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
- When the browser has `navigator.modelContext.registerTool`, the loader registers the seven tools. **Not yet tested in a WebMCP-enabled browser.**
- The MCP server is described in the next section.

## Agent access over MCP (issue #7)

`/api/mcp` is a stateless MCP Streamable HTTP endpoint (`src/features/agent-access/`), built with the official TypeScript SDK. It calls `startNegotiation`, `postBuyerMessage` and `getNegotiation` from `@/features/negotiation`: the same functions as the REST routes the widget uses.

| Tool | Input | Output |
|---|---|---|
| `list_products` | none | `{ products }`, the public catalog |
| `start_negotiation` | `productId`, `buyerLabel?` | `{ negotiationId, status, checkoutUrl, paymentStatus, view }` |
| `send_message` | `negotiationId`, `text`, `clientMessageId?` | same |
| `get_negotiation` | `negotiationId` | same |

`view` is the `NegotiationView` of the contract. `checkoutUrl` and `paymentStatus` are read from it (the `checkout_link` message and the deal), for agents that do not want to parse the view. Negotiations opened here have `buyerKind: "agent"`, `channel: "mcp"`.

Connect a buyer agent (Claude Code, for example):

```json
{ "mcpServers": { "store": { "type": "http", "url": "http://localhost:3000/api/mcp" } } }
```

Watch it live in the chat: open `/store?product=<productId>&negotiation=<negotiationId>`.

Status: the endpoint answers and lists its tools; `list_products` works. The three negotiation tools return the "not implemented, see issue #5" tool error until the engine lands, then work with no change here. `list_products` is not in `MCP_BUYER_TOOLS` of the contract yet: an agent needs it to find a product id. Our own buyer agent over MCP (the demo fallback of #7) is not built yet.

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
- `deal`: the offer card (list price, agreed price, savings, concessions, total).
- the `checkout_link` message: the "Pay securely with Creem" button, from `checkoutUrl` only.
- the `payment_confirmed` message, or `deal.status === "paid"`: the paid state.
- Market card: the contract has no structured evidence on a message yet, so when a seller message names a competitor found in the product's market brief, the widget shows that brief's prices and source links once.

Nothing in the widget knows or computes a floor.

## Proposed additions to the contract (to discuss on #5 and #11)

None of these block the demo. Each makes a part of the UI that already exists light up; `http.js` already reads them if present.

1. **Offers as data.** A message of kind `"offer"` with `offer: { unitPriceCents, quantity, concessions: ConcessionKind[] }`, written by the server when `propose_price` is accepted. Today an offer is only a sentence, so the offer card with Accept and Counteroffer buttons can only appear once the deal exists.
2. **Evidence as data.** A message of kind `"market_evidence"` with `competitorPrices: CompetitorPrice[]`, written by the server with the result of `check_competitor_claim`. It would replace the name-matching described above and show the live check, not the cached brief.
3. **Echo `clientMessageId`** on `Message`. The widget draws the buyer's message at once and currently matches the server's copy by text.
4. **Streaming** (optional): `POST …/messages` answering `text/event-stream`. Today the answer arrives whole and the widget reveals it word by word.
5. **Who is asking** (optional): the hackathon brief for the widget mentions sending the website id, session id and page URL. `StartNegotiationRequest` has no such fields and the demo does not need them, so the widget does not send them.

## Notes

- Same origin: the iframe is served by our app, so its API calls need no CORS, whatever site embeds the widget.
- On the mock, the conversation lives in the browser's `localStorage`. If the store page and our host are different sites, browsers partition that storage and the mock checkout tab cannot mark the chat as paid. The real adapter is not affected.
