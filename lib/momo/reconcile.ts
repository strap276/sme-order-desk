import {
  normalizeMomoReference,
  normalizePhoneLast9,
  parseMomoSms,
  parseMomoSmsBatch,
  type ParsedMomoSms,
} from '@/lib/whatsapp/parse'

export type ExistingPaymentForCheck = {
  id: string
  order_id: string | null
  order_code?: string | null
  customer_id: string | null
  customer_name?: string | null
  customer_momo_number?: string | null
  amount_fcfa: number
  provider: string
  momo_reference: string | null
  normalized_reference?: string | null
  momo_number: string | null
  sender_name?: string | null
  status: string
  paid_at: string
}

export type OpenOrderForMatch = {
  id: string
  order_code: string
  customer_id: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_momo_number: string | null
  customer_momo_provider: string | null
  total_fcfa: number
  balance_fcfa: number
  payment_status: string
  created_at: string
}

export type AnomalyFlag =
  | 'duplicate_confirmed_ref'
  | 'duplicate_pending_ref'
  | 'pending_notice_only'
  | 'failed_notice'
  | 'outgoing_transfer'
  | 'missing_reference'
  | 'missing_amount'
  | 'sender_mismatch'
  | 'amount_mismatch'
  | 'provider_mismatch'
  | 'confirms_pending_payment'

export type EvaluatedMomoSms = {
  parsed: ParsedMomoSms
  anomalyFlags: AnomalyFlag[]
  riskLevel: 'safe' | 'warning' | 'danger'
  suggestedAction: 'confirm_new' | 'confirm_pending' | 'flag_duplicate' | 'flag_failed' | 'ignore_outgoing' | 'review'
  suggestedOrderId: string | null
  suggestedOrderCode: string | null
  matchingPaymentId: string | null
  duplicatePaymentId: string | null
  reasons: string[]
}

export const ANOMALY_LABELS: Record<AnomalyFlag, string> = {
  duplicate_confirmed_ref: 'Référence déjà encaissée',
  duplicate_pending_ref: 'Référence déjà en attente',
  pending_notice_only: 'Avis en attente (pas encore crédité)',
  failed_notice: 'SMS d’échec / annulé',
  outgoing_transfer: 'Transfert sortant (pas un encaissement)',
  missing_reference: 'Aucune référence opérateur',
  missing_amount: 'Montant non détecté',
  sender_mismatch: 'Numéro expéditeur différent du client',
  amount_mismatch: 'Montant différent du solde commande',
  provider_mismatch: 'Opérateur différent du profil client',
  confirms_pending_payment: 'Confirme un paiement en attente',
}

/**
 * Evaluates a parsed MTN MoMo / Orange Money SMS against existing payments and open orders.
 * Flags fake/reused screenshots, pending-only notices, failed SMS, outgoing transfers, and sender mismatches.
 */
export function evaluateMomoSms(
  parsed: ParsedMomoSms,
  existingPayments: ExistingPaymentForCheck[],
  openOrders: OpenOrderForMatch[]
): EvaluatedMomoSms {
  const anomalyFlags: AnomalyFlag[] = []
  const reasons: string[] = []
  const normRef = normalizeMomoReference(parsed.reference)
  const smsLast9 = normalizePhoneLast9(parsed.phone)

  if (parsed.direction === 'outgoing') {
    anomalyFlags.push('outgoing_transfer')
    reasons.push('Le SMS indique un envoi ou retrait sortant, pas une réception client.')
  }
  if (parsed.direction === 'failed_notice') {
    anomalyFlags.push('failed_notice')
    reasons.push('Le SMS signale une transaction échouée ou annulée.')
  }
  if (parsed.direction === 'pending_notice') {
    anomalyFlags.push('pending_notice_only')
    reasons.push('Transaction encore en attente opérateur : ne pas livrer avant confirmation finale.')
  }
  if (!parsed.amount_fcfa || parsed.amount_fcfa <= 0) {
    anomalyFlags.push('missing_amount')
    reasons.push('Montant FCFA introuvable dans le texte.')
  }
  if ((parsed.provider === 'mtn_momo' || parsed.provider === 'orange_money') && !normRef) {
    anomalyFlags.push('missing_reference')
    reasons.push('Référence transaction (Ref / ID) absente — risque de capture fabriquée.')
  }

  // Check duplicate / matching existing payment by normalized reference
  const refMatches = normRef
    ? existingPayments.filter(
        (p) => (p.normalized_reference || normalizeMomoReference(p.momo_reference)) === normRef
      )
    : []

  const confirmedMatch = refMatches.find((p) => p.status === 'confirmed')
  const pendingMatch = refMatches.find((p) => p.status === 'pending')

  let matchingPaymentId: string | null = null
  let duplicatePaymentId: string | null = null

  if (confirmedMatch) {
    anomalyFlags.push('duplicate_confirmed_ref')
    duplicatePaymentId = confirmedMatch.id
    reasons.push(
      `Référence ${parsed.reference} déjà confirmée${confirmedMatch.order_code ? ` sur ${confirmedMatch.order_code}` : ''} (${confirmedMatch.amount_fcfa} FCFA).`
    )
  } else if (pendingMatch && parsed.direction === 'incoming') {
    anomalyFlags.push('confirms_pending_payment')
    matchingPaymentId = pendingMatch.id
    reasons.push(
      `Confirme le paiement en attente${pendingMatch.order_code ? ` sur ${pendingMatch.order_code}` : ''} (${pendingMatch.amount_fcfa} FCFA).`
    )
    if (parsed.amount_fcfa && parsed.amount_fcfa !== pendingMatch.amount_fcfa) {
      anomalyFlags.push('amount_mismatch')
      reasons.push(
        `Montant SMS (${parsed.amount_fcfa} FCFA) ≠ montant en attente (${pendingMatch.amount_fcfa} FCFA).`
      )
    }
  } else if (pendingMatch) {
    anomalyFlags.push('duplicate_pending_ref')
    matchingPaymentId = pendingMatch.id
    reasons.push(`Référence déjà enregistrée en attente${pendingMatch.order_code ? ` (${pendingMatch.order_code})` : ''}.`)
  }

  // Suggest best matching open order if not already tied to a pending payment
  let suggestedOrder: OpenOrderForMatch | null = null
  if (matchingPaymentId && pendingMatch?.order_id) {
    suggestedOrder = openOrders.find((o) => o.id === pendingMatch.order_id) ?? null
  }

  if (!suggestedOrder && parsed.amount_fcfa) {
    // Prefer exact phone + exact balance match, then exact balance match, then phone match
    if (smsLast9) {
      suggestedOrder =
        openOrders.find(
          (o) =>
            o.balance_fcfa === parsed.amount_fcfa &&
            (normalizePhoneLast9(o.customer_momo_number) === smsLast9 ||
              normalizePhoneLast9(o.customer_phone) === smsLast9)
        ) ?? null
    }
    if (!suggestedOrder) {
      suggestedOrder = openOrders.find((o) => o.balance_fcfa === parsed.amount_fcfa) ?? null
    }
    if (!suggestedOrder && smsLast9) {
      suggestedOrder =
        openOrders.find(
          (o) =>
            normalizePhoneLast9(o.customer_momo_number) === smsLast9 ||
            normalizePhoneLast9(o.customer_phone) === smsLast9
        ) ?? null
    }
  }

  // Sender & amount checks against suggested order
  if (suggestedOrder) {
    const custLast9 = normalizePhoneLast9(suggestedOrder.customer_momo_number || suggestedOrder.customer_phone)
    if (smsLast9 && custLast9 && smsLast9 !== custLast9) {
      anomalyFlags.push('sender_mismatch')
      reasons.push(
        `Expéditeur (${parsed.phone}) différent du numéro connu de ${suggestedOrder.customer_name ?? 'client'} (${suggestedOrder.customer_momo_number || suggestedOrder.customer_phone}).`
      )
    }
    if (
      suggestedOrder.customer_momo_provider &&
      parsed.provider !== 'other' &&
      suggestedOrder.customer_momo_provider !== 'other' &&
      suggestedOrder.customer_momo_provider !== parsed.provider
    ) {
      anomalyFlags.push('provider_mismatch')
    }
    if (parsed.amount_fcfa && parsed.amount_fcfa !== suggestedOrder.balance_fcfa && !anomalyFlags.includes('amount_mismatch')) {
      anomalyFlags.push('amount_mismatch')
      reasons.push(
        `Montant SMS (${parsed.amount_fcfa} FCFA) ≠ reste dû sur ${suggestedOrder.order_code} (${suggestedOrder.balance_fcfa} FCFA).`
      )
    }
  }

  // Risk & suggested action
  let riskLevel: EvaluatedMomoSms['riskLevel'] = 'safe'
  let suggestedAction: EvaluatedMomoSms['suggestedAction'] = 'confirm_new'

  if (
    anomalyFlags.includes('duplicate_confirmed_ref') ||
    anomalyFlags.includes('failed_notice') ||
    anomalyFlags.includes('missing_reference')
  ) {
    riskLevel = 'danger'
    suggestedAction = anomalyFlags.includes('failed_notice') ? 'flag_failed' : 'flag_duplicate'
  } else if (anomalyFlags.includes('outgoing_transfer')) {
    riskLevel = 'warning'
    suggestedAction = 'ignore_outgoing'
  } else if (anomalyFlags.includes('pending_notice_only') || anomalyFlags.includes('missing_amount')) {
    riskLevel = 'warning'
    suggestedAction = 'review'
  } else if (anomalyFlags.includes('sender_mismatch') || anomalyFlags.includes('amount_mismatch')) {
    riskLevel = 'warning'
    suggestedAction = matchingPaymentId ? 'confirm_pending' : 'review'
  } else if (matchingPaymentId) {
    riskLevel = 'safe'
    suggestedAction = 'confirm_pending'
  }

  return {
    parsed,
    anomalyFlags,
    riskLevel,
    suggestedAction,
    suggestedOrderId: suggestedOrder?.id ?? pendingMatch?.order_id ?? null,
    suggestedOrderCode: suggestedOrder?.order_code ?? pendingMatch?.order_code ?? null,
    matchingPaymentId,
    duplicatePaymentId,
    reasons,
  }
}

export function evaluateMomoSmsBatch(
  rawText: string,
  existingPayments: ExistingPaymentForCheck[],
  openOrders: OpenOrderForMatch[]
): EvaluatedMomoSms[] {
  const parsedList = parseMomoSmsBatch(rawText)
  // Also detect duplicates within the same pasted batch!
  const seenRefsInBatch = new Set<string>()
  return parsedList.map((parsed) => {
    const res = evaluateMomoSms(parsed, existingPayments, openOrders)
    const normRef = normalizeMomoReference(parsed.reference)
    if (normRef) {
      if (seenRefsInBatch.has(normRef) && !res.anomalyFlags.includes('duplicate_confirmed_ref')) {
        res.anomalyFlags.push('duplicate_pending_ref')
        res.riskLevel = 'danger'
        res.suggestedAction = 'flag_duplicate'
        res.reasons.push(`Référence ${parsed.reference} répétée dans le même lot collé.`)
      }
      seenRefsInBatch.add(normRef)
    }
    return res
  })
}

export { parseMomoSms, parseMomoSmsBatch, normalizeMomoReference }
