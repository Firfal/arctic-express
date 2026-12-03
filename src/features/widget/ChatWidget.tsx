/**
 * OWNER: issue #6, chat widget on the demo store page.
 *
 * Belongs here: the chat UI (conversation, the Creem link when the deal
 * closes, the paid state). It talks to the server only through the
 * negotiation routes, with the types from src/lib/contract.ts:
 *   POST /api/negotiations                      StartNegotiationRequest
 *   POST /api/negotiations/[id]/messages        PostMessageRequest
 *   GET  /api/negotiations/[id]                 poll for the paid state
 * Call them without credentials; CORS for other sites is already set in
 * next.config.ts (docs/CONTRACT.md, "CORS").
 * Render the payment link from `checkout_link` messages only (`checkoutUrl`).
 *
 * The one-script-tag loader is public/widget/widget.js. The demo store page
 * that hosts the widget is src/app/store/page.tsx.
 */
"use client";

export interface ChatWidgetProps {
  productId: string;
}

export function ChatWidget({ productId }: ChatWidgetProps) {
  return (
    <aside data-product-id={productId}>
      <p>Chat widget: not implemented yet. See issue #6.</p>
    </aside>
  );
}
