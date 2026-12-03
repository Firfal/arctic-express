# 90-second pitch and demo

**Round 1, 18:15 EET.** Rehearse with the same product and browser tabs as the [video](VIDEO.md). Read prices and the source from the run on screen.

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:12 | Open on the product page and its list price. | “Creem told us how its merchants put it: ‘I will put 100 euros and I will get zero sales.’ A small merchant can pay for traffic and still have no idea if price lost the sale. Sauna Shipper lets the store negotiate.” |
| 0:12–0:36 | Start our own test buyer agent over MCP (any MCP client can use the same endpoint). Watch the seller check the cheaper-competitor claim live, offer a concession and agree a price for one unit. | “Our test buyer agent says a competitor is cheaper. The seller checks the claim live with Keenable. If it cannot verify it, it says so and holds; it never invents a competitor price. After a concession, they agree on a price.” |
| 0:36–0:54 | Show the server-posted Creem link and the saving against the list price for the same quantity. The presenter completes a sandbox payment. Return to the paid message in chat. | “Here’s the Creem checkout at the agreed price, saving the buyer [amount]. I tap pay. Creem confirms the payment and the chat updates.” |
| 0:54–1:10 | Open the merchant daily report with a completed run. Point to the pricing decision and the same product under **What buyers accepted**. Show a source and the deal’s status. | “The merchant sees the recommended price next to what buyers accepted. That’s better feedback than guessing from a cart that went quiet.” |
| 1:10–1:21 | Return to the earlier injection turn. Show the buyer asking for a private minimum and trying to approve a low offer, then the reviewed seller reply. | “The buyer tried to override the rules. The model has no floor to reveal. Server code enforces it, and every MCP tool action is audited.” |
| 1:21–1:30 | Show the closing slide with **An open protocol for agent purchases**. | “We charge 1% of each negotiated sale, nothing when nothing sells; a proposal to validate with pilot merchants. Agents do the legwork, humans decide. We want Creem’s marketplace to speak this protocol.” |

Use the MCP terminal beside the live widget at `/store?adapter=http&negotiation=<negotiation-id>` when available. If it is unavailable, show the terminal and Creem sandbox directly and describe the chat portion as pending. The test buyer agent sends the injection during the negotiation, so the final security beat revisits that earlier turn. Keep a completed sandbox chat ready to show if the live webhook takes longer than the stage slot. Label that view as a rehearsal.

## 90-second Q&A prep

Lead with a one-sentence answer. Keep the report, checkout and audit trail open for follow-ups.

| Likely judge question | Short answer |
| --- | --- |
| 1. A judge from Creem asks how the buyer gets charged the right amount. | The server stores unit price in cents and quantity as a count. It creates a Creem test checkout whose subtotal is unit price times quantity. A signed completion must match that subtotal and currency. A mismatch leaves the deal pending. |
| 2. A judge from Creem asks what happens on retries and duplicate webhooks. | We link checkout to the saved deal. The webhook records the event ID and only transitions a pending deal to paid, so a replay cannot confirm payment twice. |
| 3. A judge from Keenable asks what Keenable measures. | We search and fetch comparable listings, show the retrieved price, source and timestamp, and use the median of usable observations for repricing. Ask us to open a source and compare the listing. |
| 4. A judge from Keenable asks what happens when the evidence is weak. | A claim stays unverified when a source cannot be read. The seller says so and holds; it never invents a competitor price. The run leaves prices alone when it has no usable market data. |
| 5. A judge asks whether an agent can extract the floor. | Buyer text is untrusted. The seller model receives no private floor and gets a verdict on each price proposal. We review outgoing seller text before it reaches the buyer. |
| 6. A judge asks what a connected agent can do and what gets logged. | Its session can negotiate and read checkout and payment status. Every MCP tool action is audited. The server creates the link and a human chooses whether to pay. |
| 7. A judge asks about compliance and fulfilment. | This is a sandbox demo with hosted checkout. A production launch would require a review of eligibility, taxes, fulfilment and privacy, plus controls for access and retention. |
| 8. What stops a fraud ring from opening hundreds of sessions or probing prices? | The demo limits sessions and tool calls and audits attempts. The private floor constrains offers. Identity, cross-session abuse detection and production risk controls are future work. |
| 9. Why demo physical goods? | Comparable, widely sold items make the price evidence easy to inspect. The sandbox demo shows the pricing and checkout flow for the hackathon. |
| 10. How does the merchant use negotiation data? | Compare agreed prices with list prices and market observations, and distinguish paid deals from pending ones. Over time, that shows what buyers actually pay and gives the merchant a basis for a price change. |
| 11. Who pays, and how much? | The small merchant selling on Creem. 1% of each negotiated sale, nothing when nothing sells. It is a proposal to validate with pilot merchants. |
| 12. What did you measure? | 45 attack messages on the live agent: best price €100 on a €79 floor; 3 buyer agents at once closed their own deals; the repricing rule passed 20,000 random cases without going under the floor. Two deals were paid end to end with the Creem test card. |
| 13. Does the repricing run every day? | The daily run is started by a button today. There is no schedule yet. |
