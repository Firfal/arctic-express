# Access

Secrets live in `.env` at the repo root (not committed). Build it from `.env.example`.

| Service | What it is for | How to get it |
|---|---|---|
| Creem (test) | Products, checkouts, webhooks in test mode | Create a sandbox store and put its key in `CREEM_API_KEY`. See `src/features/checkout/README.md`. |
| Keenable | Web search and page fetch | Works without a key: `POST /v1/search/public` and `/v1/fetch/public` with an `X-Keenable-Title` header. Limit: 10 requests/s, 1,000/hour per IP. For higher limits, sign up at https://app.keenable.ai/signup and set `KEENABLE_API_KEY`. |
| Anthropic | Seller agent model | Create a key in the Claude Console and set `ANTHROPIC_API_KEY`. |
| Verda (optional) | OpenAI-compatible inference for the seller or the market extraction model | Set `NEGOTIATION_MODEL_PROVIDER`, `NEGOTIATION_MODEL_BASE_URL` and `NEGOTIATION_MODEL_API_KEY`. |

## Endpoints

- Creem test API: `https://test-api.creem.io/v1`, header `x-api-key`. Docs: https://docs.creem.io/llms.txt
- Creem hosted MCP: `https://mcp.creem.io/mcp` (OAuth, choose test mode on the consent screen)
- Creem test card: `4111 1111 1111 1111`, any future date, any CVC
- Keenable API: `https://api.keenable.ai/v1`, header `X-API-Key`. Docs: https://docs.keenable.ai/llms.txt
- Keenable MCP: `https://api.keenable.ai/mcp` (no key needed)
