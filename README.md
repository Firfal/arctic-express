# Arctic Express: negotiating agent × Creem × Keenable

Project for the NS27 Arctic Express hackathon (3 to 6 December 2026, Helsinki then Lapland).

## The idea

A seller agent plugged into a Creem store. Buyer agents negotiate instead of paying the listed price, and the deal becomes a Creem checkout at the negotiated price.

- Pricing policy written as rules (floor, volume tiers): the floor is enforced by code, not by the model.
- Three uses of the same engine: selling to an agent, volume discount, retention at cancellation.
- Demo: the margin lost without the guardrail, then recovered with it.

Open point: Keenable has to be central to the product (see criteria). Not designed yet.

## Main track rules

- Build with both Creem and Keenable. Everything built during the event, no prior commits.
- Submit by 18:00 on Thursday 3 December: a 2-minute demo video on YouTube, a short description and the link to this public GitHub repo.
- Round 1 at 18:15: 3 minutes per team, pitch and demo (1:30) then Q&A (1:30). Top 2 of each room go to the final at 20:00 (2:30 on stage).

Criteria, 20 points each:

1. Technical execution: does it work, is the code solid?
2. Creem + Keenable integration: are both tools central to the product?
3. Business logic: would someone pay for it, does the pricing make sense?
4. Creativity: how original is the idea?
5. Demo: does it run?

## Structure

One Next.js app (App Router, TypeScript) at the repo root, with SQLite. The product definition and the rules are in `AGENTS.md`; the shared types, route shapes and who owns which folder are in `docs/CONTRACT.md`. Read both before writing code.

```
src/
  lib/                    foundation, shared by everyone (#11)
    contract.ts           shared types, route shapes, the model's tools
    admin-contract.ts     admin route shapes (carry costs: merchant only)
    pricing/              the floor: guard.ts answers accepted/refused, nothing else
    db/                   SQLite connection, schema (migrations.ts), seed, catalog reads
  features/               one folder per feature issue
    market/               #2 onboarding and market brief (Keenable)
    daily-pricing/        #3 daily job and report
    admin/                #4 costs, margin, list price
    negotiation/          #5 seller agent
    widget/               #6 chat widget
    agent-access/         #7 MCP server, then WebMCP
    checkout/             #8 Creem checkout and webhook
  app/
    api/                  routes, one folder per owner (table in docs/CONTRACT.md)
    store/                #6 demo store page
    admin/                #4 dashboard; admin/report/ is #3
public/widget/            #6 the one-script-tag loader
tests/                    foundation tests (features keep theirs next to their code)
docs/
  CONTRACT.md             the contract explained, and the folder ownership table
  ACCESS.md               every service, its status and how to get the key
```

Everything outside `src/lib` is a stub for now: routes answer `501 not_implemented` with the number of the issue that will build them.

## Install, run, test

Needs Node 22 (22.13 or later) and npm.

```bash
npm install
cp .env.example .env     # then fill it in, or ask a teammate for the file (docs/ACCESS.md)
npm run db:seed          # creates data/arctic-express.db with the demo store and 3 products
npm run dev              # http://localhost:3000
```

Check it works: http://localhost:3000/api/health answers `{"ok":true,"products":3}`.

```bash
npm test                 # Vitest
npm run typecheck        # tsc
npm run lint             # ESLint (also blocks buyer-facing code from importing costs)
npm run build            # production build
npm run db:reset         # delete the local database and seed it again
```

All three checks must pass before you open a pull request.

## Hosting

The demo runs on one small AWS EC2 instance in Stockholm, with HTTPS and no domain name to buy. The scripts are in `deploy/` and the runbook is [`deploy/README.md`](deploy/README.md): what you need, the commands in order, rollback, logs, cost and teardown.

```bash
export AWS_PROFILE=<your profile>
deploy/provision.sh     # once: creates the instance and prints the URL
deploy/push-env.sh      # sends .env to the host
deploy/deploy.sh        # puts the latest main online (the one command for every later deploy)
deploy/ctl.sh seed      # once: demo store and products
```

Do not deploy during a demo: it restarts the app and drops the negotiations in progress. The local fallback stays `npm run dev` plus a tunnel.

## Links

- Notes and market research: https://app.notion.com/p/42bf9555857f808eb7ade1a308aa9ef1
- Mind map: https://www.figma.com/design/BVK7WMPMtrRlfz2URsMLeA/Untitled?node-id=3-2
- Hackathon platform: https://iterate.inc/arctic-express-hackathon
- Creem docs: https://docs.creem.io/
- Keenable docs: https://docs.keenable.ai/
