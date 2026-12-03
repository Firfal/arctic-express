# demo-store

A static fake online store ("Square desk", wooden desk objects), kept here as a base for the demo store of issue #9. Not wired to the app yet.

- 13 static pages: home, shop, 4 product pages, cart (localStorage), legal pages, 404.
- All content (products, prices, copy) lives in `build.py`. Regenerate the pages with `python3 -I build.py`.
- Open `index.html` in a browser, or serve the folder: `python3 -m http.server 8791`.
- Checkout is not connected: the order button shows a waiting message.

Origin: the store design and its images were made on 28 November and 3 December 2026, before and outside this repo. Product photos are supplier photos cut out and placed on a studio background; four in-use images are AI-generated. Fake store: see `FAKES.md` once it is used in the demo.
