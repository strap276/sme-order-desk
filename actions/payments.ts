'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { normalizeMomoReference, parseMomoSms, parseMomoSmsBatch } from '@/lib/whatsapp/parse'

function parseAmount(value: FormDataEntryValue | null): number {
  return parseInt(String(value ?? '0').replace(/[^\d]/g, ''), 10) || 0
}

function revalidateMomoPaths(orderId?: string | null) {
  if (orderId) revalidatePath('/orders/' + orderId)
  revalidatePath('/orders')
  revalidatePath('/reconcile')
  revalidatePath('/cashbook')
  revalidatePath('/')
}

/** Adds a payment to an order (with duplicate MoMo reference guard when confirming). */
export async function addPayment(formData: FormData) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect('/login')

  const orderId = String(formData.get('order_id') ?? '')
  const amount = parseAmount(formData.get('amount_fcfa'))
  const provider = String(formData.get('provider') ?? 'mtn_momo')
  const requestedStatus = String(formData.get('status') ?? 'confirmed')
  const momo_reference = String(formData.get('momo_reference') ?? '').trim() || null
  const momo_number = String(formData.get('momo_number') ?? '').trim() || null
  const sender_name = String(formData.get('sender_name') ?? '').trim() || null
  if (!orderId || amount <= 0) return

  const { data: order } = await supabase.from('orders').select('customer_id').eq('id', orderId).maybeSingle()

  // Prevent confirming a duplicate MoMo reference; automatically mark as flagged if reused
  let status = requestedStatus
  let reconciliation_notes: string | null = null
  const normRef = normalizeMomoReference(momo_reference)
  if (normRef && status === 'confirmed') {
    const { data: existingConfirmed } = await supabase
      .from('payments')
      .select('id, order_id')
      .eq('provider', provider)
      .eq('normalized_reference', normRef)
      .eq('status', 'confirmed')
      .maybeSingle()
    if (existingConfirmed) {
      status = 'flagged'
      reconciliation_notes = `Doublon bloqué : référence ${momo_reference} déjà confirmée.`
    }
  }

  await supabase.from('payments').insert({
    order_id: orderId,
    customer_id: order?.customer_id ?? null,
    amount_fcfa: amount,
    provider,
    status,
    momo_reference,
    momo_number,
    sender_name,
    reconciliation_notes,
  })

  revalidateMomoPaths(orderId)
}

/** Confirms / fails / flags / reverses a payment. Confirmed payments drive the order balance & cashbook. */
export async function setPaymentStatus(formData: FormData) {
  const supabase = await createClient()
  const paymentId = String(formData.get('payment_id') ?? '')
  const status = String(formData.get('status') ?? 'confirmed')
  const orderId = String(formData.get('order_id') ?? '')
  const note = String(formData.get('reconciliation_notes') ?? '').trim() || null
  if (!paymentId) return

  if (status === 'confirmed') {
    const { data: current } = await supabase
      .from('payments')
      .select('provider, momo_reference, normalized_reference')
      .eq('id', paymentId)
      .maybeSingle()
    if (current?.normalized_reference) {
      const { data: existingConfirmed } = await supabase
        .from('payments')
        .select('id')
        .eq('provider', current.provider)
        .eq('normalized_reference', current.normalized_reference)
        .eq('status', 'confirmed')
        .neq('id', paymentId)
        .maybeSingle()
      if (existingConfirmed) {
        await supabase
          .from('payments')
          .update({
            status: 'flagged',
            reconciliation_notes: `Doublon détecté sur la référence ${current.momo_reference ?? current.normalized_reference}.`,
          })
          .eq('id', paymentId)
        revalidateMomoPaths(orderId)
        return
      }
    }
  }

  const patch: Record<string, unknown> = { status }
  if (note) patch.reconciliation_notes = note
  if (status === 'confirmed') patch.verified_at = new Date().toISOString()

  await supabase.from('payments').update(patch).eq('id', paymentId)
  revalidateMomoPaths(orderId)
}

/**
 * Reconciles a pasted MoMo SMS against an order OR a pending payment.
 * Handles:
 *  - Duplicate confirmed reference -> logs as 'flagged' + inbox 'duplicate' (does NOT credit order balance)
 *  - Pending payment confirmation -> updates existing 'pending' payment to 'confirmed'
 *  - New confirmed payment -> inserts 'confirmed' payment + logs SMS in momo_sms_inbox
 */
export async function reconcilePayment(formData: FormData) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect('/login')

  const orderId = String(formData.get('order_id') ?? '').trim()
  const matchingPaymentId = String(formData.get('matching_payment_id') ?? '').trim() || null
  const inboxId = String(formData.get('inbox_id') ?? '').trim() || null
  const raw_sms = String(formData.get('raw_sms') ?? '').trim() || null
  const amount = parseAmount(formData.get('amount_fcfa'))
  const provider = String(formData.get('provider') ?? 'mtn_momo')
  const momo_reference = String(formData.get('momo_reference') ?? '').trim() || null
  const momo_number = String(formData.get('momo_number') ?? '').trim() || null
  const sender_name = String(formData.get('sender_name') ?? '').trim() || null
  const forceFlag = String(formData.get('force_flag') ?? '') === '1'

  if (!orderId || amount <= 0) return

  const parsed = raw_sms ? parseMomoSms(raw_sms) : null
  const normRef = normalizeMomoReference(momo_reference)

  // Check for existing confirmed payment with same reference
  let duplicateConfirmedId: string | null = null
  if (normRef) {
    const { data: dup } = await supabase
      .from('payments')
      .select('id')
      .eq('provider', provider)
      .eq('normalized_reference', normRef)
      .eq('status', 'confirmed')
      .maybeSingle()
    if (dup && dup.id !== matchingPaymentId) {
      duplicateConfirmedId = dup.id
    }
  }

  const { data: order } = await supabase.from('orders').select('customer_id').eq('id', orderId).maybeSingle()

  let resultingPaymentId: string | null = matchingPaymentId
  let matchStatus: 'matched' | 'duplicate' | 'suspicious' = 'matched'
  const anomalyFlags: string[] = []

  if (duplicateConfirmedId || forceFlag) {
    matchStatus = duplicateConfirmedId ? 'duplicate' : 'suspicious'
    if (duplicateConfirmedId) anomalyFlags.push('duplicate_confirmed_ref')
    if (forceFlag) anomalyFlags.push('manual_flag')

    const { data: insertedFlag } = await supabase
      .from('payments')
      .insert({
        order_id: orderId,
        customer_id: order?.customer_id ?? null,
        amount_fcfa: amount,
        provider,
        status: 'flagged',
        momo_reference,
        momo_number,
        sender_name,
        raw_sms,
        sms_received_at: new Date().toISOString(),
        reconciliation_notes: duplicateConfirmedId
          ? `Tentative de réutilisation de la référence ${momo_reference}.`
          : 'Marqué suspect lors du rapprochement MoMo.',
      })
      .select('id')
      .single()
    resultingPaymentId = insertedFlag?.id ?? null
  } else if (matchingPaymentId) {
    await supabase
      .from('payments')
      .update({
        status: 'confirmed',
        amount_fcfa: amount,
        momo_reference,
        momo_number,
        sender_name,
        raw_sms,
        sms_received_at: new Date().toISOString(),
        verified_at: new Date().toISOString(),
        reconciliation_notes: 'Paiement en attente confirmé par SMS opérateur.',
      })
      .eq('id', matchingPaymentId)
  } else {
    const { data: inserted } = await supabase
      .from('payments')
      .insert({
        order_id: orderId,
        customer_id: order?.customer_id ?? null,
        amount_fcfa: amount,
        provider,
        status: 'confirmed',
        momo_reference,
        momo_number,
        sender_name,
        raw_sms,
        sms_received_at: new Date().toISOString(),
        verified_at: new Date().toISOString(),
      })
      .select('id')
      .single()
    resultingPaymentId = inserted?.id ?? null
  }

  if (inboxId) {
    await supabase
      .from('momo_sms_inbox')
      .update({
        match_status: matchStatus,
        matched_payment_id: resultingPaymentId,
        matched_order_id: orderId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', inboxId)
  } else if (raw_sms) {
    await supabase.from('momo_sms_inbox').insert({
      raw_sms,
      provider,
      sms_direction: parsed?.direction ?? 'incoming',
      amount_fcfa: amount,
      momo_reference,
      sender_name,
      sender_phone: momo_number,
      carrier_balance_fcfa: parsed?.carrier_balance_fcfa ?? null,
      sms_timestamp: new Date().toISOString(),
      match_status: matchStatus,
      anomaly_flags: anomalyFlags,
      matched_payment_id: resultingPaymentId,
      matched_order_id: orderId,
    })
  }

  revalidateMomoPaths(orderId)
}

/** Saves a batch of pasted MTN/Orange MoMo SMS into `momo_sms_inbox` with pre-computed anomaly flags. */
export async function saveSmsBatchToInbox(formData: FormData) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect('/login')

  const rawBatch = String(formData.get('raw_batch') ?? '').trim()
  if (!rawBatch) return

  const parsedList = parseMomoSmsBatch(rawBatch)
  if (parsedList.length === 0) return

  const { data: existingPayments } = await supabase
    .from('payments')
    .select('id, order_id, provider, momo_reference, normalized_reference, amount_fcfa, status')
    .limit(500)

  const seenBatchRefs = new Set<string>()
  const rows = parsedList.map((p) => {
    const normRef = normalizeMomoReference(p.reference)
    const flags: string[] = []
    let matchStatus: 'unmatched' | 'duplicate' | 'suspicious' | 'ignored' = 'unmatched'

    const refMatch = normRef
      ? (existingPayments ?? []).find((ep) => ep.normalized_reference === normRef)
      : undefined

    if (p.direction === 'outgoing') {
      flags.push('outgoing_transfer')
      matchStatus = 'ignored'
    } else if (p.direction === 'failed_notice') {
      flags.push('failed_notice')
      matchStatus = 'suspicious'
    } else if (p.direction === 'pending_notice') {
      flags.push('pending_notice_only')
    }

    if (!p.amount_fcfa) flags.push('missing_amount')
    if ((p.provider === 'mtn_momo' || p.provider === 'orange_money') && !normRef) {
      flags.push('missing_reference')
      if (matchStatus === 'unmatched') matchStatus = 'suspicious'
    }

    if (normRef) {
      if (seenBatchRefs.has(normRef)) {
        flags.push('duplicate_in_batch')
        matchStatus = 'duplicate'
      } else if (refMatch?.status === 'confirmed') {
        flags.push('duplicate_confirmed_ref')
        matchStatus = 'duplicate'
      } else if (refMatch?.status === 'pending' && p.direction === 'incoming') {
        flags.push('confirms_pending_payment')
      }
      seenBatchRefs.add(normRef)
    }

    return {
      raw_sms: p.raw,
      provider: p.provider,
      sms_direction: p.direction,
      amount_fcfa: p.amount_fcfa,
      momo_reference: p.reference,
      sender_name: p.sender_name,
      sender_phone: p.phone,
      carrier_balance_fcfa: p.carrier_balance_fcfa,
      sms_timestamp: new Date().toISOString(),
      match_status: matchStatus,
      anomaly_flags: flags,
      matched_payment_id: refMatch?.id ?? null,
      matched_order_id: refMatch?.order_id ?? null,
    }
  })

  await supabase.from('momo_sms_inbox').insert(rows)
  revalidatePath('/reconcile')
  revalidatePath('/')
}

/** Updates an inbox SMS row status (e.g., mark suspicious or ignore). */
export async function updateInboxSmsStatus(formData: FormData) {
  const supabase = await createClient()
  const inboxId = String(formData.get('inbox_id') ?? '').trim()
  const matchStatus = String(formData.get('match_status') ?? 'ignored').trim()
  if (!inboxId) return

  await supabase
    .from('momo_sms_inbox')
    .update({ match_status: matchStatus, updated_at: new Date().toISOString() })
    .eq('id', inboxId)

  revalidatePath('/reconcile')
  revalidatePath('/')
}
