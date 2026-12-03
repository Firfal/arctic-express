# Chat widget and agent access (issues #6, #7, #9)

The widget is plain static files, no build step and no dependencies. Next.js serves them from `public/` as they are.

```
public/widget.js               loader: the one script a store installs
public/widget/index.html       chat UI, runs inside an iframe
public/widget/chat.js|css      rendering only, no pricing logic
public/widget/adapters/http.js the real backend (proposed API below)
public/widget/adapters/mock.js scripted seller for development (see FAKES.md)
public/widget/mock-checkout.html  stands in for Creem while on the mock
public/demo-store/             demo product page + scripted buyer agent
```

Try it without the app: `cd public && python3 -m http.server 4173`, then open
http://localhost:4173/demo-store/index.html (`?reset=1` clears the conversation, `?agent=1` starts the buyer agent, `?adapter=http` uses the real API).

## Install on a store

```html
<script>
  window.NegotiationChatConfig = { websiteId: "merchant_123" };
</script>
<script src="https://our-platform.com/widget.js" async></script>
```

| Option | Default | What it does |
|---|---|---|
| `websiteId` | `"demo"` | The merchant. Sent with every request. |
| `apiUrl` | `<widget origin>/api` | Base URL of the negotiation API. |
| `adapter` | `"http"` | `"mock"` runs the scripted seller in the browser. |
| `product` | auto | `{ id, name, priceCents, currency, image, url }`. If absent, read from the page: JSON-LD `Product`, then `[data-product-id]` attributes, then `og:`/`product:` meta tags. It is a hint; the backend decides the price. |
| `brand` | `{}` | `{ name, color, logo, tagline, placeholder }`. |
| `position` | `"right"` | Or `"left"`. |
| `open` | remembered | `true` opens the chat on load. |
| `sessionId` | generated | Stored in the store page's `localStorage`, so the conversation survives reloads. |
| `webmcp` | `true` | `false` skips WebMCP tool registration. |
| `widgetUrl` | script origin | Where `widget/index.html` is served from. |

## Agent access

Humans and agents use the same negotiation: every call below goes through the same adapter, to the same backend routes, in the same session, and shows in the chat as "Buyer's AI agent".

In the page (`window.NegotiationChat`), each returning a promise:

| Method | WebMCP tool | Result |
|---|---|---|
| `getProduct()` | `negotiation_get_product` | product |
| `startNegotiation()` | `negotiation_start` | state |
| `sendMessage({ text })` | `negotiation_send_message` | turn |
| `submitOffer({ priceCents, quantity?, message? })` | `negotiation_submit_offer` | turn |
| `acceptOffer({ offerId? })` | `negotiation_accept_offer` | turn |
| `getCheckout()` | `negotiation_get_checkout` | checkout or `null` |
| `getPaymentStatus()` | `negotiation_get_payment_status` | `{ status }` |

Also `open()`, `close()`, `toggle()`, `getState()`, `reset()`, `on(eventType, fn)` and `tools` (the tool descriptors with JSON schemas).

- **turn** = `{ negotiationId, reply, offer, market, checkout, payment }`: what the seller answered to this one input.
- **WebMCP**: when the browser has `navigator.modelContext.registerTool`, the loader registers the seven tools. Not yet tested in a WebMCP-enabled browser.
- **MCP server** (issue #7, not built yet): should expose the same seven tool names and argument shapes, calling the same negotiation service as the routes below. It needs the app scaffold and the engine first.

## Proposed API contract (to agree with #5, #8, #11)

Nothing below exists on the backend yet. `adapters/http.js` is written against it; if the shared contract differs, only that file changes. All amounts are integer cents.

```
POST /api/negotiations
  { websiteId, sessionId, productId, pageUrl, product?, channel }
  -> { negotiationId, product, events: Event[] }
  Same sessionId + productId returns the existing negotiation with its history.

POST /api/negotiations/:id/messages
  { websiteId, sessionId, productId, pageUrl, input }
  input = { kind: "message", text, clientId, channel }
        | { kind: "offer", priceCents, quantity, text, clientId, channel }
        | { kind: "accept", offerId, text, clientId, channel }
  channel = "human" | "agent"
  -> text/event-stream, one Event per "data:" line (preferred, lets the answer stream)
     or application/json { events: Event[] }

GET /api/negotiations/:id/events?after=<seq>
  -> { events: Event[] }
  Polled every 2 s. This is how "paid" (Creem webhook) and messages sent by an
  agent over MCP reach an open chat.
```

Every stored event has `id` (unique), `seq` (increasing per negotiation) and `type`:

| `type` | Fields |
|---|---|
| `message` | `role`: `seller` \| `buyer` \| `buyer_agent` \| `system`, `text`, optional `messageId`, and `clientId` echoed back for buyer messages |
| `product` | `product: { id, name, priceCents, currency, image?, url? }` |
| `market` | `market: { provider: "keenable", query?, summary?, competitors: [{ seller, priceCents, currency, url, title? }] }` |
| `offer` | `offer: { id, by: "seller"\|"buyer", status: "proposed"\|"accepted"\|"refused"\|"expired", listPriceCents, priceCents, quantity, currency, concessions: string[] }` (`priceCents` is per unit; resend the same `id` to change `status`) |
| `checkout` | `checkout: { url, priceCents, currency, offerId, provider: "creem" }` (`priceCents` is the total) |
| `payment` | `status: "pending"\|"paid"\|"failed"`, `paidAt?` |
| `error` | `message` |

Streaming only, never stored (no `id`/`seq`): `message_delta { messageId, role, delta }` followed by the final `message` with the same `messageId`, and `typing { on }`.

What the widget relies on:

- The floor never appears in any event. The widget shows what it is given and decides nothing.
- The checkout URL only ever arrives in a `checkout` event. Message text is rendered as plain text and never turned into links, so a link written by the model is not clickable.
- CORS: the widget iframe is served from the platform origin, so API calls are same-origin with the app. No CORS setup is needed as long as the API and `widget/` share an origin.
