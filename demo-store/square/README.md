# demo-store

Square desk is the wooden desk accessories demo store. It has a home page, shop, four product pages, a cart, legal pages, and a 404 page.

- From the repository root, run `npm run db:seed` and `npm run dev`, then open `/store/square/`.
- Regenerate the HTML and catalog templates with `python3 -I demo-store/square/build.py`. The app fills the price tokens from SQLite when serving these templates.
- Select **Négocier le prix** on a product page to negotiate and pay through the chat. The cart holds demo items in local storage.

Origin: the store design and its images were made on 28 November and 3 December 2026, before and outside this repo. Product photos are supplier photos cut out and placed on a studio background; four in-use images are AI-generated. Fake store: see `FAKES.md` once it is used in the demo.
