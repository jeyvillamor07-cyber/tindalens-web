# TindaLens AI — Web Inventory System

The store's inventory lives on the web. The TindaLens phone app is the scanner
(barcode, receipt and shelf photos with AI) and, in Phase 2, writes to this same inventory.

```
Web inventory (this folder, hosted on GitHub Pages) ─┐
                                                     ├─▶ Firebase: Authentication (login) + Cloud Firestore (data)
TindaLens phone app (scanner, Phase 2) ──────────────┘
GitHub: source code + free web link
```

## Features

| Page | Who | What it does |
| --- | --- | --- |
| Dashboard | Everyone | Products, low, out, stock value, sold today / 7 days, 14-day chart, "Do I need to restock?", expiring batches |
| Products | Everyone (edit: owner/manager) | Search by name or barcode (USB barcode scanners work), category and Low/Out filters, add, edit, archive, CSV |
| Stock in | Everyone | One delivery with many items: supplier, receipt no., date, quantity, unit cost, optional expiry; weighted-average cost |
| Stock out & count | Everyone | Sold, Damaged, Expired, Used/other (reason required); count correction to the real number |
| Smart Restock | Everyone | What to buy, how many and the cost within a budget; "I bought these → Stock in" |
| Expiring soon | Everyone | Batches by expiry date; remove an expired batch from stock |
| Stock history | Everyone | Every change with before → after, who, note; date range; CSV |
| Reports | Owner, manager | Units sold, sales, gross profit, purchases, damaged/expired, best sellers, not sold; print, CSV |
| Suppliers, Categories | Owner, manager | Add, edit, hide |
| Users, Store settings | Owner | Add managers and staff, change roles, deactivate; store name |

Rules that always hold: stock never goes below zero; a stock in saves once even if
clicked twice; every change is written to the history in the same transaction; staff
cannot change prices (enforced by `firestore.rules`, not only by the page).

## Set-up (one time, about 20 minutes)

### A. Firebase (the database and the login)

1. Open https://console.firebase.google.com and choose your TindaLens project (or **Add project**).
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save.**
3. **Build → Firestore Database → Create database** → location **asia-southeast1 (Singapore)** →
   **Start in production mode** → Create.
4. Firestore Database → **Rules** tab → delete everything → paste all of `firestore.rules` → **Publish**.
5. **Project settings** (gear icon) → General → **Your apps** → **Add app → Web (`</>`)** →
   nickname `TindaLens web` → **Register app**. Copy `apiKey`, `authDomain` and `projectId`
   into `config.js` and save.

### B. Try it on your laptop

6. Open this folder in **VS Code** → install the extension **Live Server** → right-click
   `index.html` → **Open with Live Server**. (Or in PowerShell in this folder: `npx serve .`)
   A page that is double-clicked (file://) will not work: it must be served.
7. Choose **Create a store**, type the store name, your name, email and password. You are the Owner.

### C. Put it online with GitHub Pages (a link for your teacher)

8. On https://github.com → **New repository** → name `tindalens-web` → **Public** → Create.
9. In the new repository: **Add file → Upload files** → drag every file and the `tests` folder
   from this folder → **Commit changes**.
10. Repository **Settings → Pages** → Source: **Deploy from a branch** → Branch: **main**,
    folder **/ (root)** → **Save**. After about a minute the link appears:
    `https://YOUR-USERNAME.github.io/tindalens-web/`
11. Back in Firebase: **Authentication → Settings → Authorized domains → Add domain** →
    `YOUR-USERNAME.github.io` → Add. (Without this, sign-in on the GitHub link is refused.)

To update the site later: upload the changed files again to the repository; Pages redeploys by itself.

## Tests

`node tests/logic.test.mjs` checks the business rules (money, weighted cost, first-expiry-first-out,
sales per day, Smart Restock with a budget, reports, product validation).

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `style.css` | Layout and design |
| `app.js` | Pages, forms and navigation |
| `db.js` | Every Firestore read and write (transactions for stock) |
| `logic.js` | Business rules without Firebase (tested) |
| `firebase.js` | Loads Firebase from Google's CDN |
| `config.js` | Your Firebase project values |
| `firestore.rules` | Security: each store sees only its own data; roles |

## Data model (Cloud Firestore)

| Collection | One document is |
| --- | --- |
| `users/{uid}` | Which store a login belongs to |
| `stores/{storeId}` | The store (name, owner) |
| `stores/{id}/members/{uid}` | A user of the store: name, email, role, active |
| `stores/{id}/products/{id}` | name, barcode, category, supplier, priceCents, costCents, stock, minStock, targetStock, active |
| `stores/{id}/movements/{id}` | One stock change: product, type, qty (+/−), before, after, cost, price, note, who, when |
| `stores/{id}/purchases/{id}` | One stock in: supplier, receipt no., lines, total |
| `stores/{id}/lots/{id}` | A batch with an expiry date and the quantity left |
| `stores/{id}/suppliers/{id}`, `categories/{id}` | Lists used by the products |

Money is stored in centavos (whole numbers) so totals never have rounding errors.
