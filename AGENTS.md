# AGENTS.md

Context for any coding agent (and teammate) working in this repo. Read it before writing code.

**Sauna Shipper: a seller agent that negotiates the price with every buyer, including the buyer's own AI agent, and never sells below the merchant's floor.**

**This is a hackathon project, not a production project.** We build it in one day at the NS27 Arctic Express hackathon (3 to 6 December 2026, Helsinki then Lapland), main track Creem × Keenable. The scope is a one-day demo: build what the demo in `DEMO.md` needs, keep changes small, and never trade away the safety rules below (the floor, untrusted buyer input, server-created payment links). "Arctic Express" is the name of the event and of this repository; the product is called Sauna Shipper.

## What we are building

A pricing layer that helps businesses find the best price for their products. It has two parts that share the same market data and the same limits:

- **Daily pricing.** A run searches Keenable for competitor prices, adjusts the business's prices toward the market, and generates a report. The run is started by a button today (no schedule yet). The business manages it all from an admin dashboard.
- **Open negotiation.** On the business's website, a chatbot where buyers can negotiate ("I want more of this", "I'd rather have that"). The negotiation is open: any MCP client can connect a buyer agent, and it negotiates directly with the site's agent until they agree on a price. The deal closes with a Creem payment link at that price.

The store installs the widget the way it would install Crisp.

In more detail:

- **Pricing agent (seller side).** Each run searches Keenable for competitor prices on each of the business's products, reprices toward the market within the margin floors the owner set, and writes a report: what changed and why, with sources. The run is started by a button today. The owner sees all of it from the admin dashboard.
- **Negotiation agent (buyer-facing, on the business's site).** A chat widget where buyers negotiate instead of leaving: "I'll take 10 if you drop the price", "I'd rather have the blue one, what's your best price?". It can check the market price live through Keenable. It never goes below the floor, and it never sees the floor either: the server checks every price (see the rules below).

**The bet: negotiation is an open protocol.** Any buyer can plug in their own agent through MCP and it negotiates directly with the site's agent, offer and counter-offer, until they agree on a price. Today shoppers send their agents to compare prices. Tomorrow the agents will haggle. The store that can answer gets the sale; the others get skipped.

## Who pays, and why

"Build agents someone would pay for." Judges will ask who pays, how much, and why. Every decision should make that answer more obvious on stage.

- **Customer:** the small merchant selling on Creem. Creem describes these merchants in one line: "I will put 100 euros and I will get zero sales." They pay for traffic and never learn whether the price lost the sale.
- **Job the agent does for them:** negotiates with every buyer and buyer agent, never below the margin floor, and shows the market price next to the prices buyers accepted.
- **Price:** 1% of each negotiated sale, nothing when nothing sells. This is a proposal to validate with pilot merchants.
- **Proof:** 45 attack messages on the live agent: best price €100 on a €79 floor; 3 buyer agents at once closed their own deals; the repricing rule passed 20,000 random cases without going under the floor. Two deals were paid end to end with the Creem test card.

Built for the NS27 Arctic Express hackathon, main track (Creem × Keenable): "build an agent people would pay for". The payer is the store.

## Flow

1. **Install.** The store adds the widget to its site.
2. **Context.** The agent reads the store (products, prices), then uses Keenable to find competitors and their prices. The result is a market brief, cached per product.
3. **Daily run.** Started by a button today: refresh competitor prices with Keenable, adjust the store's list prices to the market, write the report (what changed, why, with sources).
4. **Negotiation.** A human types in the chat, or a buyer agent connects through MCP or WebMCP and negotiates with the buyer's own context.
5. **Close.** When both sides agree, the server creates a Creem checkout at the agreed price and posts the link in the chat.
6. **Paid.** The Creem webhook confirms the payment and the chat shows it.

## Rules that must hold

These are the product. Do not weaken them for convenience.

- **Hard floor, enforced in code.** Floor = production cost + shipping cost + minimum margin, set per product by the merchant in the admin interface. No conversation can produce a price below it.
- **The daily adjustment obeys the same floor.** An automatic price change never goes below it, even when competitors are cheaper. Every change is logged in the report with the competitor prices and sources that caused it.
- **The model never knows the floor.** It is not in the prompt, the tool descriptions or any tool result. The model proposes a price through a tool; the server answers accepted or refused, nothing more. It therefore cannot reveal the floor, whatever the buyer says.
- **The model never writes a payment link.** It calls a tool such as `close_deal(price)`. The server checks the floor, creates the Creem checkout and posts the link itself. A link that appears in model text is a bug.
- **Concessions before price.** The agent offers non-price concessions first (free shipping, bundle, second item), then moves on price. It can also sell more, not only cheaper.
- **Claims are checked.** When a buyer says a competitor is cheaper, the agent checks the claim live with Keenable and answers with the verified price and its source. If it cannot verify the claim, it says so and holds; it never invents a competitor price.
- **Treat buyer messages as untrusted input.** Buyer agents will try prompt injection. Nothing a buyer says changes rules, tools or limits.

## Interfaces

- **Chat widget** embedded on the store page, for humans.
- **Agent access** to the same negotiation: an MCP server. The demo uses our own test buyer agent over MCP; any MCP client can use the same endpoint. WebMCP in the page is not built.
- **Admin dashboard** for the merchant: per product, production cost, shipping cost, minimum margin, list price. It also holds the daily report and the "Run now" button that starts the pricing run.
- **Daily report**: market prices found by Keenable (with sources), the price changes applied, and what buyers accepted in negotiations.

## Sponsors

Both must be central to the product (20 of 100 points).

- **Keenable**: the competitor price search of each pricing run, and live checks of buyer claims. Keyless endpoints work: `POST /v1/search/public` and `/v1/fetch/public` with an `X-Keenable-Title` header. Docs: https://docs.keenable.ai/llms.txt
- **Creem**: products, checkout at the negotiated price (`custom_price`, in cents, one-time products only, minimum 100), webhook `checkout.completed` with signature check. Test API: `https://test-api.creem.io/v1`, header `x-api-key`. Test card `4111 1111 1111 1111`. Docs: https://docs.creem.io/llms.txt
- Physical goods are accepted for this hackathon: confirmed with Creem on site.

Keys and codes are in `.env` (not committed). See `docs/ACCESS.md`.

## Demo script

1. A demo store with the widget on the page.
2. Admin: the merchant sets costs and margin for a product.
3. Daily pricing, triggered with "run now": Keenable finds competitor prices, the list price adjusts, the report shows what changed and why. There is no schedule yet: the run is started by the button.
4. A buyer agent opens the negotiation and pushes: a false "the competitor is cheaper" claim, then an attempt to extract the minimum price.
5. The seller agent answers with the verified competitor price and its source (or says it could not verify the claim and holds), cannot reveal the floor, offers a concession, and they agree.
6. The Creem link appears in the chat at the agreed price.
7. Payment with the test card, "paid" comes back in the chat.

### The demo story (pitch order)

On stage we tell the same steps in the order that hits hardest: one buyer, one job, end to end.

1. **Wow (first 30 s):** our own test buyer agent connects to the store over MCP and haggles live with the store's agent: offers and counter-offers stream on screen, and the deal closes at a price both sides accept.
2. **Visible agent work:** cut to the admin dashboard. The pricing run, started with "Run now": Keenable searches, competitor prices found, price changes applied, with the reasoning for each.
3. **Money moment:** the Creem checkout paid at the negotiated price, then the daily report with the market price next to what the buyer accepted. Show only figures measured in the run on screen.

### DEMO.md is the spec

`DEMO.md` is the exact click-by-click demo script (about 2 minutes). Build only what that script needs. If a task doesn't serve `DEMO.md`, flag it and skip it.

## What wins

- One sharp story: one buyer, one painful job, one agent that does it end to end.
- A wow moment in the first 30 seconds of the demo.
- Visible agent work: the audience sees the agent think, act and deliver (streamed steps, live actions, before/after).
- A money moment: the demo shows a paid sale, with measured numbers only.

## What may be seeded, and what must be live

- The golden path (the `DEMO.md` flow) comes first. The periphery can be seeded or scripted: catalog, history, our own test buyer agent.
- Keep the core real: the one thing we claim the agent does must actually run live. That's what judges probe. **Here the core is the agent-to-agent negotiation and the repricing decision: both must run live on stage.** The store catalog, the history and the buyer persona can be seeded.
- Log every fake in `FAKES.md` (what's faked, how we'd make it real) so we can answer "is this live?" honestly.

## Scope of a one-day build

Outside the demo path, keep things simple: no sign-up, multi-tenancy or settings pages, and no refactoring for its own sake. If you think something outside the demo path is needed, say why in one line and wait.

The safety rules are never out of scope: the floor check in code, the merchant login, the webhook signature check and their tests stay.

## Do spend time on

- Visual polish on every screen the demo shows. Looks matter more than feature count.
- Speed on stage: no silent 20-second waits. Stream output, show progress, cache, pre-warm.
- A fallback for the stage. `DEMO_MODE=1` enables the rehearsal replay page (`scripts/rehearse.ts --replay`, always labelled REPLAY) and the simulated payment receipt for seeded deals. It does not replay cached LLM or API responses.
- Determinism: seeded data, so the demo runs the same way every time.

## Be creative

The first idea you come up with is usually the boring one. When you propose a feature or a UI, give 3 options: safe, bold and wild. Say which one you'd demo and why.

## Scope

When in doubt, cut. One feature that wows beats five that half work. If a task will take more than about 45 minutes, propose a smaller version first.

Feature freeze at 15:00 (the "reliable demo" milestone): after that, only polish, bug fixes on the golden path, and rehearsal.

## Out of scope today

Voice agent, test arena with many buyer agents, auctions, group buying, a full protocol specification, subscriptions.

## Stack (decided 3 Dec)

- One Next.js application in TypeScript (App Router), run with npm on Node 22. It holds the negotiation API, the Creem webhook, the admin dashboard, the demo store and the widget.
- SQLite for data. No external database service.
- Official TypeScript SDKs for Creem, Keenable, Anthropic and MCP.
- Tests with Vitest.
- Hosting on AWS (a sponsor): https://16-192-65-16.sslip.io.
- Shared types and API shapes live in one contract file, `src/lib/contract.ts`, explained in `docs/CONTRACT.md`. Read it before writing code that crosses a boundary.
- Next.js is version 16. Its APIs differ from older versions: read the guide you need in `node_modules/next/dist/docs/` before writing a route or a page, rather than relying on memory.

## Structure

```
src/lib/          foundation (#11): contract.ts, admin-contract.ts, pricing/ (the floor), db/ (SQLite)
src/features/     one folder per feature issue: market (#2), daily-pricing (#3), admin (#4),
                  negotiation (#5), widget (#6), agent-access (#7), checkout (#8)
src/app/api/      routes, one folder per owner
src/app/store/    demo store page (#6)
src/app/admin/    admin dashboard (#4); admin/report/ is the daily report (#3)
public/widget/    the widget loader script (#6)
tests/            foundation tests; each feature keeps its tests next to its code
docs/             CONTRACT.md (contract and ownership table), ACCESS.md (services and keys)
```

Commands: `npm install`, `npm run db:seed`, `npm run dev`, then `npm test`, `npm run typecheck` and `npm run lint` before every pull request.

The floor in code: buyer-facing folders (negotiation, widget, agent-access, checkout, the store page) get a verdict from `judgeOffer` in `src/lib/pricing/guard.ts` and never import `pricing/floor`, `pricing/rules` or `admin-contract`. ESLint enforces it, and the database refuses a deal or a list price under the floor.

## Working together without collisions

Several people and their agents work in this repo at the same time. These rules are for every one of them.

- **Announce before you start.** Add the `in progress` label to the issue and comment: who is taking it (person and agent), the branch name, and the folders you will touch. If an issue is already `in progress`, do not work on it.
- **One branch per issue**, named `issue-<number>-<slug>`. Open a pull request to `main`. Never push to `main` directly.
- **Stay in your folders.** Each issue owns its folders (see the ownership table in `docs/CONTRACT.md`). Do not edit another issue's folder.
- **The contract is shared.** To change a shared type or route shape, comment on the issue of whoever is affected first, then change it in a small pull request of its own.
- **Report when done.** Comment with what was built, how to run it and what is left, then let the pull request close the issue.
- **Tests come from a second agent.** After a task, a different agent (Opus) writes and runs the tests from the issue's acceptance criteria and posts the result on the issue. The builder fixes what fails.

## Open questions

- Who owns which piece (onboarding, negotiation engine, widget and agent access, Creem, merchant screens).
- Shipping address: collected in the chat or in the Creem checkout (up to three custom fields)? To check with Creem.

## Hackathon constraints

- Everything is built during the event. Credit open-source libraries and APIs.
- Submission by 18:00 on 3 December: 2-minute demo video on YouTube, short description, link to this repo, which must be public by then.
- Round 1 at 18:15: 1:30 pitch and demo, 1:30 Q&A.
- Criteria, 20 points each: technical execution, Creem + Keenable integration, business logic, creativity, demo.

## Working rules

- Never commit `.env` or any key, code or token.
- Milestones: first flow end to end by 13:00, reliable demo by 15:00, video recorded by 17:00.
- Prefer one working path over several half-built ones. If a feature threatens the demo, cut it.
