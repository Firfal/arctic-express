# Creem test checkout

This feature always initializes the official SDK with `server: "test"`. It accepts `CREEM_TEST_API_KEY`, or `CREEM_API_KEY` when that value is a test-mode key. It never falls back to `CREEM_LIVE_API_KEY` or the live API. Set `CREEM_WEBHOOK_SECRET` to the secret for the test webhook.

The repository root `.env.example` lists the variable names. Keep values in the ignored root `.env`; do not commit them.

## Create the three demo products

After `npm run db:seed`, run:

```sh
npx tsx --conditions=react-server src/features/checkout/seed-creem-products.ts
```

Each product has a stable Creem `external_id` (`arctic-express-<local product id>`). For every local product without a `creem_product_id`, the script first searches Creem for that `external_id` and reuses the product it finds; it creates one, at the local list price, only when Creem has none. It then stores the Creem product id in `products.creem_product_id`. It never changes an existing Creem product.

`npm run db:reset` clears `products.creem_product_id`, so run the script again after every reset: it links the same three Creem products back and creates no duplicate. The search-and-reuse path is covered by a test with Creem faked at the HTTP boundary; it has not been run against the real test API.

## Run a checkout and webhook locally

1. Set `CHECKOUT_RETURN_ORIGIN` to the app's public origin and run `npm run dev`. New checkouts return to `/deal/<deal-id>`, which polls until the webhook confirms payment.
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

   This signs a fake `checkout.completed` payload, carrying an order at the deal's agreed total and currency, with `CREEM_WEBHOOK_SECRET` and posts it to `WEBHOOK_URL`, or `http://localhost:3000/api/creem/webhook` by default. It requires the deal to have a checkout id. The fake event marks the deal paid; reset the demo database before another payment walkthrough.

## Shipping address

This demo collects the buyer's name and shipping address in chat. The current negotiation contract stores neither as structured data, so checkout metadata currently carries the deal id, negotiation id (`buyerRef`) and product id. `customer.name` can prefill the buyer's name, but the SDK's customer object has no shipping-address fields. Creem supports up to three generic checkout custom fields, including text fields, but Lewis chose chat collection for this demo; adding structured name/address data to checkout metadata needs a shared-contract change.

## What the webhook checks before marking a deal paid

- The signature, on the raw body. Bodies over 1 MB are refused with 413 before they are read in full.
- `order.amount` equals the agreed unit price × quantity, in cents. `order.amount` is Creem's order total before tax and before discount, in the product's currency, so a test payment with VAT added passes (`amount_paid` includes the tax and is not compared for equality).
- `order.currency` equals the deal's and the product's currency.
- No discount was applied (`order.discount_amount`), and, when Creem did no currency conversion, `order.amount_paid` is not under the agreed total.

On a mismatch the deal stays `pending`, no `payment_confirmed` message is posted, one line is logged (ids and amounts only) and the route still answers 200 so Creem stops retrying. The event is stored in `webhook_events` with `type` = `checkout.completed:mismatch:<reason>` (the table has no status column), so a replay is ignored. A `checkout.completed` whose checkout id is on no deal is acknowledged but not stored, so a redelivery is processed again.
