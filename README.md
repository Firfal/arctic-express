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

```
agent/     negotiation engine (empty for now)
web/       demo interface (empty for now)
scripts/   setup and test scripts (empty for now)
docs/      ACCESS.md: every service, its status and how to get the key
```

## Setup

Copy `.env.example` to `.env` and fill it in, or ask a teammate for the file. See `docs/ACCESS.md`.

## Links

- Notes and market research: https://app.notion.com/p/42bf9555857f808eb7ade1a308aa9ef1
- Mind map: https://www.figma.com/design/BVK7WMPMtrRlfz2URsMLeA/Untitled?node-id=3-2
- Hackathon platform: https://iterate.inc/arctic-express-hackathon
- Creem docs: https://docs.creem.io/
- Keenable docs: https://docs.keenable.ai/
