# SME Order Desk — MVPs #1, #2 & #3: WhatsApp Orders, Bookkeeping & MoMo Reconciliation

A mobile-first, low-data web app that turns messy WhatsApp orders into structured,
paid-tracked sales records, daily cashbook bookkeeping, customer credit ledgers, and
anti-fraud MTN MoMo / Orange Money payment reconciliation for small shops in Cameroon
and West/Central Africa.

> Part of a series of MVPs tackling the most recurring problems African SMEs face.
> **Latest increment (#3): Fake / Late MoMo Payment Reconciliation** — see [Roadmap](#roadmap) for what comes next.

---

## Problems Solved

A neighbourhood shop in Douala or Yaoundé runs on WhatsApp, Mobile Money, and paper notebooks:

- **#1 WhatsApp order chaos** — Orders arrive as free-text chat threads and get lost or double-logged.
- **#2 Manual bookkeeping & credit ledgers** — Daily expenses (stock purchases, moto-taxi delivery, MoMo fees, ENEO/rent) live in memory or torn notebooks; credit sold on trust has no due dates, aging report, or polite WhatsApp follow-up.
- **#3 Fake / late MoMo payment reconciliation** — Customers send reused/edited payment screenshots, pending carrier notices that never settle, or transfers from a different phone number, while shopkeepers lose track of which `MP...`/`OM...` reference paid which order.

**SME Order Desk** solves all three in one lightweight, FCFA-native app.

## What this MVP does

### Increment #1 — WhatsApp-first Order & Sales Logging
- **Paste-and-parse WhatsApp orders.** A rule-based parser (no external AI, works offline,
  supports French number words like *deux*) turns a chat log into editable order lines matched
  against your product catalogue.
- **FCFA-native money.** All amounts are integer FCFA (`XAF`/`XOF` — no float rounding bugs).
- **Mobile Money aware payments.** Every payment carries provider (`mtn_momo`, `orange_money`, `cash`,
  `bank_transfer`), MoMo reference, payer number, raw SMS text, and `pending`/`confirmed`/`failed`/`reversed`/`flagged` status.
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

### Increment #3 — Fake / Late MoMo Payment Reconciliation (`/reconcile`)
- **Batch MTN MoMo & Orange Money SMS analyzer.** Paste one or multiple carrier SMS messages (separated by blank lines) to extract provider (`mtn_momo` / `orange_money`), direction (`incoming`, `pending_notice`, `failed_notice`, `outgoing`), FCFA amount, normalized reference (`MP...` / `OM...`), sender phone/name, and carrier balance.
- **Fake / reused screenshot & duplicate reference guard.** Detects duplicate references both within the pasted batch and against already-confirmed payments in Postgres (enforced by a unique partial index on `(owner_id, provider, normalized_reference) where status = 'confirmed'`), plus missing-reference and failed-SMS detection.
- **Pending-vs-confirmed reconciliation.** Automatically matches incoming confirmation SMS against existing `pending` payments (`confirms_pending_payment`) and flags late pending payments (`> 2h` old) on both `/` (dashboard) and `/reconcile` before goods are dispatched.
- **Sender phone & amount mismatch alerts.** Cross-checks the SMS payer number and amount against the customer's registered `momo_number` and order balance via the `momo_reconciliation_alerts` view.
- **MoMo SMS Inbox (`momo_sms_inbox`).** Archive raw carrier SMS messages with anomaly flags (`duplicate_confirmed_ref`, `sender_mismatch`, `pending_notice_only`, `failed_notice`, etc.) and reconcile or ignore in one tap.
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
| `payments` | MoMo/cash payments: provider, `momo_reference`, generated `normalized_reference`, `sender_name`, `momo_number`, `status` (`pending`/`confirmed`/`failed`/`reversed`/`flagged`), `raw_sms`, `reconciliation_notes`, `verified_at`. |
| `momo_sms_inbox` | Archived raw MTN/Orange SMS log with parsed direction, reference, sender, anomaly flags, and match status. |
| `credit_ledger` | Per-customer `debit`/`credit` entries with `balance_after_fcfa`, `due_date`, `payment_method`, `reference`. |
| `cashbook_entries` | Daily cashbook (`in`/`out`), category, payment method, counterparty, auto-linked `payment_id` / `credit_ledger_id`. |
| `customer_credit_aging` (view) | `security_invoker` view computing FIFO aging buckets (`0–7`, `8–30`, `30+` days) and overdue amounts. |
| `momo_reconciliation_alerts` (view) | `security_invoker` view surfacing late pending payments (`> 2h`), duplicate references, sender mismatches, missing references, overpayments, and `flagged` transactions. |

### Triggers & Security

- `orders_totals`, `order_items_recalc`, `payments_recalc` keep order totals and paid balances exact.
- `payments_stamp_verified` stamps `verified_at` automatically when a payment becomes `confirmed`.
- `payments_owner_provider_norm_ref_confirmed_uidx` prevents confirming the same MoMo transaction reference twice per owner/provider.
- `credit_ledger_balance` stamps `balance_after_fcfa` per customer.
- `payments_sync_cashbook` and `credit_repayment_sync_cashbook` mirror confirmed inflows into `cashbook_entries`.
- RLS is enabled on every table (`owner_id = auth.uid()` / `businesses.id = auth.uid()`), views use `security_invoker = true`, trigger functions pin `search_path = public`, and internal `SECURITY DEFINER` helper functions are revoked from `anon`/`authenticated` RPC exposure.

## Quickstart

### 1. Create / link the Supabase project

Either reuse the project this app was validated against (ref `hqualyghmjmqqhvtbhpf`, region `eu-west-3`),
or create a fresh Supabase project and run the migrations in order in the **SQL Editor**:

1. `supabase/migrations/0001_init_order_desk_schema.sql`
2. `supabase/migrations/0002_bookkeeping_and_credit_ledgers.sql`
3. `supabase/migrations/0003_security_hardening_and_credit_triggers.sql`
4. `supabase/migrations/0004_momo_reconciliation_and_fraud_alerts.sql`
5. `supabase/seed.sql` *(optional demo data)*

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

Create an account on `/login`, click **"Importer des données de démonstration"** on the dashboard, configure your shop's MTN MoMo / Orange Money numbers under **Boutique** (`/settings`), and open **MoMo** (`/reconcile`) to test SMS batch verification and late-pending alerts.

## Roadmap (next increments)

Each MVP is validated and pushed to GitHub before starting the next increment.

1. ✅ **WhatsApp-first order & sales logging** — shipped.
2. ✅ **Manual bookkeeping & credit ledgers** — shipped (`/cashbook`, `/customers`, `/customers/[id]`, `/settings`, FIFO aging, WhatsApp reminders).
3. ✅ **Fake/late MoMo payment reconciliation** — shipped (`/reconcile`, batch MTN/Orange SMS parser, duplicate reference guard, sender mismatch & late-pending alerts, `momo_sms_inbox`).
4. ⏭️ **Opaque delivery tracking** — rider assignment, per-stop status, customer-facing tracking link.
5. **Memory-based inventory** — stock movements, low-stock alerts, restock suggestions.

## License

MIT.
