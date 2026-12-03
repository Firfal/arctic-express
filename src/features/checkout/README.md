# Creem test checkout

This feature always initializes the official SDK with `server: "test"`. It accepts `CREEM_TEST_API_KEY`, or `CREEM_API_KEY` when that value is a test-mode key. It never falls back to `CREEM_LIVE_API_KEY` or the live API. Set `CREEM_WEBHOOK_SECRET` to the secret for the test webhook.

The repository root `.env.example` lists the variable names. Keep values in the ignored root `.env`; do not commit them.

## Create the three demo products

After `npm run db:seed`, run:

```sh
npx tsx --conditions=react-server src/features/checkout/seed-creem-products.ts
```

Products use a stable Creem `external_id` and the local product list price. The script stores each Creem product id in `products.creem_product_id`. Re-running it updates the same Creem product rather than creating another.

## Run a checkout and webhook locally

1. Start the app: `npm run dev`.
2. Complete a negotiation until it has a pending deal and checkout link.
3. Use the test card `4111 1111 1111 1111` with any future expiry and CVC on the hosted Creem checkout.
4. To receive real Creem webhook events on a local server, start either tunnel:

   ```sh
   cloudflared tunnel --url http://localhost:3000
   # or: ngrok http 3000
   ```

   Register the tunnel URL ending in `/api/creem/webhook` in Creem's **Test Mode** webhook settings and select `checkout.completed`.
5. To exercise the signed local webhook path without making a payment, find the deal id from the database, then run:

   ```sh
   npx tsx --conditions=react-server src/features/checkout/send-test-webhook.ts <deal-id>
   ```

   This signs a fake `checkout.completed` payload with `CREEM_WEBHOOK_SECRET` and posts it to `WEBHOOK_URL`, or `http://localhost:3000/api/creem/webhook` by default. It requires the deal to have a checkout id. The fake event marks the deal paid; reset the demo database before another payment walkthrough.

## Shipping address

This demo collects the buyer's name and shipping address in chat. The current negotiation contract stores neither as structured data, so checkout metadata currently carries the deal id, negotiation id (`buyerRef`) and product id. `customer.name` can prefill the buyer's name, but the SDK's customer object has no shipping-address fields. Creem supports up to three generic checkout custom fields, including text fields, but Lewis chose chat collection for this demo; adding structured name/address data to checkout metadata needs a shared-contract change.
