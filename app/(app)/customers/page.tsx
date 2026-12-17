import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { ensureBusiness } from '@/lib/business'
import { fcfa, shortDate } from '@/lib/format'
import { recordRepayment } from '@/actions/orders'
import { markCustomerReminded } from '@/actions/credit'
import { buildDebtReminderMessage, buildWhatsAppUrl } from '@/lib/messages'
import { CopyButton } from '@/components/CopyButton'
import { PrintButton } from '@/components/PrintButton'
import type { CustomerCreditAging } from '@/lib/types'

export const dynamic = 'force-dynamic'

export default async function CustomersPage({ searchParams }: { searchParams: { filter?: string } }) {
  const supabase = await createClient()
  const { business } = await ensureBusiness()

  const { data: agingData } = await supabase
    .from('customer_credit_aging')
    .select('*')
    .order('balance_fcfa', { ascending: false })
    .order('name', { ascending: true })

  const allCustomers = (agingData ?? []) as CustomerCreditAging[]
  const filter = searchParams?.filter === 'debtors' || searchParams?.filter === 'overdue' ? searchParams.filter : 'all'

  const totalReceivable = allCustomers.reduce((s, c) => s + (c.balance_fcfa ?? 0), 0)
  const totalOverdue = allCustomers.reduce((s, c) => s + (c.overdue_fcfa ?? 0), 0)
  const bucket0_7 = allCustomers.reduce((s, c) => s + (c.bucket_0_7_fcfa ?? 0), 0)
  const bucket8_30 = allCustomers.reduce((s, c) => s + (c.bucket_8_30_fcfa ?? 0), 0)
  const bucket30Plus = allCustomers.reduce((s, c) => s + (c.bucket_30_plus_fcfa ?? 0), 0)
  const debtorsCount = allCustomers.filter((c) => c.balance_fcfa > 0).length

  const customers = allCustomers.filter((c) => {
    if (filter === 'debtors') return c.balance_fcfa > 0
    if (filter === 'overdue') return c.overdue_fcfa > 0
    return true
  })

  const bizInfo = {
    name: business?.name ?? 'Ma Boutique',
    momo_mtn_number: business?.momo_mtn_number ?? null,
    momo_orange_number: business?.momo_orange_number ?? null,
    whatsapp_number: business?.whatsapp_number ?? null,
  }

  return (
    <>
      <div className="row" style={{ borderBottom: 0, padding: 0, marginBottom: 8 }}>
        <h1 style={{ margin: 0 }}>Clients &amp; carnet de crédit</h1>
        <div className="no-print">
          <PrintButton label="Imprimer l'état crédit" />
        </div>
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="label">Total créances clients</div>
          <div className="value amount-out">{fcfa(totalReceivable)}</div>
        </div>
        <div className="kpi">
          <div className="label">Montant échu (en retard)</div>
          <div className="value amount-out">{fcfa(totalOverdue)}</div>
        </div>
        <div className="kpi">
          <div className="label">Clients avec dette</div>
          <div className="value">{debtorsCount}</div>
        </div>
        <div className="kpi">
          <div className="label">Ancienneté &gt; 30 jours</div>
          <div className="value">{fcfa(bucket30Plus)}</div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2>Balance âgée (FIFO)</h2>
        <div className="grid3">
          <div className="row" style={{ borderBottom: 0 }}>
            <span className="muted small">0–7 jours</span>
            <strong>{fcfa(bucket0_7)}</strong>
          </div>
          <div className="row" style={{ borderBottom: 0 }}>
            <span className="muted small">8–30 jours</span>
            <strong>{fcfa(bucket8_30)}</strong>
          </div>
          <div className="row" style={{ borderBottom: 0 }}>
            <span className="muted small">+30 jours</span>
            <strong className={bucket30Plus > 0 ? 'amount-out' : ''}>{fcfa(bucket30Plus)}</strong>
          </div>
        </div>
      </div>

      <div className="card no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Link href="/customers" className="badge">
          Tous ({allCustomers.length})
        </Link>
        <Link href="/customers?filter=debtors" className="badge">
          Avec dette ({debtorsCount})
        </Link>
        <Link href="/customers?filter=overdue" className="badge badge-overdue">
          En retard ({allCustomers.filter((c) => c.overdue_fcfa > 0).length})
        </Link>
      </div>

      {customers.length === 0 && (
        <div className="card">
          <p className="empty">Aucun client correspondant à ce filtre.</p>
        </div>
      )}

      {customers.map((c) => {
        const balance = c.balance_fcfa ?? 0
        const overLimit = c.credit_limit_fcfa > 0 && balance > c.credit_limit_fcfa
        const reminderMsg =
          balance > 0
            ? buildDebtReminderMessage({
                customerName: c.name,
                balanceFcfa: balance,
                overdueFcfa: c.overdue_fcfa ?? 0,
                business: bizInfo,
              })
            : ''
        const waUrl = balance > 0 ? buildWhatsAppUrl(c.phone ?? c.momo_number, reminderMsg) : null

        return (
          <div className="card" key={c.customer_id}>
            <div className="row">
              <span>
                <Link href={`/customers/${c.customer_id}`} style={{ textDecoration: 'underline' }}>
                  <strong>{c.name}</strong>
                </Link>{' '}
                {c.overdue_fcfa > 0 && <span className="badge badge-overdue">Échu : {fcfa(c.overdue_fcfa)}</span>}{' '}
                {overLimit && <span className="badge badge-warn">Plafond dépassé</span>}
                <br />
                <span className="muted small">
                  {c.phone ?? '—'} · {c.zone ?? 'zone inconnue'}
                  {c.credit_limit_fcfa > 0 ? ` · Plafond ${fcfa(c.credit_limit_fcfa)}` : ''}
                  {c.last_reminded_at ? ` · Relancé le ${shortDate(c.last_reminded_at)}` : ''}
                </span>
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className={balance > 0 ? 'badge pay-unpaid' : 'badge pay-paid'}>
                  {balance > 0 ? `Doit ${fcfa(balance)}` : 'À jour'}
                </span>
                {balance > 0 && (
                  <div className="muted small" style={{ marginTop: 4 }}>
                    0-7j: {fcfa(c.bucket_0_7_fcfa)} · 8-30j: {fcfa(c.bucket_8_30_fcfa)} · +30j:{' '}
                    {fcfa(c.bucket_30_plus_fcfa)}
                  </div>
                )}
              </span>
            </div>

            <div className="row-actions no-print" style={{ marginTop: 8 }}>
              <Link href={`/customers/${c.customer_id}`} className="btn small secondary">
                Relevé détaillé →
              </Link>
              {waUrl && (
                <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn small whatsapp">
                  Relancer sur WhatsApp
                </a>
              )}
              {balance > 0 && <CopyButton text={reminderMsg} label="Copier rappel" />}
              {balance > 0 && (
                <form action={markCustomerReminded}>
                  <input type="hidden" name="customer_id" value={c.customer_id} />
                  <button className="btn small secondary" type="submit">
                    Marquer relancé
                  </button>
                </form>
              )}
            </div>

            {balance > 0 && (
              <form action={recordRepayment} className="no-print" style={{ marginTop: 10 }}>
                <input type="hidden" name="customer_id" value={c.customer_id} />
                <div className="grid3">
                  <div>
                    <label htmlFor={`amt-${c.customer_id}`}>Encaisser remboursement (FCFA)</label>
                    <input
                      id={`amt-${c.customer_id}`}
                      name="amount_fcfa"
                      type="number"
                      min={1}
                      placeholder={String(balance)}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor={`pm-${c.customer_id}`}>Mode</label>
                    <select id={`pm-${c.customer_id}`} name="payment_method" defaultValue="cash">
                      <option value="cash">Espèces</option>
                      <option value="mtn_momo">MTN MoMo</option>
                      <option value="orange_money">Orange Money</option>
                      <option value="bank_transfer">Virement</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`note-${c.customer_id}`}>Réf / Note</label>
                    <input id={`note-${c.customer_id}`} name="note" placeholder="Remboursement partiel" />
                  </div>
                </div>
                <div style={{ marginTop: 8 }}>
                  <button className="btn small" type="submit">
                    Enregistrer le remboursement
                  </button>
                </div>
              </form>
            )}
          </div>
        )
      })}
    </>
  )
}
