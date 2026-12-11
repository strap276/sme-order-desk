-- =============================================================================
-- SME Order Desk — MVP #2 schema
-- Manual bookkeeping (daily cashbook & expenses) & credit ledgers (statements,
-- aging buckets, due dates, credit limits, WhatsApp reminder log).
-- Money remains INTEGER FCFA (XAF/XOF).
-- =============================================================================

-- ---------- 1. Customer credit limit & reminder tracking ----------
alter table public.customers
  add column if not exists credit_limit_fcfa integer not null default 0 check (credit_limit_fcfa >= 0),
  add column if not exists last_reminded_at timestamptz;

-- ---------- 2. Credit ledger enhancements (due dates, payment channel, category) ----------
alter table public.credit_ledger
  add column if not exists due_date date,
  add column if not exists payment_method text
    check (payment_method in ('mtn_momo','orange_money','cash','bank_transfer','credit_sale','adjustment','other')),
  add column if not exists reference text;

-- Backfill due_date (+14 days from created_at) and payment_method on existing entries where null
update public.credit_ledger
set due_date = (created_at::date + 14)
where entry_type = 'debit' and due_date is null;

update public.credit_ledger
set payment_method = case
  when entry_type = 'debit' then 'credit_sale'
  when note ilike '%orange%' then 'orange_money'
  when note ilike '%mtn%' or note ilike '%momo%' then 'mtn_momo'
  when note ilike '%esp%' or note ilike '%cash%' then 'cash'
  else 'other'
end
where payment_method is null;

create index if not exists credit_ledger_due_idx
  on public.credit_ledger (owner_id, customer_id, due_date)
  where entry_type = 'debit';

-- ---------- 3. Cashbook entries (manual daily bookkeeping: cash-in / expenses) ----------
create table if not exists public.cashbook_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.businesses(id) on delete cascade,
  entry_date date not null default current_date,
  direction text not null check (direction in ('in','out')),
  category text not null default 'other'
    check (category in (
      'sale_cash',
      'sale_momo',
      'credit_repayment',
      'stock_purchase',
      'transport_delivery',
      'momo_fees',
      'rent_utilities',
      'salary_allowance',
      'owner_draw',
      'other'
    )),
  payment_method text not null default 'cash'
    check (payment_method in ('cash','mtn_momo','orange_money','bank_transfer','other')),
  amount_fcfa integer not null check (amount_fcfa > 0),
  reference text,
  counterparty text,
  note text,
  order_id uuid references public.orders(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  credit_ledger_id uuid references public.credit_ledger(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cashbook_owner_date_idx
  on public.cashbook_entries (owner_id, entry_date desc, created_at desc);

create unique index if not exists cashbook_payment_uidx
  on public.cashbook_entries (payment_id)
  where payment_id is not null;

create unique index if not exists cashbook_credit_ledger_uidx
  on public.cashbook_entries (credit_ledger_id)
  where credit_ledger_id is not null;

alter table public.cashbook_entries enable row level security;

drop policy if exists cashbook_entries_owner_all on public.cashbook_entries;
create policy cashbook_entries_owner_all on public.cashbook_entries
  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ---------- 4. Keep cashbook synced automatically with confirmed payments & credit repayments ----------
create or replace function public.trg_payments_sync_cashbook()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_customer_name text;
  v_order_code text;
begin
  if (tg_op = 'DELETE') then
    delete from public.cashbook_entries where payment_id = old.id;
    return old;
  end if;

  if new.status = 'confirmed' then
    select name into v_customer_name from public.customers where id = new.customer_id;
    select order_code into v_order_code from public.orders where id = new.order_id;

    insert into public.cashbook_entries (
      owner_id, entry_date, direction, category, payment_method,
      amount_fcfa, reference, counterparty, note,
      order_id, customer_id, payment_id
    )
    values (
      new.owner_id,
      coalesce(new.paid_at::date, current_date),
      'in',
      case when new.provider = 'cash' then 'sale_cash' else 'sale_momo' end,
      case
        when new.provider in ('cash','mtn_momo','orange_money','bank_transfer') then new.provider
        else 'other'
      end,
      new.amount_fcfa,
      new.momo_reference,
      v_customer_name,
      coalesce('Encaissement ' || v_order_code, 'Encaissement commande'),
      new.order_id,
      new.customer_id,
      new.id
    )
    on conflict (payment_id) where payment_id is not null do update
    set entry_date = excluded.entry_date,
        category = excluded.category,
        payment_method = excluded.payment_method,
        amount_fcfa = excluded.amount_fcfa,
        reference = excluded.reference,
        counterparty = excluded.counterparty,
        note = excluded.note,
        updated_at = now();
  else
    delete from public.cashbook_entries where payment_id = new.id;
  end if;

  return new;
end; $$;

drop trigger if exists payments_sync_cashbook on public.payments;
create trigger payments_sync_cashbook
after insert or update or delete on public.payments
for each row execute function public.trg_payments_sync_cashbook();

-- Backfill confirmed payments into cashbook_entries
insert into public.cashbook_entries (
  owner_id, entry_date, direction, category, payment_method,
  amount_fcfa, reference, counterparty, note,
  order_id, customer_id, payment_id
)
select
  p.owner_id,
  coalesce(p.paid_at::date, current_date),
  'in',
  case when p.provider = 'cash' then 'sale_cash' else 'sale_momo' end,
  case
    when p.provider in ('cash','mtn_momo','orange_money','bank_transfer') then p.provider
    else 'other'
  end,
  p.amount_fcfa,
  p.momo_reference,
  c.name,
  coalesce('Encaissement ' || o.order_code, 'Encaissement commande'),
  p.order_id,
  p.customer_id,
  p.id
from public.payments p
left join public.customers c on c.id = p.customer_id
left join public.orders o on o.id = p.order_id
where p.status = 'confirmed'
on conflict (payment_id) where payment_id is not null do nothing;

-- Sync standalone credit repayments (credit_ledger 'credit' rows) into cashbook
create or replace function public.trg_credit_repayment_sync_cashbook()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_customer_name text;
begin
  if (tg_op = 'DELETE') then
    delete from public.cashbook_entries where credit_ledger_id = old.id;
    return old;
  end if;

  if new.entry_type = 'credit' then
    select name into v_customer_name from public.customers where id = new.customer_id;

    insert into public.cashbook_entries (
      owner_id, entry_date, direction, category, payment_method,
      amount_fcfa, reference, counterparty, note,
      order_id, customer_id, credit_ledger_id
    )
    values (
      new.owner_id,
      coalesce(new.created_at::date, current_date),
      'in',
      'credit_repayment',
      case
        when new.payment_method in ('cash','mtn_momo','orange_money','bank_transfer') then new.payment_method
        else 'cash'
      end,
      new.amount_fcfa,
      new.reference,
      v_customer_name,
      coalesce(new.note, 'Remboursement crédit'),
      new.order_id,
      new.customer_id,
      new.id
    )
    on conflict (credit_ledger_id) where credit_ledger_id is not null do update
    set entry_date = excluded.entry_date,
        payment_method = excluded.payment_method,
        amount_fcfa = excluded.amount_fcfa,
        reference = excluded.reference,
        counterparty = excluded.counterparty,
        note = excluded.note,
        updated_at = now();
  end if;

  return new;
end; $$;

drop trigger if exists credit_repayment_sync_cashbook on public.credit_ledger;
create trigger credit_repayment_sync_cashbook
after insert or update or delete on public.credit_ledger
for each row execute function public.trg_credit_repayment_sync_cashbook();

-- ---------- 5. Recompute running balance reliably on insert/delete/update ----------
create or replace function public.recalc_customer_credit_balances(p_customer_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_running integer := 0;
  r record;
begin
  for r in
    select id, entry_type, amount_fcfa
    from public.credit_ledger
    where customer_id = p_customer_id
    order by created_at asc, id asc
  loop
    v_running := v_running + case when r.entry_type = 'debit' then r.amount_fcfa else -r.amount_fcfa end;
    update public.credit_ledger
    set balance_after_fcfa = v_running
    where id = r.id and balance_after_fcfa is distinct from v_running;
  end loop;
end; $$;

-- ---------- 6. View: Customer Credit Summary + FIFO Aging Buckets ----------
create or replace view public.customer_credit_aging
with (security_invoker = true) as
with totals as (
  select
    c.id as customer_id,
    c.owner_id,
    c.name,
    c.phone,
    c.whatsapp_handle,
    c.momo_provider,
    c.momo_number,
    c.zone,
    c.credit_limit_fcfa,
    c.last_reminded_at,
    coalesce(sum(case when l.entry_type = 'debit' then l.amount_fcfa else 0 end), 0)::integer as total_debit_fcfa,
    coalesce(sum(case when l.entry_type = 'credit' then l.amount_fcfa else 0 end), 0)::integer as total_credit_fcfa,
    max(l.created_at) as last_activity_at
  from public.customers c
  left join public.credit_ledger l on l.customer_id = c.id
  group by c.id
),
debits_cum as (
  select
    l.customer_id,
    l.amount_fcfa,
    l.created_at,
    coalesce(l.due_date, (l.created_at::date + 14)) as effective_due_date,
    sum(l.amount_fcfa) over (partition by l.customer_id order by l.created_at asc, l.id asc) as cum_debit
  from public.credit_ledger l
  where l.entry_type = 'debit'
),
unpaid_slices as (
  select
    d.customer_id,
    greatest(0, d.amount_fcfa - greatest(0, t.total_credit_fcfa - (d.cum_debit - d.amount_fcfa)))::integer as unpaid_fcfa,
    (current_date - d.created_at::date)::integer as age_days,
    (current_date > d.effective_due_date) as is_overdue
  from debits_cum d
  join totals t on t.customer_id = d.customer_id
)
select
  t.customer_id,
  t.owner_id,
  t.name,
  t.phone,
  t.whatsapp_handle,
  t.momo_provider,
  t.momo_number,
  t.zone,
  t.credit_limit_fcfa,
  t.last_reminded_at,
  t.total_debit_fcfa,
  t.total_credit_fcfa,
  greatest(0, t.total_debit_fcfa - t.total_credit_fcfa)::integer as balance_fcfa,
  coalesce(sum(case when u.age_days between 0 and 7 then u.unpaid_fcfa else 0 end), 0)::integer as bucket_0_7_fcfa,
  coalesce(sum(case when u.age_days between 8 and 30 then u.unpaid_fcfa else 0 end), 0)::integer as bucket_8_30_fcfa,
  coalesce(sum(case when u.age_days > 30 then u.unpaid_fcfa else 0 end), 0)::integer as bucket_30_plus_fcfa,
  coalesce(sum(case when u.is_overdue then u.unpaid_fcfa else 0 end), 0)::integer as overdue_fcfa,
  coalesce(max(case when u.unpaid_fcfa > 0 then u.age_days else 0 end), 0)::integer as oldest_unpaid_days,
  t.last_activity_at
from totals t
left join unpaid_slices u on u.customer_id = t.customer_id
group by
  t.customer_id, t.owner_id, t.name, t.phone, t.whatsapp_handle,
  t.momo_provider, t.momo_number, t.zone, t.credit_limit_fcfa,
  t.last_reminded_at, t.total_debit_fcfa, t.total_credit_fcfa, t.last_activity_at;
