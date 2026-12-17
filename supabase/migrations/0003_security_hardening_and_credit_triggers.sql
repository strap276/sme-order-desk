-- Harden trigger function search_path and revoke direct RPC execution of internal helper functions.

alter function public.trg_orders_totals() set search_path = public;
alter function public.trg_order_items_recalc() set search_path = public;
alter function public.trg_payments_recalc() set search_path = public;
alter function public.trg_credit_ledger_balance() set search_path = public;

revoke execute on function public.recalc_order(uuid) from public, anon, authenticated;
revoke execute on function public.recalc_customer_credit_balances(uuid) from public, anon, authenticated;
revoke execute on function public.trg_payments_sync_cashbook() from public, anon, authenticated;
revoke execute on function public.trg_credit_repayment_sync_cashbook() from public, anon, authenticated;
