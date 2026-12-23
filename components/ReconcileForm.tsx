'use client'

import { useState } from 'react'
import Link from 'next/link'
import { fcfa, PROVIDER_LABELS, SMS_DIRECTION_LABELS, SMS_MATCH_STATUS_LABELS, shortDate } from '@/lib/format'
import {
  ANOMALY_LABELS,
  evaluateMomoSmsBatch,
  type AnomalyFlag,
  type EvaluatedMomoSms,
  type ExistingPaymentForCheck,
  type OpenOrderForMatch,
} from '@/lib/momo/reconcile'
import { reconcilePayment, saveSmsBatchToInbox, setPaymentStatus, updateInboxSmsStatus } from '@/actions/payments'
import { TxBadge } from '@/components/StatusBadge'
import type { MomoReconciliationAlert, MomoSmsInboxItem } from '@/lib/types'

type Props = {
  openOrders: OpenOrderForMatch[]
  existingPayments: ExistingPaymentForCheck[]
  alerts: MomoReconciliationAlert[]
  inboxItems: MomoSmsInboxItem[]
}

const SAMPLE_BATCH = `MTN MoMo: Vous avez recu 23 500 FCFA de Tonton Pascal (680112233). Ref: MP241102.0002. Nouveau solde: 68 500 FCFA.

Orange Money: Vous avez recu 16 300 FCFA de Inconnu (679998877). Ref MP241101.0001.`

export default function ReconcileForm({ openOrders, existingPayments, alerts, inboxItems }: Props) {
  const [rawBatch, setRawBatch] = useState('')
  const [evaluated, setEvaluated] = useState<EvaluatedMomoSms[]>([])
  const [selectedOrders, setSelectedOrders] = useState<Record<number, string>>({})

  function analyzeBatch() {
    const items = evaluateMomoSmsBatch(rawBatch, existingPayments, openOrders)
    setEvaluated(items)
    const defaults: Record<number, string> = {}
    items.forEach((item, idx) => {
      if (item.suggestedOrderId) defaults[idx] = item.suggestedOrderId
    })
    setSelectedOrders(defaults)
  }

  function loadDemoBatch() {
    setRawBatch(SAMPLE_BATCH)
    const items = evaluateMomoSmsBatch(SAMPLE_BATCH, existingPayments, openOrders)
    setEvaluated(items)
    const defaults: Record<number, string> = {}
    items.forEach((item, idx) => {
      if (item.suggestedOrderId) defaults[idx] = item.suggestedOrderId
    })
    setSelectedOrders(defaults)
  }

  const latePending = alerts.filter((a) => a.is_late_pending)
  const anomalyPayments = alerts.filter(
    (a) => a.is_flagged || a.is_duplicate_ref || a.is_sender_mismatch || a.is_missing_ref || a.is_overpayment
  )
  const unmatchedInbox = inboxItems.filter((i) => i.match_status === 'unmatched' || i.match_status === 'suspicious' || i.match_status === 'duplicate')

  return (
    <div>
      {/* 1. Batch SMS Paste & Fraud / Mismatch Analyzer */}
      <div className="card">
        <div className="row" style={{ borderBottom: 0, padding: 0, marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>1. Vérifier un SMS ou un lot de SMS MoMo</h2>
          <button type="button" className="btn small secondary" onClick={loadDemoBatch}>
            Exemple SMS
          </button>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          Collez un ou plusieurs SMS MTN MoMo / Orange Money (séparés par une ligne vide). L&apos;outil détecte les{' '}
          <strong>références déjà utilisées</strong> (fausse capture), les <strong>avis encore en attente</strong>, les{' '}
          <strong>échecs</strong> et les <strong>numéros expéditeurs différents</strong>.
        </p>
        <textarea
          id="sms-batch"
          rows={5}
          value={rawBatch}
          onChange={(e) => setRawBatch(e.target.value)}
          placeholder={'MTN MoMo: Vous avez recu 23 500 FCFA de Tonton Pascal (680112233). Ref: MP241102.0002.'}
        />
        <div className="row-actions" style={{ marginTop: 10 }}>
          <button type="button" className="btn" onClick={analyzeBatch} disabled={!rawBatch.trim()}>
            Analyser les SMS ({rawBatch.trim() ? 'détecter doublons & anomalies' : 'collez un SMS'})
          </button>
          {rawBatch.trim() && (
            <form action={saveSmsBatchToInbox}>
              <input type="hidden" name="raw_batch" value={rawBatch} />
              <button type="submit" className="btn secondary">
                Archiver dans la boîte SMS
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Analyzed SMS cards */}
      {evaluated.length > 0 && (
        <div className="card">
          <h2>Résultats de l&apos;analyse ({evaluated.length} SMS)</h2>
          {evaluated.map((ev, idx) => {
            const chosenOrderId = selectedOrders[idx] ?? ''
            const chosenOrder = openOrders.find((o) => o.id === chosenOrderId) ?? null
            const riskClass =
              ev.riskLevel === 'danger' ? 'badge-overdue' : ev.riskLevel === 'warning' ? 'badge-warn' : 'pay-paid'

            return (
              <div
                key={idx}
                className="card"
                style={{
                  marginBottom: 10,
                  borderColor:
                    ev.riskLevel === 'danger' ? '#f4b4b4' : ev.riskLevel === 'warning' ? '#f3c677' : '#b9d3c2',
                  background:
                    ev.riskLevel === 'danger' ? '#fff8f8' : ev.riskLevel === 'warning' ? '#fffcf5' : '#f9fcfa',
                }}
              >
                <div className="row" style={{ borderBottom: 0, padding: 0 }}>
                  <span>
                    <strong>{ev.parsed.amount_fcfa ? fcfa(ev.parsed.amount_fcfa) : 'Montant inconnu'}</strong> ·{' '}
                    <span className="small">{PROVIDER_LABELS[ev.parsed.provider] ?? ev.parsed.provider}</span> ·{' '}
                    <span className="small muted">{SMS_DIRECTION_LABELS[ev.parsed.direction]}</span>
                    {ev.parsed.reference && <span className="small"> · Réf <strong>{ev.parsed.reference}</strong></span>}
                    {ev.parsed.phone && <span className="small muted"> · {ev.parsed.phone}</span>}
                    {ev.parsed.sender_name && <span className="small muted"> ({ev.parsed.sender_name})</span>}
                  </span>
                  <span className={`badge ${riskClass}`}>
                    {ev.riskLevel === 'danger'
                      ? 'ALERTE FRAUDE / BLOCAGE'
                      : ev.riskLevel === 'warning'
                        ? 'À VÉRIFIER'
                        : 'SMS VALIDE'}
                  </span>
                </div>

                {ev.anomalyFlags.length > 0 && (
                  <div className="row-actions" style={{ marginTop: 8 }}>
                    {ev.anomalyFlags.map((flag: AnomalyFlag) => (
                      <span
                        key={flag}
                        className={`badge ${
                          flag === 'duplicate_confirmed_ref' || flag === 'failed_notice' || flag === 'missing_reference'
                            ? 'badge-overdue'
                            : flag === 'confirms_pending_payment'
                              ? 'pay-paid'
                              : 'badge-warn'
                        }`}
                      >
                        {ANOMALY_LABELS[flag] ?? flag}
                      </span>
                    ))}
                  </div>
                )}

                {ev.reasons.length > 0 && (
                  <ul className="small muted" style={{ margin: '8px 0 6px', paddingLeft: 18 }}>
                    {ev.reasons.map((r, rIdx) => (
                      <li key={rIdx}>{r}</li>
                    ))}
                  </ul>
                )}

                <pre className="msg" style={{ marginTop: 8, marginBottom: 8 }}>
                  {ev.parsed.raw}
                </pre>

                {ev.parsed.amount_fcfa && ev.parsed.direction !== 'outgoing' ? (
                  <form action={reconcilePayment} className="row-actions">
                    <input type="hidden" name="raw_sms" value={ev.parsed.raw} />
                    <input type="hidden" name="amount_fcfa" value={ev.parsed.amount_fcfa} />
                    <input type="hidden" name="provider" value={ev.parsed.provider} />
                    <input type="hidden" name="momo_reference" value={ev.parsed.reference ?? ''} />
                    <input type="hidden" name="momo_number" value={ev.parsed.phone ?? ''} />
                    <input type="hidden" name="sender_name" value={ev.parsed.sender_name ?? ''} />
                    <input type="hidden" name="matching_payment_id" value={ev.matchingPaymentId ?? ''} />

                    <select
                      name="order_id"
                      aria-label="Commande à associer"
                      value={chosenOrderId}
                      onChange={(e) => setSelectedOrders((prev) => ({ ...prev, [idx]: e.target.value }))}
                      style={{ flex: 1, minWidth: 220 }}
                    >
                      <option value="">— choisir la commande —</option>
                      {openOrders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.order_code} · {o.customer_name ?? 'Sans client'} · reste {fcfa(o.balance_fcfa)}
                        </option>
                      ))}
                    </select>

                    {ev.riskLevel === 'danger' ? (
                      <button
                        type="submit"
                        name="force_flag"
                        value="1"
                        className="btn small danger"
                        disabled={!chosenOrderId}
                      >
                        Bloquer / Signaler suspect
                      </button>
                    ) : (
                      <button
                        type="submit"
                        className="btn small"
                        disabled={!chosenOrderId || ev.parsed.direction === 'pending_notice'}
                      >
                        {ev.matchingPaymentId ? 'Confirmer le paiement en attente' : 'Valider l’encaissement'}
                      </button>
                    )}

                    {chosenOrder && ev.riskLevel !== 'danger' && ev.parsed.direction !== 'pending_notice' && (
                      <span className="small muted">
                        Solde après : {fcfa(Math.max(0, chosenOrder.balance_fcfa - ev.parsed.amount_fcfa))}
                      </span>
                    )}
                  </form>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      {/* 2. Late Pending Payments Alert */}
      <div className="card">
        <h2>2. Paiements MoMo en attente tardive (&gt; 2h) — ({latePending.length})</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          Transactions promises ou en attente opérateur non encore confirmées. Vérifiez votre solde réel sur{' '}
          <code>*126#</code> (MTN) ou <code>#150#</code> (Orange) avant d&apos;expédier.
        </p>
        {latePending.length === 0 && <p className="empty">Aucun paiement en attente en retard.</p>}
        {latePending.map((a) => (
          <div className="row" key={a.payment_id}>
            <span>
              <strong>{fcfa(a.amount_fcfa)}</strong> <TxBadge status={a.status} />{' '}
              <span className="badge badge-warn">En attente depuis {Math.round(a.age_hours)}h</span>
              <br />
              <span className="muted small">
                {a.order_code ? (
                  <Link href={`/orders/${a.order_id}`} style={{ textDecoration: 'underline' }}>
                    {a.order_code}
                  </Link>
                ) : (
                  'Sans commande'
                )}{' '}
                · {a.customer_name ?? 'Sans client'} · {PROVIDER_LABELS[a.provider] ?? a.provider}
                {a.momo_reference ? ` · Réf ${a.momo_reference}` : ' · Sans réf'}
                {a.momo_number ? ` · ${a.momo_number}` : ''}
              </span>
            </span>
            <span className="row-actions">
              <form action={setPaymentStatus}>
                <input type="hidden" name="payment_id" value={a.payment_id} />
                <input type="hidden" name="order_id" value={a.order_id ?? ''} />
                <input type="hidden" name="status" value="confirmed" />
                <button type="submit" className="btn small">
                  Confirmer reçu
                </button>
              </form>
              <form action={setPaymentStatus}>
                <input type="hidden" name="payment_id" value={a.payment_id} />
                <input type="hidden" name="order_id" value={a.order_id ?? ''} />
                <input type="hidden" name="status" value="flagged" />
                <input type="hidden" name="reconciliation_notes" value="Paiement tardif non reçu sur le compte marchand." />
                <button type="submit" className="btn small danger">
                  Signaler suspect
                </button>
              </form>
              <form action={setPaymentStatus}>
                <input type="hidden" name="payment_id" value={a.payment_id} />
                <input type="hidden" name="order_id" value={a.order_id ?? ''} />
                <input type="hidden" name="status" value="failed" />
                <button type="submit" className="btn small secondary">
                  Échoué
                </button>
              </form>
            </span>
          </div>
        ))}
      </div>

      {/* 3. Fraud / Duplicate / Sender Mismatch Alerts */}
      <div className="card">
        <h2>3. Alertes doublons, expéditeur ou captures suspectes ({anomalyPayments.length})</h2>
        {anomalyPayments.length === 0 && <p className="empty">Aucune anomalie détectée sur les paiements MoMo.</p>}
        {anomalyPayments.map((a) => (
          <div className="row" key={a.payment_id}>
            <span>
              <strong>{fcfa(a.amount_fcfa)}</strong> <TxBadge status={a.status} />{' '}
              {a.is_duplicate_ref && <span className="badge badge-overdue">Réf en double (×{a.ref_occurrences})</span>}{' '}
              {a.is_sender_mismatch && <span className="badge badge-warn">Numéro différent</span>}{' '}
              {a.is_missing_ref && <span className="badge badge-warn">Réf manquante</span>}{' '}
              {a.is_overpayment && <span className="badge badge-warn">Montant &gt; total commande</span>}
              <br />
              <span className="muted small">
                {a.order_code ?? '—'} · {a.customer_name ?? 'Sans client'} · {PROVIDER_LABELS[a.provider] ?? a.provider}
                {a.momo_reference ? ` · Réf ${a.momo_reference}` : ''}
                {a.momo_number ? ` · Reçu de ${a.momo_number}` : ''}
                {a.customer_momo_number && a.is_sender_mismatch ? ` (client : ${a.customer_momo_number})` : ''}
              </span>
              {a.reconciliation_notes && (
                <div className="small amount-out" style={{ marginTop: 2 }}>
                  {a.reconciliation_notes}
                </div>
              )}
            </span>
            <span className="row-actions">
              {a.order_id && (
                <Link href={`/orders/${a.order_id}`} className="btn small secondary">
                  Voir commande
                </Link>
              )}
              {a.status === 'flagged' && (
                <form action={setPaymentStatus}>
                  <input type="hidden" name="payment_id" value={a.payment_id} />
                  <input type="hidden" name="order_id" value={a.order_id ?? ''} />
                  <input type="hidden" name="status" value="failed" />
                  <button type="submit" className="btn small secondary">
                    Classer échoué
                  </button>
                </form>
              )}
            </span>
          </div>
        ))}
      </div>

      {/* 4. SMS Inbox */}
      <div className="card">
        <h2>4. Boîte de réception SMS MoMo ({unmatchedInbox.length} à traiter)</h2>
        {inboxItems.length === 0 && <p className="empty">Aucun SMS archivé pour le moment.</p>}
        {inboxItems.slice(0, 15).map((item) => (
          <div className="row" key={item.id}>
            <span>
              <strong>{item.amount_fcfa ? fcfa(item.amount_fcfa) : 'Montant ?'}</strong>{' '}
              <span
                className={`badge ${
                  item.match_status === 'duplicate' || item.match_status === 'suspicious'
                    ? 'badge-overdue'
                    : item.match_status === 'matched'
                      ? 'pay-paid'
                      : 'badge-warn'
                }`}
              >
                {SMS_MATCH_STATUS_LABELS[item.match_status] ?? item.match_status}
              </span>{' '}
              <span className="muted small">
                {PROVIDER_LABELS[item.provider] ?? item.provider}
                {item.momo_reference ? ` · Réf ${item.momo_reference}` : ''}
                {item.sender_phone ? ` · ${item.sender_phone}` : ''}
                {' · '}
                {shortDate(item.created_at)}
              </span>
              <div className="small muted" style={{ marginTop: 4 }}>
                {item.raw_sms}
              </div>
            </span>
            <span className="row-actions">
              {item.match_status === 'unmatched' && item.amount_fcfa && item.matched_order_id && (
                <form action={reconcilePayment}>
                  <input type="hidden" name="inbox_id" value={item.id} />
                  <input type="hidden" name="order_id" value={item.matched_order_id} />
                  <input type="hidden" name="matching_payment_id" value={item.matched_payment_id ?? ''} />
                  <input type="hidden" name="raw_sms" value={item.raw_sms} />
                  <input type="hidden" name="amount_fcfa" value={item.amount_fcfa} />
                  <input type="hidden" name="provider" value={item.provider} />
                  <input type="hidden" name="momo_reference" value={item.momo_reference ?? ''} />
                  <input type="hidden" name="momo_number" value={item.sender_phone ?? ''} />
                  <input type="hidden" name="sender_name" value={item.sender_name ?? ''} />
                  <button type="submit" className="btn small">
                    Rapprocher
                  </button>
                </form>
              )}
              {item.match_status !== 'ignored' && item.match_status !== 'matched' && (
                <form action={updateInboxSmsStatus}>
                  <input type="hidden" name="inbox_id" value={item.id} />
                  <input type="hidden" name="match_status" value="ignored" />
                  <button type="submit" className="btn small secondary">
                    Ignorer
                  </button>
                </form>
              )}
            </span>
          </div>
        ))}
      </div>

      {/* 5. Open unpaid orders */}
      <div className="card">
        <h2>5. Commandes non soldées ({openOrders.length})</h2>
        {openOrders.length === 0 && <p className="empty">Tout est encaissé. 🎉</p>}
        {openOrders.map((o) => (
          <Link href={`/orders/${o.id}`} className="row" key={o.id}>
            <span>
              <strong>{o.order_code}</strong>{' '}
              <span className="muted small">
                {o.customer_name ?? 'Sans client'}
                {o.customer_momo_number ? ` · ${o.customer_momo_number}` : ''}
              </span>
            </span>
            <span className="amount-out">{fcfa(o.balance_fcfa)}</span>
          </Link>
        ))}
      </div>
    </div>
  )
}
