import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { ensureBusiness } from '@/lib/business'
import { PROVIDER_LABELS, fcfa, shortDate, shortDay } from '@/lib/format'
import { addCreditEntry, markCustomerReminded, updateCustomerCreditLimit } from '@/actions/credit'
import { buildDebtReminderMessage, buildWhatsAppUrl } from '@/lib/messages'
import { CopyButton } from '@/components/CopyButton'
import { PrintButton } from '@/components/PrintButton'
import type { CreditLedgerEntry, CustomerCreditAging } from '@/lib/types'

export const dynamic = 'force-dynamic'

export default async function CustomerDetailPage({ params }: { params: { id: string } }) {
  const supabase = await createClient()
  const { business } = await ensureBusiness()

  const { data: agingRow } = await supabase
    .from('customer_credit_aging')
    .select('*')
    .eq('customer_id', params.id)
    .maybeSingle()

  if (!agingRow) notFound()
  const customer = agingRow as CustomerCreditAging

  const { data: ledgerData } = await supabase
    .from('credit_ledger')
    .select('id, customer_id, order_id, entry_type, amount_fcfa, balance_after_fcfa, due_date, payment_method, reference, note, created_at')
    .eq('customer_id', customer.customer_id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(200)

  const entries = (ledgerData ?? []) as CreditLedgerEntry[]

  const bizInfo = {
    name: business?.name ?? 'Ma Boutique',
    momo_mtn_number: business?.momo_mtn_number ?? null,
    momo_orange_number: business?.momo_orange_number ?? null,
    whatsapp_number: business?.whatsapp_number ?? null,
  }

  const reminderMsg =
    customer.balance_fcfa > 0
      ? buildDebtReminderMessage({
          customerName: customer.name,
          balanceFcfa: customer.balance_fcfa,
          overdueFcfa: customer.overdue_fcfa,
          business: bizInfo,
        })
      : ''
  const waUrl = customer.balance_fcfa > 0 ? buildWhatsAppUrl(customer.phone ?? customer.momo_number, reminderMsg) : null
  const defaultDue = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10)

  return (
    <>
      <div className="row no-print" style={{ borderBottom: 0, padding: 0, marginBottom: 8 }}>
        <Link href="/customers" className="small muted">
          ← Retour au carnet de crédit
        </Link>
        <PrintButton label="Imprimer le relevé" />
      </div>

      <div className="card">
        <div className="row" style={{ borderBottom: 0, padding: 0 }}>
          <span>
            <h1 style={{ margin: 0 }}>{customer.name}</h1>
            <span className="muted small">
              {customer.phone ?? '—'} · {customer.zone ?? 'Zone inconnue'}
              {customer.momo_provider ? ` · ${PROVIDER_LABELS[customer.momo_provider] ?? customer.momo_provider}` : ''}
              {customer.last_reminded_at ? ` · Dernière relance : ${shortDate(customer.last_reminded_at)}` : ''}
            </span>
          </span>
          <span style={{ textAlign: 'right' }}>
            <span className={customer.balance_fcfa > 0 ? 'badge pay-unpaid' : 'badge pay-paid'}>
              {customer.balance_fcfa > 0 ? `Solde dû : ${fcfa(customer.balance_fcfa)}` : 'Compte soldé'}
            </span>
            {customer.overdue_fcfa > 0 && (
              <div className="small amount-out" style={{ marginTop: 4 }}>
                Dont échu : {fcfa(customer.overdue_fcfa)}
              </div>
            )}
          </span>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="label">Total crédits accordés</div>
          <div className="value">{fcfa(customer.total_debit_fcfa)}</div>
        </div>
        <div className="kpi">
          <div className="label">Total remboursé</div>
          <div className="value amount-in">{fcfa(customer.total_credit_fcfa)}</div>
        </div>
        <div className="kpi">
          <div className="label">Plafond autorisé</div>
          <div className="value">{customer.credit_limit_fcfa > 0 ? fcfa(customer.credit_limit_fcfa) : 'Illimité'}</div>
        </div>
        <div className="kpi">
          <div className="label">Ancienneté max</div>
          <div className="value">{customer.oldest_unpaid_days} j</div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2>Ancienneté de la dette (FIFO)</h2>
        <div className="grid3">
          <div className="row" style={{ borderBottom: 0 }}>
            <span className="muted small">0–7 jours</span>
            <strong>{fcfa(customer.bucket_0_7_fcfa)}</strong>
          </div>
          <div className="row" style={{ borderBottom: 0 }}>
            <span className="muted small">8–30 jours</span>
            <strong>{fcfa(customer.bucket_8_30_fcfa)}</strong>
          </div>
          <div className="row" style={{ borderBottom: 0 }}>
            <span className="muted small">+30 jours</span>
            <strong className={customer.bucket_30_plus_fcfa > 0 ? 'amount-out' : ''}>
              {fcfa(customer.bucket_30_plus_fcfa)}
            </strong>
          </div>
        </div>
      </div>

      {customer.balance_fcfa > 0 && (
        <div className="card no-print">
          <h2>Relance WhatsApp</h2>
          <pre className="msg">{reminderMsg}</pre>
          <div className="row-actions">
            {waUrl && (
              <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn whatsapp">
                Ouvrir dans WhatsApp
              </a>
            )}
            <CopyButton text={reminderMsg} label="Copier le message" />
            <form action={markCustomerReminded}>
              <input type="hidden" name="customer_id" value={customer.customer_id} />
              <button className="btn secondary" type="submit">
                Enregistrer la relance
              </button>
            </form>
          </div>
        </div>
      )}

      <div className="card no-print">
        <h2>Ajouter un mouvement (remboursement ou crédit manuel)</h2>
        <form action={addCreditEntry}>
          <input type="hidden" name="customer_id" value={customer.customer_id} />
          <div className="grid3">
            <div>
              <label htmlFor="cl-type">Type</label>
              <select id="cl-type" name="entry_type" defaultValue="credit">
                <option value="credit">Remboursement (- dette)</option>
                <option value="debit">Nouvelle dette / Crédit (+ dette)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cl-amt">Montant (FCFA)</label>
              <input
                id="cl-amt"
                name="amount_fcfa"
                type="number"
                min={1}
                defaultValue={customer.balance_fcfa > 0 ? customer.balance_fcfa : undefined}
                required
              />
            </div>
            <div>
              <label htmlFor="cl-pm">Mode</label>
              <select id="cl-pm" name="payment_method" defaultValue="cash">
                <option value="cash">Espèces</option>
                <option value="mtn_momo">MTN MoMo</option>
                <option value="orange_money">Orange Money</option>
                <option value="bank_transfer">Virement</option>
                <option value="credit_sale">Vente à crédit</option>
                <option value="adjustment">Ajustement</option>
              </select>
            </div>
          </div>
          <div className="grid3">
            <div>
              <label htmlFor="cl-due">Échéance (si dette)</label>
              <input id="cl-due" name="due_date" type="date" defaultValue={defaultDue} />
            </div>
            <div>
              <label htmlFor="cl-ref">Référence MoMo / Reçu</label>
              <input id="cl-ref" name="reference" placeholder="OM241103.0005" />
            </div>
            <div>
              <label htmlFor="cl-note">Note</label>
              <input id="cl-note" name="note" placeholder="Remboursement partiel / Crédit boutique" />
            </div>
          </div>
          <div style={{ marginTop: 10 }}>
            <button className="btn" type="submit">
              Enregistrer au grand livre
            </button>
          </div>
        </form>
      </div>

      <div className="card no-print">
        <h2>Plafond de crédit client</h2>
        <form action={updateCustomerCreditLimit}>
          <input type="hidden" name="customer_id" value={customer.customer_id} />
          <div className="grid2">
            <div>
              <label htmlFor="cl-limit">Plafond max (FCFA, 0 = illimité)</label>
              <input
                id="cl-limit"
                name="credit_limit_fcfa"
                type="number"
                min={0}
                defaultValue={customer.credit_limit_fcfa}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button className="btn secondary" type="submit">
                Mettre à jour le plafond
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>Historique du compte ({entries.length})</h2>
        {entries.length === 0 && <p className="empty">Aucune écriture sur ce compte.</p>}
        {entries.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Opération</th>
                <th>Montant</th>
                <th>Solde après</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>{shortDate(e.created_at)}</td>
                  <td>
                    <strong>{e.entry_type === 'debit' ? 'Crédit accordé' : 'Remboursement'}</strong>
                    <div className="muted small">
                      {e.payment_method ? PROVIDER_LABELS[e.payment_method] ?? e.payment_method : '—'}
                      {e.due_date ? ` · Échéance ${shortDay(e.due_date)}` : ''}
                      {e.reference ? ` · Réf ${e.reference}` : ''}
                      {e.note ? ` · ${e.note}` : ''}
                      {e.order_id && (
                        <>
                          {' '}
                          <Link href={`/orders/${e.order_id}`} style={{ textDecoration: 'underline' }}>
                            (Commande)
                          </Link>
                        </>
                      )}
                    </div>
                  </td>
                  <td className={e.entry_type === 'debit' ? 'amount-out' : 'amount-in'}>
                    {e.entry_type === 'debit' ? '+' : '-'}
                    {fcfa(e.amount_fcfa)}
                  </td>
                  <td>
                    <strong>{fcfa(e.balance_after_fcfa ?? 0)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}
