# Plan B

## Before stage

- Drill the offline path twice with `DEMO_MODE=1 npx tsx scripts/rehearse.ts --replay --no-browser`. Pre-open the generated `replay.html` from the path printed in the terminal.
- Check that the local app, seeded hero product, Creem test products, and webhook tunnel are ready. Keep the live MCP terminal and **What buyers accepted** merchant view open.
- Start the live script with `DEMO_MODE=1` so a failed rehearsal can switch to replay.

## When something stalls

| Failure | Try once | On stage |
| --- | --- | --- |
| Store widget or live chat feed unavailable | Open the live MCP terminal. | Use the scripted buyer's terminal conversation. |
| Tunnel fails or webhook never arrives | Check that the tunnel forwards to the same app and that the Creem Test Mode destination ends in `/api/creem/webhook`. | If checkout succeeded but the webhook is missing, call the order pending. Switch to the replay for the paid sequence. |
| Seller model errors or times out | Check `NEGOTIATION_MODEL_PROVIDER` and the selected provider's key and model settings offstage. | Switch to the replay conversation. |
| Keenable returns no verified price or source | Check whether the named product listing is reachable. | Switch to replay for the competitor check. Name the source as replayed evidence. |
| Creem refuses checkout, is slow, or shows a different total | Check test-mode product linking and configuration offstage. | Switch to the replay payment result. |

Say, “The live dependency stalled. This is the replay of the demo flow.” Keep **REPLAY** visible throughout. Use the local replay tab when the app or internet is offline. The replay uses an archived competitor result, scripted dialogue, a simulated payment, and illustrative merchant figures. Continue with the marked discount, payment result, and merchant view in the replay. Never describe replay as a live payment or send a synthetic webhook to the stage database.
