# CardOrbit

Pokémon card shop, collector dashboard and card album in one project.

- `index.html` — the whole website (shop, packs, album, user and admin dashboards)
- `server.js` — a small price server that keeps your PriceCharting and PSA tokens private and serves the site
- `.env.example` — template for your tokens

## Run it in VS Code

1. Install [Node.js](https://nodejs.org) 18 or newer.
2. Open this folder in VS Code.
3. Copy `.env.example` to `.env` and paste in your tokens (see below). You can leave them blank at first.
4. Open the VS Code terminal and run:

   ```
   npm start
   ```

5. Open <http://localhost:3000>.

No `npm install` is needed: the server has no dependencies.

Demo logins: `demo@cardorbit.my` / `demo123` (collector) and `admin@cardorbit.my` / `admin123` (admin).

## Every set in the shop and album

The shop has an **Every set** tab and the album has **All sets**, covering every Pokémon TCG set ever printed with free TCGplayer and Cardmarket prices.

- Customers browse any set. In-stock cards can go in the cart. Out-of-stock cards show the TCGplayer market price as a guide and a **Request this card** button.
- In **Admin → Inventory → Add cards from every set**, pick a set and type a stock count next to any card, or stock every card shown in one go (filter by rarity first, for example only Special Illustration Rares). Raw prices default to TCGplayer market. Set PSA 10 prices yourself.
- **Customer requests** show which out-of-stock cards people want, so you know what to buy next.
- **Update imported prices from TCGplayer** refreshes the market price of every card you stocked from the catalogue. Prices you changed by hand are kept.

### Download the whole catalogue (recommended, free)

```
npm run catalog
```

This saves every set and card into the `data` folder. The site then reads cards from your own server instead of the API, so browsing never hits the daily limit and pages load faster. It takes about 8 to 10 minutes without a key, or about 1 minute with a free `POKEMONTCG_API_KEY` in `.env`. Run it again whenever you want fresh market prices, or refresh one set with `npm run catalog -- sv3pt5`.

## Product pictures

Single cards use the official card scans from the Pokémon TCG API. Sealed products (packs, ETBs, bundles, boxes, collections, tins) and Japanese promos such as the Poncho-wearing Pikachu aren't in any free database, so they show a styled box with the set logo, or a "Japanese promo" tile, until you add a photo.

To add your own photos, go to **Admin → Inventory**. Products without a real picture have a gold **Add picture** button; pick a JPG, PNG or WebP. The picture is resized automatically. While `npm start` is running, it's saved into `images/products` in your project folder. Without the server it's kept in your browser only. Use photos you took yourself or have permission to use; other stores' product photos are their copyrighted images. The upload route is for local use, so add a proper admin login before putting the site online.

## Where the data comes from

| Source | What it gives the album | Needs |
|---|---|---|
| Pokémon TCG API | Every set and card, card images, TCGplayer market prices (USD) and Cardmarket trend prices (EUR) | Nothing. A free key from dev.pokemontcg.io raises the limit from 1,000 to 20,000 requests a day. Paste it under **My album → Connections**. |
| PriceCharting | Sold prices for ungraded, PSA 9, PSA 9.5, PSA 10, BGS 10 and CGC 10 | A paid PriceCharting subscription. Your token is on the Subscription page under **API/Download**. Put it in `.env` as `PRICECHARTING_TOKEN`. |
| PSA | Cert verification (grade, card, year) and population counts | A free PSA account. Get an access token at psacard.com/publicapi. Put it in `.env` as `PSA_TOKEN`. |
| Collectr | No public API. If you have your collection as a spreadsheet, save it as CSV and use **Connections → Import**. | — |
| Shiny | Not connected. Shiny has no public API, and its terms allow exports only for personal backup and forbid moving them into another platform. | — |

Prices in the album are shown in ringgit using the US$ → RM rate set in **Admin → Store rules**.

### How a card's value is chosen

- Raw cards: TCGplayer market price for the printing you picked (normal, holo, reverse holo…).
- Graded cards: PriceCharting's sold price for that grade (PSA 10, PSA 9, BGS 10, CGC 10…), once you've matched the card to a PriceCharting product. Without a match, the raw TCGplayer price is used.
- Press **Refresh prices** in the album to update everything and add a point to the value-over-time chart.

## Things to know before going live

- Accounts, orders, the album and stock are stored in the visitor's browser (localStorage). A real shop needs a database, proper sign-in and a payment gateway (Billplz, iPay88, Stripe…).
- PriceCharting licenses its API data for your internal use. Showing PriceCharting prices to your shop's customers, or letting other people use the album with your token, needs their commercial license and written permission. The shop's built-in catalogue prices were copied from PriceCharting on 3 Nov 2026, so review that before launch.
- PriceCharting allows one API call per second. The server queues calls and caches results for 24 hours.
- Never put tokens in `index.html`. Keep them in `.env`, which `.gitignore` already excludes.
- Pokémon and card artwork © Nintendo, Creatures, GAME FREAK and The Pokémon Company. CardOrbit is independent and not affiliated with them.
