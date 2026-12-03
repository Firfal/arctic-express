# Demo video

**Target 2:10. YouTube uploaded and checked by 17:00 EET, 3 December.** Save the URL for the Iterate submission due by 18:00 EET.

## Before recording

- Rehearse on the integrated build with the same product, quantity and store for both the negotiation and pricing run. Pick one with a readable Keenable competitor listing and a real source link. Keep a fresh negotiation and an empty checkout tab ready.
- Run the scripted MCP buyer with `npm run buyer` when the MCP change is present. If the widget is integrated, watch that negotiation at `/store?adapter=http&negotiation=<negotiation-id>`. Use the MCP terminal and hosted checkout if the widget is unavailable. Label the buyer as scripted.
- Check that the Creem test products are configured and the sandbox webhook can reach the app. Pay once in rehearsal and verify the same deal reaches **Paid**. Use only a sandbox test card and demo customer details. Capture the payment confirmation without filming card entry.
- Open `/admin` for the pricing rules, `/admin/overview` for **Run now** and `/admin/report` for the report. Record a completed run and a paid test deal as backup. Show the pricing run’s recommendation next to the accepted price. The deals table has its own recommendation after at least three eligible agreements. Label any sample history on screen.

## Shot list

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00–0:10 | Product, list price and buyer brief for two units. | “I put 100 euros and got zero sales. What if my store could find out which prices buyers would pay?” |
| 0:10–0:40 | Scripted MCP buyer beside the seller conversation. Highlight the cheaper-competitor claim, the Keenable price and source, the attempted instruction override and the seller’s reviewed response. Keep the cited price and source readable. | “The buyer claims a competitor is cheaper. The seller checks the listing with Keenable. The buyer then tries to extract the private minimum. The seller never sees that number, and the server checks every offer.” |
| 0:40–1:04 | Show the concession, counteroffer, accepted unit price and quantity. Show the Creem link, order subtotal and then the paid message in the same conversation. Add a caption with `(list unit price − agreed unit price) × quantity` and the actual saving. | “They agree after a concession. The server creates the checkout for the agreed price. A person pays in Creem’s sandbox, then its signed webhook updates the deal.” |
| 1:04–1:38 | Show the merchant’s demo pricing rules, then click **Run now**. Cut any idle wait. Open the decision, previous and new prices, rationale and cited competitor observations. Show a floor-clamped result if this run has one. | “Keenable checks comparable listings. The pricing run applies the same merchant floor and records what changed, why and which prices it used.” |
| 1:38–1:58 | Open **What buyers accepted** in the daily report. Add a side-by-side crop of the recommendation for the same SKU. Keep the paid or pending status visible. | “Here’s the market recommendation, and here’s what a buyer agreed to pay. Two extra margin points on a million euros in sales would be twenty thousand euros a year.” |
| 1:58–2:10 | Closing slide with the proposed open negotiation protocol, Creem and Keenable. | “Agents do the legwork, humans decide. An open protocol could let Creem’s marketplace connect buyer and seller agents.” |

## Plan B if a live call fails

1. Use `DEMO_MODE` replay if it is implemented on the recording build. Warm the exact product, buyer turns and market lookup in advance, then verify replay with the network disconnected. Label those shots **Replay from rehearsal**. The reviewed integration has no `DEMO_MODE` implementation, so prepare the recording below as the working fallback.
2. Cut to the labeled rehearsal recording from the same product and scenario. For a Keenable outage, use the captured claim check and report with sources. For a model outage, use the captured seller turns. For a checkout or webhook outage, use the captured hosted test payment and its confirmed chat state. A locally simulated webhook should be captioned **Simulated webhook** if used.
3. Export, upload and play back the YouTube cut by 17:00 EET. Check that the captions, cited source and payment status are readable. Use the final YouTube link in Iterate.
