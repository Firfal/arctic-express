# Access

Secrets live in `.env` at the repo root (not committed). Ask a teammate for the file, or rebuild it from `.env.example`.

| Service | Status | What it is for | How to get it |
|---|---|---|---|
| Creem (test) | Ready | Products, checkouts, webhooks in test mode | Sandbox store already created, key in `.env`. Expires 10 Dec unless claimed at https://creem.io/claim with the claim token. |
| Creem (team pass) | To do | $10,000 fee-free live volume | Create the team store, then Settings > Billing > Promo code. Page: https://creem.io/arctic-express-26 |
| Keenable | Ready, keyless | Web search and page fetch | `POST /v1/search/public` and `/v1/fetch/public` with an `X-Keenable-Title` header. Limit: 10 requests/s, 1,000/hour per IP. |
| Keenable (key) | To do | $300 credits, higher limits | Sign up at https://app.keenable.ai/signup, Billing > Promo code, then put the key in `KEENABLE_API_KEY`. |
| Anthropic | To do | $100 Claude API credits per participant | Sign in to the Claude Console, open the offer link from the Resources tab, fill in the form. Then create a key. |
| Verda | To do (side challenge) | 500 EUR compute | Code in `.env`, redeem in the console: https://docs.verda.com/account/billing/how-to-redeem-credits/ |
| Boat | Code claimed (side challenge) | Sandboxes | Code in `.env`. boat.dev > Dashboard > Billing > Redeem code. It starts a subscription: cancel after the hackathon. |
| Lovable | Code claimed | Credits | Code in `.env`. https://community-hackathon-playbook.lovable.app/participant-resources#credits |

## Endpoints

- Creem test API: `https://test-api.creem.io/v1`, header `x-api-key`. Docs: https://docs.creem.io/llms.txt
- Creem hosted MCP: `https://mcp.creem.io/mcp` (OAuth, choose test mode on the consent screen)
- Creem test card: `4111 1111 1111 1111`, any future date, any CVC
- Keenable API: `https://api.keenable.ai/v1`, header `X-API-Key`. Docs: https://docs.keenable.ai/llms.txt
- Keenable MCP: `https://api.keenable.ai/mcp` (no key needed)

## Hackathon platform

Resources, teams, submission and judging schedule: https://iterate.inc/arctic-express-hackathon?tab=resources
