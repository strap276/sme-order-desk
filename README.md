# SME Order Desk — MVPs #1 & #2: WhatsApp Order Logging, Bookkeeping & Credit Ledgers

A mobile-first, low-data web app that turns messy WhatsApp orders into structured,
paid-tracked sales records, daily cashbook bookkeeping, and customer credit ledgers
for small shops in Cameroon and West/Central Africa.

> Part of a series of MVPs tackling the most recurring problems African SMEs face.
> **Latest increment (#2): Manual Bookkeeping & Credit Ledgers** — see [Roadmap](#roadmap) for what comes next.

---

## Problems Solved

A neighbourhood shop in Douala or Yaoundé runs on WhatsApp and paper notebooks:

- **#1 WhatsApp order chaos** — Orders arrive as free-text chat threads and get lost or double-logged.
- **#2 Manual bookkeeping & credit ledgers** — Daily expenses (stock purchases, moto-taxi delivery, MoMo fees, ENEO/rent) live in memory or torn notebooks; credit sold on trust has no due dates, aging report, or polite WhatsApp follow-up.

**SME Order Desk** solves both in one lightweight, FCFA-native app.

## What this MVP does

### Increment #1 — WhatsApp-first Order & Sales Logging
- **Paste-and-parse WhatsApp orders.** A rule-based parser (no external AI, works offline,
  supports French number words like *deux*) turns a chat log into editable order lines matched
  against your product catalogue.
- **FCFA-native money.** All amounts are integer FCFA (`XAF`/`XOF` — no float rounding bugs).
- **Mobile Money aware payments.** Every payment carries provider (`mtn_momo`, `orange_money`, `cash`,
  `bank_transfer`), MoMo reference, payer number, raw SMS text, and `pending`/`confirmed`/`failed`/`reversed` status.
- **Order totals that can't drift.** Postgres triggers recompute subtotal, total, amount paid,
  balance and payment status whenever items or payments change.
- **Order detail & status workflow.** Every order opens on `/orders/[id]` with line items, status flow
  (`nouvelle` → `confirmée` → … → `livrée`), payment actions, and one-tap WhatsApp confirmation.

### Increment #2 — Manual Bookkeeping & Credit Ledgers
- **Daily Cashbook & Expenses (`/cashbook`).** Record cash-in and expense outflows (stock purchases,
  transport/moto-taxi, MoMo withdrawal fees, rent/water/ENEO, salaries, owner draw) across Espèces,
  MTN MoMo, and Orange Money, with date-range filters and channel breakdown.
- **Automatic cashbook sync.** Postgres triggers automatically mirror `confirmed` order payments and
  `credit_ledger` repayments into `cashbook_entries` without double entry.
- **Customer Credit Aging & Balances (`/customers`).** FIFO aging buckets (`0–7j`, `8–30j`, `+30j`),
  overdue totals, credit-limit warnings (also shown live in `/orders/new`), and one-click repayment logging.
- **Per-Customer Statement (`/customers/[id]`).** Running credit ledger statement, configurable credit limit,
  due dates, manual credit/repayment entry, and printable statement (`Imprimer / PDF`).
- **WhatsApp Debt Reminders.** One-tap `wa.me` deep link and copy-ready French reminder containing the
  total balance, overdue amount, and your MTN MoMo / Orange Money numbers from `/settings`.
- **Low-data by design.** Server-rendered pages, zero web fonts, zero heavy UI libraries; works cleanly on 2G/3G.

## Stack

- **Next.js 14.2 (App Router)** — Server Components + Server Actions, TypeScript.
- **Supabase** — Postgres, Row Level Security, email/password auth (`@supabase/ssr`, `@supabase/supabase-js`).
- Plain CSS (mobile-first + `@media print`), zero UI dependencies.

### Requirements

- **Node.js 22 LTS** recommended (Next.js 14 supports ≥18.17; `@supabase/supabase-js` targets Node ≥22).
- A Supabase project (free tier works).

## Data model

| Table / View | Purpose |
|---|---|
| `businesses` | One row per shop owner (`id = auth.uid()`), shop name, WhatsApp & MoMo numbers. |
| `customers` | Buyers, preferred MoMo provider/number, zone, `credit_limit_fcfa`, `last_reminded_at`. |
| `products` | Catalogue (name, sku, unit, `unit_price_fcfa`, `stock_qty`). |
| `orders` | Channel, status, FCFA totals, `amount_paid_fcfa`, generated `balance_fcfa`, `raw_message`. |
| `order_items` | Line items with `qty`, `unit_price_fcfa`, generated `line_total_fcfa`. |
| `payments` | MoMo/cash payments: provider, `momo_reference`, `momo_number`, `status`, `raw_sms`. |
| `credit_ledger` | Per-customer `debit`/`credit` entries with `balance_after_fcfa`, `due_date`, `payment_method`, `reference`. |
| `cashbook_entries` | Daily cashbook (`in`/`out`), category, payment method, counterparty, auto-linked `payment_id` / `credit_ledger_id`. |
| `customer_credit_aging` (view) | `security_invoker` view computing FIFO aging buckets (`0–7`, `8–30`, `30+` days) and overdue amounts. |

### Triggers & Security

- `orders_totals`, `order_items_recalc`, `payments_recalc` keep order totals and paid balances exact.
- `credit_ledger_balance` stamps `balance_after_fcfa` per customer.
- `payments_sync_cashbook` and `credit_repayment_sync_cashbook` mirror confirmed inflows into `cashbook_entries`.
- RLS is enabled on every table (`owner_id = auth.uid()` / `businesses.id = auth.uid()`), trigger functions pin `search_path = public`, and internal `SECURITY DEFINER` helper functions are revoked from `anon`/`authenticated` RPC exposure.

## Quickstart

### 1. Create / link the Supabase project

Either reuse the project this app was validated against (ref `hqualyghmjmqqhvtbhpf`, region `eu-west-3`),
or create a fresh Supabase project and run the migrations in order in the **SQL Editor**:

1. `supabase/migrations/0001_init_order_desk_schema.sql`
2. `supabase/migrations/0002_bookkeeping_and_credit_ledgers.sql`
3. `supabase/migrations/0003_security_hardening_and_credit_triggers.sql`
4. `supabase/seed.sql` *(optional demo data)*

Or via Supabase CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
psql "$SUPABASE_DB_URL" -f supabase/seed.sql
```

### 2. Configure environment variables

Supabase Dashboard → **Project Settings → API** → copy the **Project URL** and **anon public** key:

```bash
cp .env.example .env.local
```

```dotenv
NEXT_PUBLIC_SUPABASE_URL="https://<your-project-ref>.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="<your-anon-key>"
```

### 3. Auth setting for local dev

Dashboard → **Authentication → Providers → Email**: turn **"Confirm email" OFF** for instant local sign-up.

### 4. Run & verify

```bash
npm install
npm run lint
npm run typecheck
npm run build
npm run dev        # http://localhost:3000
```

Create an account on `/login`, click **"Importer des données de démonstration"** on the dashboard, and configure your shop's MTN MoMo / Orange Money numbers under **Boutique** (`/settings`).

## Roadmap (next increments)

Each MVP is validated and pushed to GitHub before starting the next increment.

1. ✅ **WhatsApp-first order & sales logging** — shipped.
2. ✅ **Manual bookkeeping & credit ledgers** — shipped (`/cashbook`, `/customers`, `/customers/[id]`, `/settings`, FIFO aging, WhatsApp reminders).
3. ⏭️ **Fake/late MoMo payment reconciliation** — bulk MTN/Orange SMS import, duplicate reference & sender mismatch detection, pending-vs-confirmed alerts.
4. **Opaque delivery tracking** — rider assignment, per-stop status, customer-facing tracking link.
5. **Memory-based inventory** — stock movements, low-stock alerts, restock suggestions.

## License

MIT.
