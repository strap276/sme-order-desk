-- =============================================================================
-- SME Order Desk — MVP #3 schema
-- Fake / late Mobile Money (MTN MoMo & Orange Money) payment reconciliation:
--   * Normalized references, sender name/phone tracking, SMS inbox,
--     duplicate reference guard, mismatch & late-pending anomaly flags,
--     and reconciliation view for the shopkeeper's daily MoMo check.
-- Money remains INTEGER FCFA (XAF/XOF).
-- =============================================================================

-- ---------- 1. Enhance payments with normalized ref, sender name & verification metadata ----------
alter table public.payments
  add column if not exists normalized_reference text
    generated always as (nullif(upper(regexp_replace(coalesce(momo_reference, ''), '[^A-Za-z0-9]', '', 'g')), '')) stored,
  add column if not exists sender_name text,
  add column if not exists sms_received_at timestamptz,
  add column if not exists reconciliation_notes text,
  add column if not exists verified_at timestamptz;

-- Allow 'flagged' status for suspected fake/duplicate/tampered SMS receipts while keeping existing statuses
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments
  add constraint payments_status_check
  check (status in ('pending','confirmed','failed','reversed','flagged'));

-- Prevent the same MoMo transaction reference from being confirmed twice for the same owner & provider
create unique index if not exists payments_owner_provider_norm_ref_confirmed_uidx
  on public.payments (owner_id, provider, normalized_reference)
  where normalized_reference is not null and status = 'confirmed';

create index if not exists payments_owner_status_paid_idx
  on public.payments (owner_id, status, paid_at desc);

create index if not exists payments_owner_norm_ref_idx
  on public.payments (owner_id, normalized_reference)
  where normalized_reference is not null;

-- ---------- 2. MoMo SMS Inbox (batch paste / log of carrier SMS before & after matching) ----------
create table if not exists public.momo_sms_inbox (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.businesses(id) on delete cascade,
  raw_sms text not null,
  provider text not null default 'other'
    check (provider in ('mtn_momo','orange_money','other')),
  sms_direction text not null default 'incoming'
    check (sms_direction in ('incoming','pending_notice','failed_notice','outgoing','unknown')),
  amount_fcfa integer check (amount_fcfa is null or amount_fcfa >= 0),
  momo_reference text,
  normalized_reference text
    generated always as (nullif(upper(regexp_replace(coalesce(momo_reference, ''), '[^A-Za-z0-9]', '', 'g')), '')) stored,
  sender_name text,
  sender_phone text,
  carrier_balance_fcfa integer,
  sms_timestamp timestamptz,
  match_status text not null default 'unmatched'
    check (match_status in ('unmatched','matched','duplicate','suspicious','ignored')),
  anomaly_flags text[] not null default '{}',
  matched_payment_id uuid references public.payments(id) on delete set null,
  matched_order_id uuid references public.orders(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists momo_sms_inbox_owner_status_idx
  on public.momo_sms_inbox (owner_id, match_status, created_at desc);

create index if not exists momo_sms_inbox_owner_norm_ref_idx
  on public.momo_sms_inbox (owner_id, normalized_reference)
  where normalized_reference is not null;

alter table public.momo_sms_inbox enable row level security;

drop policy if exists momo_sms_inbox_owner_all on public.momo_sms_inbox;
create policy momo_sms_inbox_owner_all on public.momo_sms_inbox
  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ---------- 3. Keep verified_at stamped automatically when status becomes 'confirmed' ----------
create or replace function public.trg_payments_stamp_verified()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'confirmed' and new.verified_at is null then
    new.verified_at := now();
  end if;
  return new;
end; $$;

drop trigger if exists payments_stamp_verified on public.payments;
create trigger payments_stamp_verified
before insert or update on public.payments
for each row execute function public.trg_payments_stamp_verified();

-- ---------- 4. View: MoMo Reconciliation Alerts (late pending, duplicate refs, sender/amount mismatches) ----------
create or replace view public.momo_reconciliation_alerts
with (security_invoker = true) as
with ref_counts as (
  select
    owner_id,
    normalized_reference,
    count(*)::integer as ref_occurrences,
    count(*) filter (where status = 'confirmed')::integer as confirmed_occurrences
  from public.payments
  where normalized_reference is not null
  group by owner_id, normalized_reference
)
select
  p.id as payment_id,
  p.owner_id,
  p.order_id,
  o.order_code,
  o.total_fcfa as order_total_fcfa,
  o.balance_fcfa as order_balance_fcfa,
  o.status as order_status,
  p.customer_id,
  c.name as customer_name,
  c.phone as customer_phone,
  c.momo_number as customer_momo_number,
  c.momo_provider as customer_momo_provider,
  p.amount_fcfa,
  p.provider,
  p.momo_reference,
  p.normalized_reference,
  p.momo_number,
  p.sender_name,
  p.status,
  p.raw_sms,
  p.reconciliation_notes,
  p.paid_at,
  p.verified_at,
  round(extract(epoch from (now() - p.paid_at)) / 3600.0, 1)::numeric as age_hours,
  (p.status = 'pending' and p.paid_at < now() - interval '2 hours') as is_late_pending,
  (coalesce(rc.ref_occurrences, 0) > 1) as is_duplicate_ref,
  coalesce(rc.ref_occurrences, 0) as ref_occurrences,
  (
    p.momo_number is not null
    and c.momo_number is not null
    and regexp_replace(p.momo_number, '[^0-9]', '', 'g') <> ''
    and regexp_replace(c.momo_number, '[^0-9]', '', 'g') <> ''
    and right(regexp_replace(p.momo_number, '[^0-9]', '', 'g'), 9)
      <> right(regexp_replace(c.momo_number, '[^0-9]', '', 'g'), 9)
  ) as is_sender_mismatch,
  (
    p.provider in ('mtn_momo','orange_money')
    and (p.momo_reference is null or btrim(p.momo_reference) = '')
  ) as is_missing_ref,
  (
    p.status in ('pending','flagged')
    and o.id is not null
    and p.amount_fcfa > o.total_fcfa
  ) as is_overpayment,
  (p.status = 'flagged') as is_flagged
from public.payments p
left join public.orders o on o.id = p.order_id
left join public.customers c on c.id = p.customer_id
left join ref_counts rc
  on rc.owner_id = p.owner_id
  and rc.normalized_reference = p.normalized_reference
where p.provider in ('mtn_momo','orange_money','other');

revoke execute on function public.trg_payments_stamp_verified() from public, anon, authenticated;
