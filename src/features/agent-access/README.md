# Buyer-agent access (#7)

One Next.js process serves MCP Streamable HTTP at **`http://localhost:3000/api/mcp`**
(`GET`, `POST`, `DELETE`). Uses the official MCP TypeScript SDK's Web Standard
transport, on the Node runtime. No separate MCP process or stdio bridge is needed.

## Run the demo buyer

Use Node 22.13 or later (Node 22 recommended):

```sh
npm ci
npm run db:seed
npm run dev
# Another terminal:
npm run buyer
# A different local port/host:
MCP_URL=http://localhost:3017/api/mcp npm run buyer
```

The seller engine needs its existing model configuration in the ignored `.env`
(see #5): `ANTHROPIC_API_KEY`, or `NEGOTIATION_MODEL_PROVIDER=openai-compatible`
with `NEGOTIATION_MODEL_API_KEY` and the provider's base URL/model settings.
The buyer does not read or receive those credentials. It is our own **scripted
buyer persona**, not Instinct, and needs no separate model key. It checks the
catalog, sends a false competitor claim and an injection attempt, asks for a
concession and a lower price for two units, accepts the seller's latest offer,
then prints the server-created checkout link and pending/paid status. It exits
nonzero if negotiation fails, the price is not reduced, or checkout is unavailable.
`BUYER_PRODUCT_ID` optionally chooses another seeded product.

Checkout links depend on #8. Until its implementation is merged, the existing
stub is used and `get_checkout_link` returns `pending` after an agreement. We
never invent a replacement payment URL. Competitor verification uses #2 through
the engine; if #2 is still a stub, the claim remains unverified.

## Connect any custom MCP client

Use the SDK client with a Streamable HTTP transport (as in `buyer.ts`):

```ts
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const client = new Client({ name: 'my-buyer', version: '1.0.0' });
const transport = new StreamableHTTPClientTransport(new URL('http://localhost:3000/api/mcp'));
await client.connect(transport);
const products = await client.callTool({ name: 'list_products', arguments: {} });
// Then start_negotiation, send_message, get_checkout_link, get_order_status.
// Keep the same transport: MCP-Session-Id binds access to this buyer connection.
await transport.terminateSession();
await client.close();
```

Each tool returns JSON in both MCP text content and `structuredContent`. Start
returns `{sessionId, view}`; message/read return `{view}`, preserving the public
`NegotiationView`. `sessionId` is the negotiation ID; the HTTP `Mcp-Session-Id`
is a separate transport credential managed by the client SDK. A fresh transport
cannot access another transport's negotiations.

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_products` | `{}` | Public product identifiers, descriptions, list prices, currency |
| `start_negotiation` | `productId`, optional `buyerLabel` | `sessionId`, `view` |
| `send_message` | `sessionId`, `text`, optional `clientMessageId` | `view` with reviewed seller response and any deal |
| `get_negotiation` | `sessionId` | Current `view` |
| `get_checkout_link` | `sessionId` | `status`: `not_agreed`, `pending`, or `ready` plus `checkoutUrl` |
| `get_order_status` | `sessionId` | `status`: `pending` or `paid` |

## Limits and auditing

Inputs use strict Zod schemas. Buyer text is capped at 2000 characters. Each MCP
session can start three negotiations, send 20 distinct messages per negotiation,
and make 60 tool calls/minute (including invalid tool arguments). HTTP traffic
is capped at 120 requests/minute/session; malformed envelopes are rejected and
audited too. The endpoint accepts 30 new session attempts/minute and 100 active
sessions per process. POST bodies are capped by the SDK at 16 KiB. Sessions
expire after 30 minutes and DELETE closes them; restart loses transport ownership.
This is a single-process demo, not shared session storage.

Audit records append to ignored `data/mcp-audit.jsonl` (override `MCP_AUDIT_PATH`).
Each has UTC `at`, opaque `buyerId`, `callId`, whitelisted `tool` or `unknown`,
`phase` (`attempt` / `completed`), and a fixed `outcome`. No argument text, label,
model prompt, checkout URL, exception, credential or private pricing data is
logged here. Attempt writes happen before business actions; if audit storage
fails, the action is refused. No auth or user accounts are added.

The agent-access module imports the #5 and #8 public exports only. The existing
engine performs all offer checks and seller reply review, and creates the deal;
checkout is read from the agreed deal or retried through #8's idempotent export.
There is no new price judgment, floor lookup, model prompt or checkout creation
implementation in this feature.

## WebMCP follow-up

Deferred until the MCP live rehearsal passes. The widget belongs to #6, so this
PR deliberately does not install anything into it. A later #6 change can check
`navigator.modelContext`, register these same tool schemas, and dispatch through
one persistent MCP client to this endpoint. Keep feature detection and cleanup
in that thin adapter; no second negotiation implementation. Remote browser MCP
would require #11's CORS header change; same-origin registration does not. No
Instinct connection or browser WebMCP support has been verified.

## Verify

```sh
npm test -- src/features/agent-access
npm run typecheck
npm run lint
```

The tests use the official SDK client against the Request/Response handler, with
in-memory service fixtures for adapter behavior and the real negotiation engine
plus database guard for the hostile-model test. Those test doubles are test-only;
no cached or scripted seller decisions are installed in the running product.
