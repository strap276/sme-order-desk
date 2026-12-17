import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { ensureBusiness } from '@/lib/business'
import {
  CASHBOOK_CATEGORY_LABELS,
  CASHBOOK_IN_CATEGORIES,
  CASHBOOK_OUT_CATEGORIES,
  PROVIDER_LABELS,
  fcfa,
  shortDay,
} from '@/lib/format'
import { addCashbookEntry, deleteCashbookEntry } from '@/actions/bookkeeping'
import { PrintButton } from '@/components/PrintButton'
import type { CashbookEntry } from '@/lib/types'

export const dynamic = 'force-dynamic'

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function monthStartIso(baseDate: string): string {
  return baseDate.slice(0, 7) + '-01'
}

export default async function CashbookPage({
  searchParams,
}: {
  searchParams: { from?: string; to?: string; dir?: string }
}) {
  const supabase = await createClient()
  const { business } = await ensureBusiness()

  const today = todayIso()
  const from = /^\d{4}-\d{2}-\d{2}$/.test(searchParams?.from ?? '') ? searchParams.from! : monthStartIso(today)
  const to = /^\d{4}-\d{2}-\d{2}$/.test(searchParams?.to ?? '') ? searchParams.to! : today
  const dir = searchParams?.dir === 'in' || searchParams?.dir === 'out' ? searchParams.dir : 'all'

  let query = supabase
    .from('cashbook_entries')
    .select(
      'id, owner_id, entry_date, direction, category, payment_method, amount_fcfa, reference, counterparty, note, order_id, customer_id, payment_id, credit_ledger_id, created_at'
    )
    .gte('entry_date', from)
    .lte('entry_date', to)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(300)

  if (dir !== 'all') query = query.eq('direction', dir)

  const { data } = await query
  const entries = (data ?? []) as CashbookEntry[]

  let totalIn = 0
  let totalOut = 0
  let todayIn = 0
  let todayOut = 0
  const byMethod = new Map<string, { in: number; out: number }>()

  for (const e of entries) {
    if (e.direction === 'in') {
      totalIn += e.amount_fcfa
      if (e.entry_date === today) todayIn += e.amount_fcfa
    } else {
      totalOut += e.amount_fcfa
      if (e.entry_date === today) todayOut += e.amount_fcfa
    }
    const bucket = byMethod.get(e.payment_method) ?? { in: 0, out: 0 }
    if (e.direction === 'in') bucket.in += e.amount_fcfa
    else bucket.out += e.amount_fcfa
    byMethod.set(e.payment_method, bucket)
  }

  const netPeriod = totalIn - totalOut
  const netToday = todayIn - todayOut

  return (
    <>
      <div className="row" style={{ borderBottom: 0, padding: 0, marginBottom: 8 }}>
        <h1 style={{ margin: 0 }}>Livre de caisse &amp; dépenses</h1>
        <div className="no-print">
          <PrintButton label="Imprimer le journal" />
        </div>
      </div>

      <p className="muted small" style={{ marginTop: 0 }}>
        {business?.name ?? 'Ma Boutique'} · Période du {shortDay(from)} au {shortDay(to)}. Les paiements confirmés et
        remboursements crédit sont synchronisés automatiquement.
      </p>

      <div className="kpis">
        <div className="kpi">
          <div className="label">Entrées (période)</div>
          <div className="value amount-in">+ {fcfa(totalIn)}</div>
        </div>
        <div className="kpi">
          <div className="label">Sorties / Dépenses</div>
          <div className="value amount-out">- {fcfa(totalOut)}</div>
        </div>
        <div className="kpi">
          <div className="label">Solde net période</div>
          <div className={`value ${netPeriod >= 0 ? 'amount-in' : 'amount-out'}`}>
            {netPeriod >= 0 ? '+' : ''}
            {fcfa(netPeriod)}
          </div>
        </div>
        <div className="kpi">
          <div className="label">Caisse du jour</div>
          <div className={`value ${netToday >= 0 ? 'amount-in' : 'amount-out'}`}>
            {netToday >= 0 ? '+' : ''}
            {fcfa(netToday)}
          </div>
        </div>
      </div>

      {byMethod.size > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h2>Répartition par canal (Espèces / MoMo / OM)</h2>
          {Array.from(byMethod.entries()).map(([method, totals]) => {
            const net = totals.in - totals.out
            return (
              <div className="row" key={method}>
                <span>
                  <strong>{PROVIDER_LABELS[method] ?? method}</strong>
                  <span className="muted small">
                    {' '}
                    · +{fcfa(totals.in)} / -{fcfa(totals.out)}
                  </span>
                </span>
                <span className={net >= 0 ? 'amount-in' : 'amount-out'}>
                  {net >= 0 ? '+' : ''}
                  {fcfa(net)}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <div className="card no-print" style={{ marginTop: 14 }}>
        <h2>Nouvelle écriture manuelle (dépense ou recette)</h2>
        <form action={addCashbookEntry}>
          <div className="grid3">
            <div>
              <label htmlFor="cb-dir">Type</label>
              <select id="cb-dir" name="direction" defaultValue="out">
                <option value="out">Sortie / Dépense (-)</option>
                <option value="in">Entrée / Recette (+)</option>
              </select>
            </div>
            <div>
              <label htmlFor="cb-date">Date</label>
              <input id="cb-date" name="entry_date" type="date" defaultValue={today} required />
            </div>
            <div>
              <label htmlFor="cb-amt">Montant (FCFA)</label>
              <input id="cb-amt" name="amount_fcfa" type="number" min={1} required placeholder="5000" />
            </div>
          </div>

          <div className="grid2">
            <div>
              <label htmlFor="cb-cat">Catégorie</label>
              <select id="cb-cat" name="category" defaultValue="stock_purchase">
                <optgroup label="Sorties / Dépenses">
                  {CASHBOOK_OUT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CASHBOOK_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Entrées / Recettes">
                  {CASHBOOK_IN_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CASHBOOK_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            <div>
              <label htmlFor="cb-method">Mode de paiement</label>
              <select id="cb-method" name="payment_method" defaultValue="cash">
                <option value="cash">Espèces</option>
                <option value="mtn_momo">MTN MoMo</option>
                <option value="orange_money">Orange Money</option>
                <option value="bank_transfer">Virement</option>
                <option value="other">Autre</option>
              </select>
            </div>
          </div>

          <div className="grid3">
            <div>
              <label htmlFor="cb-cp">Tiers (fournisseur, coursier…)</label>
              <input id="cb-cp" name="counterparty" placeholder="Grossiste Marché Central" />
            </div>
            <div>
              <label htmlFor="cb-ref">Référence (MoMo / Reçu)</label>
              <input id="cb-ref" name="reference" placeholder="MP241102..." />
            </div>
            <div>
              <label htmlFor="cb-note">Libellé / Note</label>
              <input id="cb-note" name="note" placeholder="Achat stock, moto-taxi, ENEO…" />
            </div>
          </div>

          <div style={{ marginTop: 10 }}>
            <button className="btn" type="submit">
              Enregistrer l&apos;écriture
            </button>
          </div>
        </form>
      </div>

      <div className="card no-print">
        <h2>Filtrer le journal</h2>
        <form method="GET" action="/cashbook">
          <div className="grid3">
            <div>
              <label htmlFor="f-from">Du</label>
              <input id="f-from" name="from" type="date" defaultValue={from} />
            </div>
            <div>
              <label htmlFor="f-to">Au</label>
              <input id="f-to" name="to" type="date" defaultValue={to} />
            </div>
            <div>
              <label htmlFor="f-dir">Mouvement</label>
              <select id="f-dir" name="dir" defaultValue={dir}>
                <option value="all">Tout (entrées + sorties)</option>
                <option value="in">Entrées uniquement</option>
                <option value="out">Sorties uniquement</option>
              </select>
            </div>
          </div>
          <div className="row-actions" style={{ marginTop: 10 }}>
            <button className="btn small" type="submit">
              Appliquer
            </button>
            <Link href="/cashbook" className="btn small secondary">
              Mois en cours
            </Link>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>Journal des mouvements ({entries.length})</h2>
        {entries.length === 0 && <p className="empty">Aucune écriture sur cette période.</p>}
        {entries.map((e) => {
          const isAuto = Boolean(e.payment_id || e.credit_ledger_id)
          return (
            <div className="row" key={e.id}>
              <span>
                <strong>{CASHBOOK_CATEGORY_LABELS[e.category] ?? e.category}</strong>{' '}
                <span className="badge">{PROVIDER_LABELS[e.payment_method] ?? e.payment_method}</span>{' '}
                {isAuto && <span className="badge">Auto</span>}
                <br />
                <span className="muted small">
                  {shortDay(e.entry_date)}
                  {e.counterparty ? ` · ${e.counterparty}` : ''}
                  {e.reference ? ` · Réf ${e.reference}` : ''}
                  {e.note ? ` · ${e.note}` : ''}
                </span>
                {e.order_id && (
                  <>
                    {' '}
                    <Link href={`/orders/${e.order_id}`} className="small" style={{ textDecoration: 'underline' }}>
                      Voir commande
                    </Link>
                  </>
                )}
                {e.customer_id && (
                  <>
                    {' '}
                    <Link href={`/customers/${e.customer_id}`} className="small" style={{ textDecoration: 'underline' }}>
                      Relevé client
                    </Link>
                  </>
                )}
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className={e.direction === 'in' ? 'amount-in' : 'amount-out'}>
                  {e.direction === 'in' ? '+ ' : '- '}
                  {fcfa(e.amount_fcfa)}
                </span>
                {!isAuto && (
                  <form action={deleteCashbookEntry} className="no-print" style={{ marginTop: 4 }}>
                    <input type="hidden" name="entry_id" value={e.id} />
                    <button className="btn small secondary" type="submit">
                      Supprimer
                    </button>
                  </form>
                )}
              </span>
            </div>
          )
        })}
      </div>
    </>
  )
}
