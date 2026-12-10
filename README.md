# 🎭 MorionMarket

A low-budget marketplace for **Marinduque**. Six towns, local stalls, home cooks, bakeries, hardware shops and services.

- Buyers join free and save their favorite suki.
- Sellers go online for **₱99 a month**.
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
| `admin.js` | Hidden admin dashboard |
| `config.js` | **Put your Supabase URL and anon key here** |
| `db.js` | Supabase adapter: auth, load, save, photo upload |
| `supabase/schema.sql` | Tables, indexes, row level security, photo bucket |
| `supabase/seed.sql` | Sample Marinduque content |
| Photos | Loaded from Wikimedia Commons by URL (see credits at the end) |

---

## Run it now

Open the folder with any static server:

```bash
python3 -m http.server 3001
```

Then open `http://localhost:3001`.

With no Supabase keys, the site runs in **local demo mode**: data is saved in your browser only.

---

## Connect Supabase (about 5 minutes)

1. **Create a project** at [supabase.com](https://supabase.com). Choose the nearest region (Singapore works well for PH).
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, then press **Run**.
3. Open a second query, paste all of `supabase/seed.sql`, then press **Run**. The market is now filled.
4. Go to **Authentication → Users → Add user**. Use:
   - email: `lemuelbenjamin.malate@gmail.com`
   - password: a strong password you keep
   - tick **Auto confirm user**
   This account is the owner. Admin rights are linked to this email only.
5. Go to **Project Settings → API**. Copy:
   - **Project URL**
   - **anon public key**
6. Open `config.js` and paste both values:

```js
window.MM_CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-KEY'
};
```

7. Reload the site. You will see "Connected to the live database."
8. Sign in with the owner email. The admin dashboard opens by itself.

### Seller, rider and driver accounts

Buyers create their own account on the site. After a buyer signs up:

- **Seller:** they send a store request. Approve it in the admin dashboard. The store is created with their email as owner, so they get the seller portal and can edit the store.
- **Rider / Sakay driver:** they apply from the rider or Sakay page. Approve the application in the admin **Requests** tab.

### Photos

The `store-photos` bucket is created by `schema.sql` and is public for reading. Only the owner email can upload. `db.js` has `MMDB.uploadPhoto(file)` if you add an upload button later.

---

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

Any static host works. No build step.

**Netlify / Vercel:** drag the folder into the dashboard, or connect the GitHub repo and set no build command, publish directory `/`.

**GitHub Pages:** Settings → Pages → Source: `Deploy from a branch`, branch `main`, folder `/ (root)`.

`config.js` holds only the **anon** key, which is safe to publish. Never put the **service role** key in this repo.

---

## Security notes

- Passwords are handled by Supabase Auth. The site never stores them.
- Row Level Security is on for every table. Admin-only writes are checked in the database.
- Guests may send a store request, a delivery request and a ride request. They cannot read other buyers' orders.
- Delete the sample rows from the admin dashboard or with SQL when the real sellers join.
- If email confirmation is on, new buyers must confirm their email before the first sign-in. You can turn it off in **Authentication → Providers → Email**.

---

## Demo mode (no keys)

Data lives in `localStorage` under `morionmarket_v3`. Demo sign-in passwords are `demo1234` for the sample seller, rider and driver accounts. This is for preview only, not for real use.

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
