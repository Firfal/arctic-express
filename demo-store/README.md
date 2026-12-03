# demo-store

Joulu & Co., the fake online store of the demo (issue #9): one product, a deluxe velvet Santa Claus suit, and the negotiation chat bubble of issue #6. Built on Quentin's static store base ("Square desk"). The whole site is in English.

- Static pages: home (`index.html`), `shop.html`, the product page `santa-suit.html`, `cart.html` (localStorage), legal pages, 404.
- All content (product, prices, copy, widget install) lives in `build.py`. Regenerate the pages with `python3 -I build.py`.
- Serve the folder: `python3 -m http.server 8791 --directory demo-store`, with the app running (`npm run dev`).
- The chat bubble loads `widget.js` from the app at `http://localhost:3000` (`PLATFORM` in `build.py`). Open a page with `?platform=http://host:port` to use another app address; it is kept for the session.
- The product in the chat is `prod_demo_down_parka` from the app's catalog. Its price on the page (€120) is static: the daily pricing job changes the catalog price, not this page.
- Checkout from the cart is not connected: the button shows a holding message. The deal closes in the chat, with the Creem link.

Photos: free photos from Pexels (Pexels License, no attribution required), credited here anyway: 6050499 (`scene-tree`, `santa-tree`), 6050484 (`santa-armchair`, `scene-armchair`), 6050481 (`santa-letter`), 6050488 (`santa-closeup`), 40575559 (`santa-hallway`), at https://www.pexels.com/photo/<id>/. Cropped to portrait for the gallery. Fake store: see `FAKES.md`.
