/**
 * OWNER: issue #6, chat widget on the demo store page.
 *
 * The chat itself is not a React component: it is the embeddable widget in
 * public/widget/ (loader widget.js + an iframe), the same one any other store
 * installs with a script tag. This component only does, in React, what that
 * script tag does: set window.NegotiationChatConfig and load the loader.
 *
 * The widget talks to the server through public/widget/adapters/http.js, which
 * follows the negotiation routes of src/lib/contract.ts. See docs/widget.md.
 */
"use client";

import { useEffect } from "react";
import type { Product } from "@/lib/contract";

export interface ChatWidgetProps {
  productId: string;
  /** Shown at once, before the API answers. The server stays the source of truth. */
  product?: Pick<Product, "name" | "listPriceCents" | "currency" | "imageUrl">;
  websiteId?: string;
  brandName?: string;
  /** Default "http": the real negotiation routes. "mock" is the scripted seller; "auto" falls back to it only on a 501. */
  adapter?: "http" | "mock" | "auto";
}

declare global {
  interface Window {
    NegotiationChatConfig?: Record<string, unknown>;
    NegotiationChat?: NegotiationChatApi;
  }
}

/** What the loader exposes on the page for buyer agents. Mirrors docs/widget.md. */
export interface AgentTurn {
  reply: string;
  offer: { id: string; priceCents: number; quantity: number; status: string } | null;
  market: { competitors: unknown[] } | null;
  /** `url` is null while the store has agreed but the payment link does not exist yet. */
  checkout: { url: string | null; priceCents: number | null } | null;
  payment: { status: string };
}
export interface NegotiationChatApi {
  open(): Promise<unknown>;
  getProduct(): Promise<{ id: string; name: string; priceCents: number } | null>;
  startNegotiation(): Promise<unknown>;
  sendMessage(input: { text: string }): Promise<AgentTurn>;
  submitOffer(input: { priceCents: number; quantity?: number; message?: string }): Promise<AgentTurn>;
  acceptOffer(input?: { offerId?: string }): Promise<AgentTurn>;
  on(event: string, listener: (payload: { status?: string }) => void): () => void;
}

export function ChatWidget({ productId, product, websiteId = "store_demo", brandName, adapter = "http" }: ChatWidgetProps) {
  useEffect(() => {
    if (window.NegotiationChat) return;
    // Demo switches: ?adapter=mock|http, ?negotiation=neg_… (watch a negotiation
    // opened elsewhere, for example by a buyer agent over MCP), ?reset=1.
    const query = new URLSearchParams(window.location.search);
    if (query.get("reset")) {
      Object.keys(localStorage)
        .filter((key) => /^nc[:-]/.test(key))
        .forEach((key) => localStorage.removeItem(key));
    }
    window.NegotiationChatConfig = {
      websiteId,
      adapter: query.get("adapter") ?? adapter,
      negotiationId: query.get("negotiation"),
      open: query.get("negotiation") ? true : undefined,
      brand: { name: brandName },
      // The store page has a scripted buyer agent: AI Connect offers to run it.
      agentDemo: true,
      product: {
        id: productId,
        name: product?.name,
        priceCents: product?.listPriceCents,
        currency: product?.currency,
        image: product?.imageUrl ?? undefined,
      },
    };
    const script = document.createElement("script");
    script.src = "/widget/widget.js";
    script.async = true;
    document.body.appendChild(script);
  }, [productId, product, websiteId, brandName, adapter]);

  return null;
}
