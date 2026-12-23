import { createClient } from '@/lib/supabase/server'
import { fcfa } from '@/lib/format'
import ReconcileForm from '@/components/ReconcileForm'
import type { ExistingPaymentForCheck, OpenOrderForMatch } from '@/lib/momo/reconcile'
import type { MomoReconciliationAlert, MomoSmsInboxItem } from '@/lib/types'

export const dynamic = 'force-dynamic'

type RawOrderRow = {
  id: string
  order_code: string
  customer_id: string | null
  total_fcfa: number
  balance_fcfa: number
  payment_status: string
  created_at: string
  customers: {
    name: string
    phone: string | null
    momo_number: string | null
    momo_provider: string | null
  } | null
}

type RawPaymentRow = {
  id: string
  order_id: string | null
  customer_id: string | null
  amount_fcfa: number
  provider: string
  momo_reference: string | null
  normalized_reference: string | null
  momo_number: string | null
  sender_name: string | null
  status: string
  paid_at: string
  orders: { order_code: string } | null
  customers: { name: string; momo_number: string | null } | null
}

export default async function ReconcilePage() {
  const supabase = await createClient()

  const [{ data: ordersData }, { data: paymentsData }, { data: alertsData }, { data: inboxData }] = await Promise.all([
    supabase
      .from('orders')
      .select(
        'id, order_code, customer_id, total_fcfa, balance_fcfa, payment_status, created_at, customers(name, phone, momo_number, momo_provider)'
      )
      .neq('payment_status', 'paid')
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false })
      .limit(60)
      .overrideTypes<RawOrderRow[], { merge: false }>(),
    supabase
      .from('payments')
      .select(
        'id, order_id, customer_id, amount_fcfa, provider, momo_reference, normalized_reference, momo_number, sender_name, status, paid_at, orders(order_code), customers(name, momo_number)'
      )
      .order('paid_at', { ascending: false })
      .limit(300)
      .overrideTypes<RawPaymentRow[], { merge: false }>(),
    supabase
      .from('momo_reconciliation_alerts')
      .select('*')
      .order('paid_at', { ascending: false })
      .limit(100),
    supabase
      .from('momo_sms_inbox')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50),
  ])

  const openOrders: OpenOrderForMatch[] = (ordersData ?? []).map((o) => ({
    id: o.id,
    order_code: o.order_code,
    customer_id: o.customer_id,
    customer_name: o.customers?.name ?? null,
    customer_phone: o.customers?.phone ?? null,
    customer_momo_number: o.customers?.momo_number ?? null,
    customer_momo_provider: o.customers?.momo_provider ?? null,
    total_fcfa: o.total_fcfa,
    balance_fcfa: o.balance_fcfa,
    payment_status: o.payment_status,
    created_at: o.created_at,
  }))

  const existingPayments: ExistingPaymentForCheck[] = (paymentsData ?? []).map((p) => ({
    id: p.id,
    order_id: p.order_id,
    order_code: p.orders?.order_code ?? null,
    customer_id: p.customer_id,
    customer_name: p.customers?.name ?? null,
    customer_momo_number: p.customers?.momo_number ?? null,
    amount_fcfa: p.amount_fcfa,
    provider: p.provider,
    momo_reference: p.momo_reference,
    normalized_reference: p.normalized_reference,
    momo_number: p.momo_number,
    sender_name: p.sender_name,
    status: p.status,
    paid_at: p.paid_at,
  }))

  const alerts = (alertsData ?? []) as MomoReconciliationAlert[]
  const inboxItems = (inboxData ?? []) as MomoSmsInboxItem[]

  const latePendingCount = alerts.filter((a) => a.is_late_pending).length
  const latePendingAmount = alerts.filter((a) => a.is_late_pending).reduce((s, a) => s + (a.amount_fcfa ?? 0), 0)
  const anomalyCount = alerts.filter(
    (a) => a.is_flagged || a.is_duplicate_ref || a.is_sender_mismatch || a.is_missing_ref || a.is_overpayment
  ).length
  const confirmedTotal = alerts.filter((a) => a.status === 'confirmed').reduce((s, a) => s + (a.amount_fcfa ?? 0), 0)

  return (
    <>
      <h1>Rapprochement &amp; contrôle MoMo</h1>

      <div className="kpis" style={{ marginBottom: 14 }}>
        <div className="kpi">
          <div className="label">MoMo confirmé (suivi)</div>
          <div className="value amount-in">{fcfa(confirmedTotal)}</div>
        </div>
        <div className="kpi">
          <div className="label">En attente tardive (&gt; 2h)</div>
          <div className={`value ${latePendingCount > 0 ? 'amount-out' : ''}`}>
            {latePendingCount} ({fcfa(latePendingAmount)})
          </div>
        </div>
        <div className="kpi">
          <div className="label">Alertes / Suspects</div>
          <div className={`value ${anomalyCount > 0 ? 'amount-out' : ''}`}>{anomalyCount}</div>
        </div>
        <div className="kpi">
          <div className="label">Commandes à solder</div>
          <div className="value">{openOrders.length}</div>
        </div>
      </div>

      <ReconcileForm
        openOrders={openOrders}
        existingPayments={existingPayments}
        alerts={alerts}
        inboxItems={inboxItems}
      />
    </>
  )
}
