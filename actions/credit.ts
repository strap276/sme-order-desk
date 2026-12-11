'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

function parseAmount(value: FormDataEntryValue | null): number {
  return parseInt(String(value ?? '0').replace(/[^\d]/g, ''), 10) || 0
}

export async function addCreditEntry(formData: FormData) {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect('/login')

  const customerId = String(formData.get('customer_id') ?? '').trim()
  const entryType = String(formData.get('entry_type') ?? 'credit') === 'debit' ? 'debit' : 'credit'
  const amount = parseAmount(formData.get('amount_fcfa'))
  const paymentMethod =
    String(formData.get('payment_method') ?? '').trim() ||
    (entryType === 'debit' ? 'credit_sale' : 'cash')
  const dueDate = entryType === 'debit' ? String(formData.get('due_date') ?? '').trim() || null : null
  const reference = String(formData.get('reference') ?? '').trim() || null
  const note =
    String(formData.get('note') ?? '').trim() ||
    (entryType === 'debit' ? 'Vente à crédit' : 'Remboursement')

  if (!customerId || amount <= 0) return

  await supabase.from('credit_ledger').insert({
    customer_id: customerId,
    entry_type: entryType,
    amount_fcfa: amount,
    due_date: dueDate,
    payment_method: paymentMethod,
    reference,
    note,
  })

  revalidatePath('/customers')
  revalidatePath(`/customers/${customerId}`)
  revalidatePath('/cashbook')
  revalidatePath('/')
}

export async function updateCustomerCreditLimit(formData: FormData) {
  const supabase = await createClient()
  const customerId = String(formData.get('customer_id') ?? '').trim()
  const limit = Math.max(0, parseAmount(formData.get('credit_limit_fcfa')))
  if (!customerId) return

  await supabase
    .from('customers')
    .update({ credit_limit_fcfa: limit, updated_at: new Date().toISOString() })
    .eq('id', customerId)

  revalidatePath('/customers')
  revalidatePath(`/customers/${customerId}`)
}

export async function markCustomerReminded(formData: FormData) {
  const supabase = await createClient()
  const customerId = String(formData.get('customer_id') ?? '').trim()
  if (!customerId) return

  await supabase
    .from('customers')
    .update({ last_reminded_at: new Date().toISOString() })
    .eq('id', customerId)

  revalidatePath('/customers')
  revalidatePath(`/customers/${customerId}`)
}
