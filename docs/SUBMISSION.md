# Arctic Express submission

Submit on Iterate by **18:00 EET, 3 December 2026**. Record and upload the approximately two-minute YouTube demo by **17:00 EET**. Round 1 starts at **18:15 EET**, with 90 seconds to pitch and demo and 90 seconds for Q&A.

## Paste into Iterate

Use this copy after rehearsing the Keenable, MCP, and CREEM flow on the submission revision. The release checks below identify the open dependencies.

### Short description

Arctic Express helps independent stores decide what to charge and save sales through negotiation. It checks competitor prices with Keenable, lets buyers and their agents negotiate within merchant limits, and opens a CREEM checkout at the agreed price. The merchant sees the recommended price next to what buyers accepted.

### Long description

An independent store owner can spend hours checking competitors and still only see the price they listed and whether someone bought. Arctic Express gives them two more pieces of evidence: sourced market prices and the prices buyers actually accept.

Keenable search and page fetch produce a product market brief with competitor prices, links and retrieval times. The merchant can run repricing from the dashboard, inspect the evidence behind the recommendation and compare it with accepted prices. During a deal, the seller checks a buyer's cheaper-price claim against the source before responding. Keenable Time Machine is a planned source for historical trends when data is available. The prototype exposes a provider hook for it.

A buyer can chat with the seller or connect a buyer agent over MCP. The demo uses our own scripted buyer. The seller can offer a concession and propose a new price. Server code checks every offer against the merchant's limits and keeps the floor out of the model's context. Once both sides agree, the server creates a CREEM test checkout at the agreed amount. A human taps Pay, and a signed CREEM webhook confirms the payment in the conversation.

We built this for independent stores that reprice by hand. Our proposed price is €199 per month. At €1 million in annual revenue, a two-point margin improvement would be worth €20,000 a year. That is an illustration of the value, and the dashboard distinguishes sample history from current results. Longer term, an open negotiation protocol could let CREEM marketplace sellers answer buyer agents and learn what buyers are willing to pay. Agents do the legwork. Humans decide.

## Form fields and dependencies

- **Project** Arctic Express
- **Track** CREEM × Keenable
- **Repository** https://github.com/Firfal/arctic-express
- **Demo video** Paste the YouTube URL after upload. Check that judges can open it in a signed-out browser.
- **CREEM** Test checkout at the agreed amount, signed `checkout.completed` confirmation, and server-side amount and currency checks. Verify PR #19 on the submission revision and rehearse a test payment through the real webhook.
- **Keenable** Sourced market brief and fresh competitor-claim verification. Verify PR #17 on the submission revision. Historical comparisons through Time Machine are future work.
- **Demo surfaces** Verify the first-party MCP buyer from PR #24 and the widget from PR #29. PR #30 is a separate static storefront, so check the actual page used in the take. If the widget is unavailable, show the MCP console and describe only the buyer surface shown.
- **Bonus tracks** The optional Verda-compatible inference path is in code. Confirm the demo actually uses it before claiming Verda. Boat VMs and AWS hosting are omitted.

## Public-release checklist

- [ ] Verify which integration PRs are on the release revision. Rehearse the competitor check with a source, an agreed price, a signed payment confirmation and the report using that revision.
- [ ] Confirm the project team is comfortable with the proposed MIT license and has permission to publish any third-party storefront assets included in the release.
- [ ] Keep local `.env`, databases, audit logs, private browser tabs and credential screens out of the repository and recording.
- [ ] Verify the repository and video are reachable in a signed-out session, paste the links and description into Iterate, and confirm submission before 18:00 EET.

### History and private handoff review

The read-only scan inspected patches for 64 unique commits across all local refs and 40 advertised GitHub branch and pull-request refs at the time of review. It checked credential patterns, known local credential values, store identifiers, emails, and environment-file paths. It found no matching local credential values or committed `.env` on the GitHub refs reviewed. Repeat the scan on the final refs after the integration merges.

| File | Commit |
| --- | --- |
| `docs/ACCESS.md` | `886cdfc73ac2a369754b4b89abd30d4a1fef56a6` |

The listed commit is a local stash and was unreachable from the advertised GitHub refs. Keep that stash local. If an affected ref must be retained for release, remove the entire file from history in a disposable copy that includes the ref, then re-add a reviewed public setup page if needed.

```sh
git filter-repo --sensitive-data-removal --no-fetch --force --invert-paths --path docs/ACCESS.md
```

- [x] `.gitignore` covers `.env` and its variants, and allows `.env.example`.
- [x] `.env.example` has blank credential fields and two public API endpoint defaults. A strictly names-only template would also blank those two defaults.
- [ ] Keep the untracked `BRIEFING.md` private. Keep the team access handoff private and retain only public setup instructions in a reviewed version of the tracked `docs/ACCESS.md`.
- [ ] Review author and committer privacy before switching visibility. The reviewed GitHub history includes non-noreply email metadata. If contributors opt for replacement, prepare a private mailmap with their approved GitHub noreply addresses and apply it in an isolated mirror using `git filter-repo --force --mailmap /path/to/private-mailmap`.
