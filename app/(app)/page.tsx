import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { fcfa, shortDate } from '@/lib/format'
import { StatusBadge, PayBadge } from '@/components/StatusBadge'
import { importDemoData } from '@/actions/orders'
import type { OrderListRow } from '@/lib/types'

export const dynamic = 'force-dynamic'

function startOfToday(): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export default async function DashboardPage() {
  const supabase = await createClient()
  const todayIso = new Date().toISOString().slice(0, 10)

  const { data: ordersData } = await supabase
    .from('orders')
    .select('id, order_code, status, payment_status, total_fcfa, balance_fcfa, created_at, customers(name)')
    .order('created_at', { ascending: false })
    .limit(100)
    .overrideTypes<OrderListRow[], { merge: false }>()
  const orders: OrderListRow[] = ordersData ?? []

  const active = orders.filter((o) => !['delivered', 'cancelled', 'returned'].includes(o.status))
  const unpaid = orders.filter((o) => o.payment_status !== 'paid' && o.status !== 'cancelled')
  const receivables = unpaid.reduce((s, o) => s + (o.balance_fcfa ?? 0), 0)
  const todayStart = startOfToday()
  const salesToday = orders
    .filter((o) => new Date(o.created_at).getTime() >= todayStart && o.status !== 'cancelled')
    .reduce((s, o) => s + (o.total_fcfa ?? 0), 0)

  const { data: todayCashData } = await supabase
    .from('cashbook_entries')
    .select('direction, amount_fcfa')
    .eq('entry_date', todayIso)
  let todayIn = 0
  let todayOut = 0
  for (const row of todayCashData ?? []) {
    if (row.direction === 'in') todayIn += row.amount_fcfa ?? 0
    else todayOut += row.amount_fcfa ?? 0
  }

  const { data: agingSummary } = await supabase
    .from('customer_credit_aging')
    .select('customer_id, name, balance_fcfa, overdue_fcfa')
    .gt('balance_fcfa', 0)
    .order('overdue_fcfa', { ascending: false })
    .order('balance_fcfa', { ascending: false })
    .limit(5)

  const { data: momoAlertsData } = await supabase
    .from('momo_reconciliation_alerts')
    .select('payment_id, order_id, order_code, customer_name, amount_fcfa, status, is_late_pending, is_duplicate_ref, is_sender_mismatch, is_flagged')
    .order('paid_at', { ascending: false })
    .limit(50)

  const momoAlerts = (momoAlertsData ?? []).filter(
    (a) => a.is_late_pending || a.is_duplicate_ref || a.is_sender_mismatch || a.is_flagged
  )

  const { data: productsData } = await supabase
    .from('products')
    .select('id, name, stock_qty, low_stock_threshold')
    .order('stock_qty', { ascending: true })
    .limit(50)
  const lowStock = (productsData ?? []).filter((p) => p.stock_qty <= p.low_stock_threshold)

  return (
    <>
      <h1>Tableau de bord</h1>

      <div className="kpis">
        <div className="kpi">
          <div className="label">Ventes du jour</div>
          <div className="value">{fcfa(salesToday)}</div>
        </div>
        <div className="kpi">
          <div className="label">À encaisser</div>
          <div className="value">{fcfa(receivables)}</div>
        </div>
        <div className="kpi">
          <div className="label">Caisse nette du jour</div>
          <div className={`value ${todayIn - todayOut >= 0 ? 'amount-in' : 'amount-out'}`}>
            {fcfa(todayIn - todayOut)}
          </div>
        </div>
        <div className="kpi">
          <div className="label">Commandes en cours</div>
          <div className="value">{active.length}</div>
        </div>
      </div>

      {orders.length === 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h2>Aucune commande pour l&apos;instant</h2>
          <p className="muted small">
            Chargez un catalogue de démonstration pour tester, ou créez votre première commande depuis WhatsApp.
          </p>
          <form action={importDemoData}>
            <button className="btn" type="submit">
              Importer des données de démonstration
            </button>
          </form>
        </div>
      )}

      <div className="card" style={{ marginTop: 14 }}>
        <div className="row" style={{ borderBottom: 0, padding: 0, marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Dernières commandes</h2>
          <Link href="/orders/new" className="btn small">
            + Nouvelle
          </Link>
        </div>
        {orders.length === 0 && <p className="empty">—</p>}
        {orders.slice(0, 8).map((o) => (
          <Link key={o.id} href={`/orders/${o.id}`} className="row">
            <span>
              <strong>{o.order_code}</strong>{' '}
              <span className="muted small">
                {o.customers?.name ?? 'Sans client'} · {shortDate(o.created_at)}
              </span>
              <br />
              <StatusBadge status={o.status} /> <PayBadge status={o.payment_status} />
            </span>
            <span>
              <strong>{fcfa(o.total_fcfa)}</strong>
              {o.balance_fcfa > 0 && <span className="muted small"> — reste {fcfa(o.balance_fcfa)}</span>}
            </span>
          </Link>
        ))}
      </div>

      <div className="card">
        <div className="row" style={{ borderBottom: 0, padding: 0, marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Crédits clients à suivre</h2>
          <Link href="/customers" className="small muted" style={{ textDecoration: 'underline' }}>
            Voir tout →
          </Link>
        </div>
        {(agingSummary ?? []).length === 0 && <p className="empty">Aucune dette client en cours.</p>}
        {(agingSummary ?? []).map((c) => (
          <Link key={c.customer_id} href={`/customers/${c.customer_id}`} className="row">
            <span>
              <strong>{c.name}</strong>
              {c.overdue_fcfa > 0 && (
                <>
                  {' '}
                  <span className="badge badge-overdue">Échu {fcfa(c.overdue_fcfa)}</span>
                </>
              )}
            </span>
            <span className="amount-out">{fcfa(c.balance_fcfa)}</span>
          </Link>
        ))}
      </div>

      <div className="card">
        <div className="row" style={{ borderBottom: 0, padding: 0, marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Alertes MoMo à vérifier ({momoAlerts.length})</h2>
          <Link href="/reconcile" className="small muted" style={{ textDecoration: 'underline' }}>
            Ouvrir le rapprochement →
          </Link>
        </div>
        {momoAlerts.length === 0 && <p className="empty">Aucune alerte MoMo en attente.</p>}
        {momoAlerts.slice(0, 5).map((a) => (
          <Link key={a.payment_id} href="/reconcile" className="row">
            <span>
              <strong>{a.order_code ?? 'Paiement'}</strong>{' '}
              <span className="muted small">{a.customer_name ?? 'Sans client'}</span>{' '}
              {a.is_late_pending && <span className="badge badge-warn">En attente tardive</span>}{' '}
              {(a.is_duplicate_ref || a.is_flagged) && <span className="badge badge-overdue">Suspect / Doublon</span>}{' '}
              {a.is_sender_mismatch && <span className="badge badge-warn">Numéro différent</span>}
            </span>
            <span className="amount-out">{fcfa(a.amount_fcfa)}</span>
          </Link>
        ))}
      </div>

      <div className="card">
        <h2>Stock bas ({lowStock.length})</h2>
        {lowStock.length === 0 && <p className="empty">Aucun produit en stock bas.</p>}
        {lowStock.slice(0, 8).map((p) => (
          <div className="row" key={p.id}>
            <span>{p.name}</span>
            <span className="muted small">{p.stock_qty} restant(s)</span>
          </div>
        ))}
      </div>
    </>
  )
}
