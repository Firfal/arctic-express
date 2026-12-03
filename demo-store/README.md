# demo-store

Joulu & Co., the fake online store of the demo (issue #9): one product, a deluxe velvet Santa Claus suit, and the negotiation chat bubble of issue #6. Built on Quentin's static store base ("Square desk"). The whole site is in English.

- From the repository root, run `npm run db:seed`, link the catalog with `npx tsx --conditions=react-server src/features/checkout/seed-creem-products.ts`, then run `npm run dev`.
- Open `/store/santa-suit.html` for Joulu & Co., or `/store/square/` for the original Square desk storefront.
- Choose **Negotiate the price** to chat about the product. The price comes from SQLite. After agreement, the chat posts a Creem test checkout link and polls for the payment receipt.
- Run `npx tsx demo-store/smoke.ts` against the configured app to prove the Square desk product can close below list and get a checkout link. The script leaves payment to the buyer.
- Regenerate the Joulu templates with `python3 -I demo-store/build.py`. The cart uses local storage and payment goes through the chat.

Photos: free photos from Pexels (Pexels License, no attribution required), credited here anyway: 6050499 (`scene-tree`, `santa-tree`), 6050484 (`santa-armchair`, `scene-armchair`), 6050481 (`santa-letter`), 6050488 (`santa-closeup`), 40575559 (`santa-hallway`), at https://www.pexels.com/photo/<id>/. Cropped to portrait for the gallery. Fake store: see `FAKES.md`.
