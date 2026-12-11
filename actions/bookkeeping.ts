'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

function parseAmount(value: FormDataEntryValue | null): number {
  return parseInt(String(value ?? '0').replace(/[^\d]/g, ''), 10) || 0
}

export async function addCashbookEntry(formData: FormData) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect('/login')

  const entryDate = String(formData.get('entry_date') ?? '').trim() || new Date().toISOString().slice(0, 10)
  const direction = String(formData.get('direction') ?? 'out') === 'in' ? 'in' : 'out'
  const category = String(formData.get('category') ?? (direction === 'in' ? 'sale_cash' : 'stock_purchase')).trim()
  const paymentMethod = String(formData.get('payment_method') ?? 'cash').trim()
  const amount = parseAmount(formData.get('amount_fcfa'))
  const reference = String(formData.get('reference') ?? '').trim() || null
  const counterparty = String(formData.get('counterparty') ?? '').trim() || null
  const note = String(formData.get('note') ?? '').trim() || null

  if (amount <= 0) return

  await supabase.from('cashbook_entries').insert({
    entry_date: entryDate,
    direction,
    category,
    payment_method: paymentMethod,
    amount_fcfa: amount,
    reference,
    counterparty,
    note,
  })

  revalidatePath('/cashbook')
  revalidatePath('/')
}

export async function deleteCashbookEntry(formData: FormData) {
  const supabase = await createClient()
  const entryId = String(formData.get('entry_id') ?? '').trim()
  if (!entryId) return

  // Only allow deleting manual rows (not auto-synced payment/credit ledger rows)
  await supabase
    .from('cashbook_entries')
    .delete()
    .eq('id', entryId)
    .is('payment_id', null)
    .is('credit_ledger_id', null)

  revalidatePath('/cashbook')
  revalidatePath('/')
}

export async function updateBusinessSettings(formData: FormData) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect('/login')

  const name = String(formData.get('name') ?? '').trim() || 'Ma Boutique'
  const country = String(formData.get('country') ?? 'CM').trim() || 'CM'
  const whatsappNumber = String(formData.get('whatsapp_number') ?? '').trim() || null
  const momoMtnNumber = String(formData.get('momo_mtn_number') ?? '').trim() || null
  const momoOrangeNumber = String(formData.get('momo_orange_number') ?? '').trim() || null

  await supabase
    .from('businesses')
    .upsert({
      id: userData.user.id,
      name,
      country,
      whatsapp_number: whatsappNumber,
      momo_mtn_number: momoMtnNumber,
      momo_orange_number: momoOrangeNumber,
      updated_at: new Date().toISOString(),
    })

  revalidatePath('/settings')
  revalidatePath('/customers')
  revalidatePath('/')
}
