# 🎭 MorionMarket

A low-budget marketplace for **Marinduque**. Six towns, local stalls, home cooks, bakeries, hardware shops and services.

- Buyers join free and save their favorite suki.
- A store owner or an online shop owner pays **₱199 a month** to create a storefront.
- A **COM Rider** and a **COM Sakay** driver register for **₱99 a month**.
- **COM Rider** delivers market orders around the town.
- **COM Sakay** books tricycle, habal-habal and van rides between towns.
- One hidden admin dashboard owns the marketplace.

Built as a static site (HTML, CSS, plain JavaScript) with **Supabase** for the database and sign-in.

---

## What is inside

| File | Use |
| --- | --- |
| `index.html` | Page shell, header, footer, modal and toast area |
| `styles.css` | All styles (Morion red and gold) |
| `data.js` | Towns, categories, demo data, fare helpers, local cache |
| `app.js` | Views, routing, sign-in, favorites, store pages, buyer account |
| `portals.js` | Seller, rider, COM Sakay driver, delivery booking, ride booking |
| `verify.js` | Document upload, verification card and the verified badge |
| `products.js` | Product list, product photos and the product cards |
| `shop.css` | Product cards, the moving photo strip and the store cover |
| `maps.js` | OpenStreetMap maps (Leaflet): market, store, ride route, delivery |
| `trust.css` | Styles for the badge, the documents, the photo gallery and the map |
| `admin.js` | Hidden admin dashboard |
| `config.js` | Supabase URL and anon key (the live `morionmarket` project is already filled in) |
| `package.json` | Optional dev server only (`npm run dev`). Vercel and the zip need no build. |
| `server.js` | Zero-dependency static server for local use and for Node hosts (`npm start`). |
| `db.js` | Supabase adapter: auth, load, save, photo upload |
| `supabase/schema.sql` | Tables, indexes, row level security, photo bucket |
| `supabase/seed.sql` | Sample Marinduque content |
| Photos | Loaded from Wikimedia Commons by URL (see credits at the end) |

### Prices

| Who | Price |
| --- | --- |
| Store owner or online shop owner (own storefront) | ₱199 a month |
| Delivery rider (COM Rider) | ₱99 a month, no platform fee |
| COM Sakay driver | ₱99 a month |
| Buyer | free |

A rider pays ₱99 a month and keeps 100% of every delivery fee. MorionMarket takes ₱0 from it.

The admin changes both prices in **Admin → Design**. `data.js` holds the defaults (`state.site.price` for a store, `state.site.riderPrice` for a rider or driver).

---

## Run it now

Open the folder with the built-in server. It needs no install and no network:

```bash
npm start          # or: node server.js
```

Then open `http://localhost:3000`. The host passes `PORT` to `server.js`, so the same command works on a Node host.

Any other static server also works, for example `python3 -m http.server 3001`.

If you prefer Vite, install it once (`npm i -D vite`) and run `npx vite --port 3000`.

With no Supabase keys, the site runs in **local demo mode**: data is saved in your browser only.

---

## Connect Supabase (about 5 minutes)

The live site is already connected to the **`morionmarket`** project (`ofetqprrcpomjnrhdfga`, region Singapore). `config.js` holds its URL and anon key, and `schema.sql` plus `seed.sql` are already applied. **Nothing to paste, and no SQL to run.**

Follow the steps below only when you build a fresh project.

1. **Create a project** at [supabase.com](https://supabase.com). Choose the nearest region (Singapore works well for PH).
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, then press **Run**.
3. Open a second query, paste all of `supabase/seed.sql`, then press **Run**. The market is now filled.
4. Go to **Authentication → Users → Add user**. Use:
   - email: `lemuelbenjamin.malate@gmail.com`
   - password: a strong password you keep
   - tick **Auto confirm user**
   This account is the owner. Admin rights are linked to this email only.
5. **Only for a different project:** go to **Project Settings → API** and copy the **Project URL** and the **anon public key**. Then put them in `config.js`:

```js
window.MM_CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-KEY'
};
```

6. Reload the site. You will see "Connected to the live database."
7. Sign in with the owner email. The admin dashboard opens by itself.

### Seller, rider and driver accounts

Buyers create their own account on the site. After a buyer signs up:

- Buyer sign-up creates the account already confirmed (email confirmation is bypassed on purpose, because the Supabase built-in mailer rate-limits sign-ups). No verification email is sent and no MFA step is required. The new buyer appears in the admin **People** tab within the live refresh cycle.
- **Seller:** they send a store request from the Sell form. It appears in the admin **Requests** tab. Approve it in the admin dashboard. The store is created with the email from the request as owner. The owner then clicks **Sign in**, enters that email and a password, and Supabase sends a confirmation email. After opening the link in that email, the owner signs in again and the store dashboard opens by itself.
- **Rider / Sakay driver:** they apply from the rider or Sakay page. Approve the application in the admin **Requests** tab.

### Photos

The `store-photos` bucket is created by `schema.sql` and is public for reading.

- A signed-in seller uploads into a folder named after their user id: `<user id>/covers/…`, `<user id>/gallery/…`, `<user id>/products/…`. The storage policy checks that folder, so a seller cannot write into another seller's folder.
- The admin can write any file in the bucket.
- With Supabase keys set, the site shrinks the photo in the browser, sends the file to Storage, and saves only the public URL in `stores.photo`, `stores.photos` or `products.photo`. The database stays small and the page loads fast.
- With no keys (demo mode), the photo stays in this browser as a small data URL. Nothing is uploaded.

---

## Verified badge and documents

The admin is the only one who can give the ✔ verified badge.

- **Store:** Mayor's or business permit, owner valid ID, selfie with the ID, store front photo and barangay clearance. DTI registration is optional.
- **COM Rider:** driver's license, OR/CR of the motorcycle or vehicle used for delivery, another government ID, and a selfie with the license. Barangay or police clearance is optional.
- **COM Sakay driver:** the same files, plus the franchise as an optional file.

How it works:

1. The seller, rider or driver opens the portal and uploads each file from a phone or a computer. The site shrinks every photo before it saves it.
2. The **Send to the admin** button stays off until every required file is present.
3. The admin opens **Admin → Verification**, looks at the photos, then presses **Approve and give badge** or **Reject** with a reason.
4. A rider or a Sakay driver sees the job list only after the badge is on.
5. Buyers see the badge on the store card and on the store page, with the list of checked documents.

The admin can also give or remove a badge from **Admin → Stores**. `schema.sql` adds a trigger, so a seller can never set `verified` on their own row.

### Where the documents are kept

The live database stores the ID photos, permits and selfies in their own table, `verification_docs`. Row level security is on:

- The **admin** can read every row.
- A **seller, rider or driver** can read and write only the rows that belong to their own email.
- **Buyers and guests** cannot read the table at all, so no ID photo is public.

Only the badge and the status stay in the public `stores`, `riders` and `drivers` rows: `verified` plus `verify` with the sent date, the review date and the reason. The store page lists the types of document that the admin checked, but it never shows a file.

In demo mode the files stay in your browser only, inside `localStorage`. Nothing leaves the device.

Sellers upload their own cover photo and up to four gallery photos from **My store → Store settings**.

## Products and photos

Every product has a name, a price and its own photo. No stock photo is used.

- **Seller:** open **My store → Products & prices**. Add a product, then press **Add photo** on its row and pick a photo of the real item. The site makes the photo small before it saves it.
- **Admin:** open **Admin → Stores → Products** on any store. The admin can add, edit, delete and change the photo of every product in every store.
- **Buyer:** the store page shows the products as cards. A photo card zooms a little on hover, and the photo strip above the cards moves slowly. The strip stops when the pointer is on it, and it does not move at all when the device asks for less motion.

Product photos are shop photos, so they are public. In live mode the file goes to Supabase Storage and `products.photo` keeps only the URL. In demo mode it stays in the browser as a data URL.

The market starts empty. `data.js` and `supabase/seed.sql` ship no sample store, so every store on the site is real and approved by the admin.

## Maps

Maps use **Leaflet** and the tiles of **OpenStreetMap**. They show the market page (`#/map`), every store page, the COM Sakay route and the delivery drop-off. The pin sits on the town center, not on the exact door. Keep the OpenStreetMap credit line on every map.

## Admin access rules

- The dashboard has no public link and no public page.
- `isAdmin()` checks the signed-in email: `lemuelbenjamin.malate@gmail.com`. A stored role never creates an admin.
- Every other account that opens `#/admin` sees "Page not found".
- The database enforces the same rule in `public.is_admin()`. All write policies use it, so the browser cannot fake admin rights.

To use a different owner email, change it in **both** places:

- `supabase/schema.sql` → `public.is_admin()`
- `data.js` → `ADMIN_EMAIL`

Then run the schema again.

---

## Deploy

Any static host works. No build step, no server, no `package.json`.

The live repository is [malatelemuelbenjamin-source/MorionMarket](https://github.com/malatelemuelbenjamin-source/MorionMarket). It already holds every file and the live Supabase keys, so a deploy needs no extra setup. `morionmarket.zip` in the parent folder is the same 24 files, ready to upload to Google AI Studio or Netlify.

**Vercel (from GitHub):**

1. Push this folder to the repository root. `index.html` must sit at the top level. The live repository already does this — skip this step when you import it.
2. In Vercel press **Add New → Project** and import the repository.
3. Framework preset: **Other**. Build command: leave empty. Output directory: leave empty.
4. Press **Deploy**. Vercel serves the files as they are.

`vercel.json` is included, so clean URLs and two safe headers are set for you. The site uses hash routes (`#/store/s1`), so no rewrite rule is needed. `vercel.json` also tells Vercel to skip the build, so the `package.json` dev server is never used there.

**Google AI Studio (Build):** import the GitHub repository instead of pasting files. On the [Build page](https://aistudio.google.com/apps) press the **+** button in the prompt box, choose **Import from GitHub**, pick `MorionMarket` and press **Import repository**. Build mode reads `package.json` and starts the site with `npm run dev`, which runs `node server.js` — no install needed.

### `Requested entity was not found`

This message comes from Google Cloud, not from this code. AI Studio shouts it when Build mode tries to use a Google Cloud project that is missing, deleted or not linked to your account. Fix it in this order:

1. **Link a project before you press Run or Publish.** In Build mode open **Publish → Get started** (or **Settings → Publish**) and create or pick a Google Cloud project. If your account is eligible, choose the free **Cloud Starter Tier** — it needs no project and no billing.
2. **Check the project is still there.** Open [console.cloud.google.com](https://console.cloud.google.com) with the same Google account. If the project was deleted, the ID stays in AI Studio as a dead link, so create a new project and pick it again.
3. **Check billing.** A standard project must have Cloud Billing enabled before Cloud Run can host the app.
4. **Check the GitHub app.** In GitHub open **Settings → Applications → Google AI Studio → Configure** and allow this repository. Without it the import makes an empty workspace.
5. **Reload the page** after the link, then press Run again. A stale tab keeps the old, broken project ID; a fresh tab picks up the new one.

No key, SQL or file change in this repository causes that message, so the steps above are the whole fix. If your account still refuses to link a project, deploy on Vercel below — it needs no Google Cloud project at all.

**Netlify:** drag the folder into the dashboard, or connect the repo and set no build command, publish directory `/`.

**GitHub Pages:** Settings → Pages → Source: `Deploy from a branch`, branch `main`, folder `/ (root)`.

`config.js` holds only the **anon** key, which is safe to publish. Never put the **service role** key in this repo.

---

## Security notes

- Passwords are handled by Supabase Auth. The site never stores them.
- Row Level Security is on for every table. Admin-only writes are checked in the database.
- Guests may send a store request, a delivery request and a ride request. They cannot read other buyers' orders.
- Buyer sign-up bypasses email confirmation by design (see "Buyers create their own account"). Supabase email confirmation may stay on; the `/api/digital/auth/signup` endpoint creates the account already confirmed via the service role. No MFA is required for buyers.

---

## Demo mode (no keys)

Data lives in `localStorage` under `morionmarket_v4`. The market starts empty, with no sample store and no sample account.

- Sign in with the owner email `lemuelbenjamin.malate@gmail.com` and any password to open the admin dashboard.
- A buyer can create an account, send a store request, and the admin approves it. The new store then belongs to that email.

This is for preview only, not for real use.

---

## Photos

Wikimedia Commons, with credits in the footer:

- Moriones of Marinduque — Ranieljosecastaneda (CC BY-SA 4.0)
- Boac Cathedral — Ranieljosecastaneda (CC BY-SA 4.0)
- Poctoy Pier, Torrijos — Albert777MAX (CC0)
- Mount Malindig — Lovebus (CC BY 3.0)
- Marinduque coast — P199 (CC BY-SA 3.0)
- Tricycle in Boac — Totoyba2 (CC BY-SA 3.0)

---

Built for Marinduque. Mabuhay ang merkado. 🎭
