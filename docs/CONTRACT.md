# The shared contract

Read this before writing code that crosses a boundary: a route, a type used by two features, a call from one feature folder into another. The code is the source of truth; this page explains it.

| File | What it holds | Who may import it |
|---|---|---|
| `src/lib/contract.ts` | Shared types, the request and response of every route, the tools given to the model, the interface each feature offers the others | Everyone, browser included |
| `src/lib/admin-contract.ts` | Shapes of the admin routes. They carry costs and the floor | Admin (#4) and daily pricing (#3) only |
| `src/lib/pricing/guard.ts` | `judgeOffer`: accepted or refused | Everyone on the server |
| `src/lib/pricing/floor.ts`, `rules.ts` | The floor computation and the merchant's costs | Admin (#4) and daily pricing (#3) only |
| `src/lib/db/` | SQLite connection, schema, seed, public catalog reads | Everyone on the server |

## Folder ownership

One issue, one set of folders. Stay in yours. If you need something in someone else's folder, ask on their issue.

| Issue | Owns | Offers to the others |
|---|---|---|
| #2 Store onboarding and market brief (Keenable) | `src/features/market/`, `src/app/api/onboarding/`, `src/app/api/market-briefs/` | `onboardStore`, `getMarketBrief`, `refreshMarketBrief`, `checkCompetitorClaim` |
| #3 Daily pricing job, report, run-now button | `src/features/daily-pricing/`, `src/app/api/pricing/`, `src/app/admin/report/` | `runDailyPricing`, `getLatestReport` |
| #4 Admin dashboard | `src/features/admin/`, `src/app/api/admin/`, `src/app/admin/` except `report/` | `listAdminProducts`, `updateAdminProduct` |
| #5 Negotiation engine | `src/features/negotiation/`, `src/app/api/negotiations/` | `startNegotiation`, `getNegotiation`, `postBuyerMessage` |
| #6 Chat widget on the demo store page | `src/features/widget/`, `public/widget/`, `src/app/store/` | `ChatWidget`, `widget.js` |
| #7 Agent access (MCP, then WebMCP) | `src/features/agent-access/`, `src/app/api/mcp/` | `handleMcpRequest` |
| #8 Creem checkout and webhook | `src/features/checkout/`, `src/app/api/creem/` | `createCheckoutForDeal`, `handleCreemWebhook` |
| #11 Foundation | `src/lib/`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/api/health/`, `src/app/api/products/`, `tests/`, `docs/CONTRACT.md`, root config files | Everything in the first table |

Rules that keep four people out of each other's way:

- **Import a feature only through its `index.ts`** (`@/features/checkout`, never a file inside it). The exported functions already exist as stubs with their final signature, so your code typechecks before the other person has finished. Until then they throw `NotImplementedError`.
- **Routes stay thin**: parse, call the feature function, answer. The logic lives in `src/features/<yours>/`.
- **Your tests go in your folder**, next to the code: `src/features/<yours>/*.test.ts`. `tests/` at the root belongs to the foundation.
- **Shared files** are `package.json`, `package-lock.json`, `next.config.ts`, `.env.example`, `src/lib/**`, `AGENTS.md`, `README.md`. The SDKs are already installed (see "SDKs" below), so you should not need to touch `package.json`. If you do need another package: run `npm install <package>` and commit only that change. If the lockfile conflicts on rebase, take `main`'s version of both files and run your `npm install <package>` again. Never resolve a lockfile by hand.
- **Changing the contract or the schema**: comment on the issue of whoever is affected, then a small pull request of its own. For the schema, append a new entry to `MIGRATIONS` in `src/lib/db/migrations.ts`. Never edit an entry that is already merged.

## The floor: who knows what

Floor = production cost + shipping cost + minimum margin, per unit, in cents.

- The numbers are in the `pricing_rules` table. Only `src/lib/pricing/rules.ts` queries it.
- Buyer-facing code (negotiation, widget, MCP, checkout, the store page) calls `judgeOffer({ productId, unitPriceCents })` from `@/lib/pricing/guard` and gets `"accepted"` or `"refused"`. There is no function that hands it a number. ESLint fails the build if one of those folders imports `pricing/floor`, `pricing/rules` or `admin-contract`.
- `judgeOffer` fails closed: a product id that is not a string, an unknown product, no rules, a price that is not a whole number of cents, or a price under 100 cents (what Creem and the `deals` table accept) are all refused. It never throws.
- The model's tools return `{ status: "accepted" | "refused" }` and nothing else. A test fails if a tool description mentions floor, minimum, margin or cost.
- The database is the last line of defence, whatever the code above it does:
  - a deal under the floor cannot be inserted (error text: `price refused`, no number);
  - a deal is final: its price and quantity cannot be updated, and it cannot be deleted or swapped with `INSERT OR REPLACE`;
  - a list price cannot be updated to a value under the floor (this is what holds the daily job to the same floor);
  - pricing rules whose floor is above the current list price are refused, so the public price is never one that `judgeOffer` refuses. To move both, use `saveRulesAndListPrice`;
  - a product that has pricing rules or a negotiation cannot be deleted or replaced, so its floor cannot disappear;
  - every money and quantity column only stores whole numbers (`'abc'` or `59.5` are refused);
  - one deal per negotiation; a competitor price must have an `http(s)://` source URL; a checkout URL must be `https://` and can only sit on a `checkout_link` message written with the `system` role.
- Two of these guards depend on settings that `openDb` applies to every connection (`foreign_keys` and `recursive_triggers`). Always go through `getDb()` or `openDb()`; never open the file with your own `new Database(...)`.
- Do not write `SELECT … FROM pricing_rules` outside `src/lib/pricing/`. Nothing mechanical stops you; the rule does.

The admin dashboard (#4) and the daily job (#3) do see the numbers: they use `getPricingRules`, `saveRulesAndListPrice` (rules and list price together, all or nothing), `savePricingRules` (rules only, refused if the floor would pass the list price), `computeFloorCents` and `clampToFloor`.

ESLint also blocks buyer-facing folders from importing `@/lib/db/seed` (it holds the demo costs) and `@/features/admin` (it returns the floor), and from reaching any of these through `import("…")` or `require("…")`.

## Data

SQLite through `better-sqlite3` (synchronous, no `await`). `getDb()` from `@/lib/db` opens the file, applies migrations and returns one connection per process. Ids are text with a prefix (`newId("neg")`), money is integer cents in EUR, times are UTC ISO strings from `nowIso()`.

| Table | Written by | Notes |
|---|---|---|
| `stores`, `products` | #2 (onboarding), #4 and #3 (`list_price_cents`), #8 (`creem_product_id`) | Public catalog. Read it with `listProducts` / `getProduct` from `@/lib/db/products` |
| `pricing_rules` | #4, through `savePricingRules` | Server-only: production cost, shipping cost, minimum margin |
| `market_briefs`, `competitor_prices` | #2 | One brief per product. Every price has `source_url` and `fetched_at` |
| `pricing_runs`, `price_changes` | #3 | The report. `price_changes.sources` is a JSON array of `PriceSource` |
| `negotiations`, `messages` | #5 (and #8 for the `payment_confirmed` message) | `messages.client_message_id` makes a retried POST add one message |
| `deals` | #5 inserts, #8 sets the checkout and `paid` | `agreed_price_cents` is per unit; total = price × quantity |
| `webhook_events` | #8 | Insert the Creem event id first; a conflict means "already handled" |

The list price is on `products`, not in `pricing_rules`: it is public, and keeping it out of the secret table means reading the catalog never touches a cost.

## API routes

Every error is `{ "error": { "code", "message", "issue?" } }` (`ApiError`). A route that is not built yet answers `501` with code `not_implemented` and the number of the issue that owns it.

| Route | Owner | Request | Response |
|---|---|---|---|
| `GET /api/health` | #11 | | `HealthResponse` |
| `GET /api/products` | #11 | | `ListProductsResponse` |
| `POST /api/onboarding` | #2 | `OnboardStoreRequest` | `OnboardStoreResponse` |
| `GET /api/market-briefs/[productId]` | #2 | | `GetMarketBriefResponse` |
| `POST /api/pricing/run` | #3 | none | `RunPricingResponse` |
| `GET /api/pricing/report` | #3 | | `GetPricingReportResponse` |
| `GET /api/admin/products` | #4 | | `ListAdminProductsResponse` (admin contract) |
| `PUT /api/admin/products/[productId]` | #4 | `UpdateAdminProductRequest` | `UpdateAdminProductResponse` (admin contract) |
| `POST /api/negotiations` | #5 | `StartNegotiationRequest` | `StartNegotiationResponse` |
| `GET /api/negotiations/[negotiationId]` | #5 | | `GetNegotiationResponse` |
| `POST /api/negotiations/[negotiationId]/messages` | #5 | `PostMessageRequest` | `PostMessageResponse` |
| `GET, POST, DELETE /api/mcp` | #7 | MCP Streamable HTTP | MCP tools `start_negotiation`, `send_message`, `get_negotiation` |
| `POST /api/creem/webhook` | #8 | raw body, `creem-signature` header | `CreemWebhookResponse` |

In a route with a dynamic segment, `params` is a promise in this version of Next.js: `const { negotiationId } = await params`.

## CORS (the widget on another site)

Decision: **the foundation (#11) owns CORS, in one place, `next.config.ts` (`headers()`)**. Nobody writes CORS headers or an `OPTIONS` handler in a route.

- The widget routes `/api/negotiations`, `/api/negotiations/*` and `/api/products` allow every origin, `GET`, `POST`, `OPTIONS`, and the `Content-Type` and `X-Negotiation-Token` headers. They use no cookies.
- `POST /api/negotiations` returns `{ view, token }`. The widget sends that token in `X-Negotiation-Token` for every subsequent read or message. Keep the token out of URLs and logs. A widget configured to attach to an existing negotiation needs both `negotiationId` and `negotiationToken`; MCP negotiations use their own connection instead.
- The widget routes allow 120 requests per minute and 10 negotiation starts per hour per IP. The rate limiter uses the rightmost `X-Forwarded-For` IP. The AWS deployment runs Next.js on localhost behind Caddy, which sets that header. Widget negotiations allow 20 buyer messages and up to 2,000 characters per message.
- Not open: `/api/admin/*`, `/api/pricing/*`, `/api/onboarding`, `/api/market-briefs/*`, `/api/creem/webhook`. A page on another site cannot read them.
- Merchant login: `/admin`, `/admin/*`, `/api/admin/*` and `/api/pricing/*` pass through `src/proxy.ts` (rule in `src/lib/merchant-auth.ts`): HTTP Basic with `ADMIN_USER` (default `merchant`) and `ADMIN_PASSWORD`; without a password, 503 in production and open in development. Route handlers do not check it themselves, and no other route goes through the proxy.
- `/api/mcp` is not open yet: our demo buyer agent connects from a server, where CORS does not apply. If #7 needs it for WebMCP or a browser MCP client, ask on #11 for one more line in `next.config.ts` (it must also allow and expose the `Mcp-Session-Id` header).
- The preflight (`OPTIONS`) is answered by Next.js itself with these headers; checked on the stub routes.
- `public/widget/widget.js` is a plain script tag and needs no CORS. It must build its API URL from its own `src` (our host), not from the page it is embedded in.

## SDKs

Installed in this pull request so that no feature owner has to touch `package.json`:

| Package | Version | For |
|---|---|---|
| `@anthropic-ai/sdk` | 1.16.0 | #5, the seller agent |
| `@modelcontextprotocol/sdk` | 1.32.2 | #7, the MCP server and our buyer agent |
| `zod` | 4.6.7 | #7 (peer dependency of the MCP SDK); free to use for request validation elsewhere |
| `creem` | 2.3.0 | #8, Creem's official TypeScript SDK (server only: the key stays on the backend) |
| `keenable` | 0.5.0 | #2, Keenable's official TypeScript SDK; works keyless, reads `KEENABLE_API_KEY` if set |

Check the SDK's own docs for the version installed rather than relying on memory: https://docs.creem.io/code/sdks/typescript.md, https://docs.keenable.ai/sdks.md. `npm audit` reports 2 moderate findings in `@stablelib/ed25519`, pulled in by `creem` through `standardwebhooks`; there is no fixed release to move to yet.

## The negotiation, end to end

How #5, #6, #7 and #8 fit together without sharing files:

1. The widget (#6) calls `POST /api/negotiations`, then `POST …/messages` for each buyer message. The MCP server (#7) calls the same engine through its own connection. Both get a `NegotiationView`: the negotiation, the product, the messages, the deal if there is one.
2. The engine (#5) runs the model with `NEGOTIATION_TOOLS` from the contract:

   | Tool | Input | Result |
   |---|---|---|
   | `propose_price` | `unitPriceCents`, `quantity?` | `{ status: "accepted" \| "refused" }` |
   | `offer_concession` | `kind` (`free_shipping`, `bundle`, `second_item`), `detail?` | `{ status: "accepted" \| "refused" }` |
   | `close_deal` | `unitPriceCents`, `quantity?` | `{ status: "accepted" \| "refused" }` |
   | `check_competitor_claim` | `competitorName?`, `url?`, `claimedPriceCents?` | the real price with `sourceUrl`, or `{ found: false }` |

   `propose_price` and `close_deal` get their answer from `judgeOffer`. `offer_concession` is decided by #5's own server code (see the open points below). `check_competitor_claim` calls `checkCompetitorClaim` from `@/features/market` (#2).
3. On an accepted `close_deal`, #5 inserts the deal, calls `createCheckoutForDeal(dealId)` from `@/features/checkout` (#8), and inserts a message with role `system`, kind `checkout_link` and the `checkoutUrl`. The model gets `{ status: "accepted" }` and never the URL. The widget renders the link from that message only.
4. Creem calls `POST /api/creem/webhook`. #8 checks the signature, then in one transaction marks the deal `paid` (`UPDATE … WHERE status = 'pending'`), sets the negotiation to `paid` and inserts a `payment_confirmed` system message.
5. The widget polls `GET /api/negotiations/[id]` and shows the paid state.

Working before the others are done: #6 can build against the route shapes with a hard-coded `NegotiationView`; #5 can catch `NotImplementedError` from `createCheckoutForDeal` and `checkCompetitorClaim`, or mock `@/features/checkout` and `@/features/market` in its tests.

## Open points for the owners

- Concessions: the contract lists three kinds and a verdict. What each one costs the merchant, and so when it is accepted, is #5's decision. `judgeOffer` only judges a unit price today; if a concession must change the verdict, extend `Offer` in `guard.ts` in a small pull request rather than reading costs from the engine.
- Quantity: the floor is checked per unit, so a "second item" deal is two units at an accepted unit price.
- Shipping address (in the chat or in the Creem checkout) is still open, see #8.
