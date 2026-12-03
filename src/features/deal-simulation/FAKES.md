# Demo payment simulation

| What's faked | How | Live flow |
|---|---|---|
| A completed Creem test payment | `DEMO_MODE=1` enables a seeded deal with a synthetic checkout ID. The receipt button sends a locally signed `checkout.completed` event through the existing webhook handler. | Pay through a Creem test checkout and let Creem deliver `checkout.completed`. |

With `CREEM_WEBHOOK_SECRET` configured for the app, seed the catalog and run the app with `DEMO_MODE=1`. In another terminal, generate a fresh simulation receipt:

```sh
DEMO_MODE=1 npx tsx --conditions=react-server src/features/deal-simulation/seed.ts
```

Open the printed path and choose **Simulate payment**. The receipt shows **Paid** on the next poll.
