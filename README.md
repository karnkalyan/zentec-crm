# Zentech CRM

Zentech CRM is a local order and customer management app with a React interface, a Node.js API, and a SQLite database. The dashboard, Orders, Customers, and Excel imports share the same database.

## Run on Windows

Use Node.js 22.13 or later and open PowerShell in the project folder.

```powershell
npm ci
npm run build
npm start
```

Open [http://localhost:4173](http://localhost:4173). The server listens on the local machine. It serves the built React interface and the API from the same URL.

## Deploy on a VPS with Docker

Copy `.env.example` to `.env` (set a strong `JWT_SECRET` for production) and start the container with Docker Compose:

```bash
cp .env.example .env
docker compose up -d --build
```

The container builds the React interface, runs the Node.js API on port `4173` (`HOST=0.0.0.0`), persists the SQLite database in the `zentech_data` volume (`/app/data/zentech.sqlite`), and exposes a `/api/health` endpoint for reverse proxies (Nginx/Caddy) and Docker health checks.

An Nginx site config for `crm.evergreenpharma.us` (with `client_max_body_size 15m` for Excel uploads) is included at `deploy/nginx-crm.evergreenpharma.us.conf`.

## Import the workbook

In **Excel imports**, select **crm.xlsx** and choose **Import workbook**. You can also import through PowerShell before starting the app.

```powershell
npm run import:excel -- "$env:USERPROFILE\Downloads\crm-zentech\crm.xlsx"
```

The first row must include **Date** and **Name**. Optional columns include Address, City, State, Postal Code, Phone, Phone 1, Email, Email 1, Customer product, Qty, Tracking, and Age. Dates may be Excel date cells, ISO dates, or U.S. month/day/year text. A workbook with identical contents is imported once. Workbooks with changes are treated as new imports.

The supplied workbook contains 1,305 order records and creates 448 profiles when imported into a fresh database. Each dated worksheet row becomes one order. Rows with matching names and complete addresses share a customer profile. The app preserves each order’s original workbook values under **Original workbook row**.

Twenty-seven values in Customer product contain age information and one contains an email address. The importer recognizes those formats and retains the original values. The quantity column is empty, so the imported records have no recorded product quantities. Fulfillment starts as **Unspecified** because the workbook does not include an order status.

## Daily use

- **Authentication**: Public registration is disabled. On a fresh database (with no orders/customers), a default admin user is seeded (`sujan@zentek.com` / `123456`, configurable via `ADMIN_EMAIL` / `ADMIN_PASSWORD`). Sign in with email and password, then open **Account & security** inside the admin layout to change your password, create team accounts, or reset forgotten passwords. Passwords are hashed with bcrypt and API requests use signed JWT Bearer tokens.
- **Mobile app layout**: On mobile viewports (`<= 850px`), Zentech CRM switches to a dedicated mobile app header (with quick search, theme toggle, and account menu), a fixed bottom tab bar (no hamburger menu), floating creation buttons, and tap-friendly card lists.
- **Orders** supports search, date ranges, status filters, sorting, and pagination. To view one date, set both **From** and **To** to that date.
- **Customers** stores primary and additional phone numbers and email addresses alongside the address and complete order history. Contact fields are optional.
- Use **New order** and **Edit order** to enter product lines, quantities, tracking references, status, and notes. Add a customer from **Customers** before creating their first order.
- Orders support optional totals, a currency, and a payment option. PayPal, Zelle, Venmo, and Card are available by default. Open **Payment methods** to add (or quick-add), rename, and delete options. An option that is used by orders cannot be deleted. You can also use **Add payment option** in the order form.
- Selecting an order opens a full order page (no popup) laid out as a printable document. Choose **Print** to print it or save it as a PDF. On a customer profile, choose **Statement** to open a printable customer statement, optionally limited to a date period.
- Detail pages have their own addresses (for example `#orders/12` or `#customers/4/statement`), so the browser Back button and bookmarks work.
- Payment fields record order information for the CRM. The app stores a customer card reference using the brand and last four digits. Payments are handled outside the CRM.
- Use the theme toggle in the top navigation to switch between light and dark mode. The browser remembers your selection.
- SQLite stores the records in `data/zentech.sqlite`. Keep that file private. For a file backup, stop the app before copying the database.

## Development

With the API running on port 4173, run `npm run dev` in a second terminal to start Vite. Run `npm test` for importer and API tests. The `CRM_DB` environment variable can point to a separate SQLite file.
