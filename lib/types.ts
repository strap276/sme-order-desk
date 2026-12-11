export type Business = {
  id: string
  name: string
  country: string
  currency: string
  whatsapp_number: string | null
  momo_mtn_number: string | null
  momo_orange_number: string | null
}

export type Customer = {
  id: string
  owner_id: string
  name: string
  phone: string | null
  whatsapp_handle: string | null
  momo_provider: string | null
  momo_number: string | null
  zone: string | null
  notes: string | null
  credit_limit_fcfa: number
  last_reminded_at: string | null
}

export type CustomerCreditAging = {
  customer_id: string
  owner_id: string
  name: string
  phone: string | null
  whatsapp_handle: string | null
  momo_provider: string | null
  momo_number: string | null
  zone: string | null
  credit_limit_fcfa: number
  last_reminded_at: string | null
  total_debit_fcfa: number
  total_credit_fcfa: number
  balance_fcfa: number
  bucket_0_7_fcfa: number
  bucket_8_30_fcfa: number
  bucket_30_plus_fcfa: number
  overdue_fcfa: number
  oldest_unpaid_days: number
  last_activity_at: string | null
}

export type Product = {
  id: string
  owner_id: string
  name: string
  sku: string | null
  unit: string
  unit_price_fcfa: number
  stock_qty: number
  low_stock_threshold: number
  is_active: boolean
}

export type Order = {
  id: string
  owner_id: string
  order_code: string
  customer_id: string | null
  channel: string
  status: string
  payment_status: string
  subtotal_fcfa: number
  delivery_fee_fcfa: number
  discount_fcfa: number
  total_fcfa: number
  amount_paid_fcfa: number
  balance_fcfa: number
  delivery_address: string | null
  delivery_zone: string | null
  rider_name: string | null
  raw_message: string | null
  notes: string | null
  created_at: string
}

/**
 * Order row with the customer name joined in (PostgREST `customers(name)`).
 * Declared explicitly because many-to-one join cardinality cannot be inferred
 * without generated database types.
 */
export type OrderListRow = {
  id: string
  order_code: string
  status: string
  payment_status: string
  channel?: string
  total_fcfa: number
  balance_fcfa: number
  created_at: string
  customers: { name: string } | null
}

/** Full order row plus its joined customer, as loaded on the order detail page. */
export type OrderDetail = Order & {
  customers: {
    name: string
    phone: string | null
    momo_provider: string | null
    momo_number: string | null
    zone: string | null
  } | null
}

export type OrderItem = {
  id: string
  order_id: string
  product_id: string | null
  name_snapshot: string
  qty: number
  unit_price_fcfa: number
  line_total_fcfa: number
}

export type Payment = {
  id: string
  order_id: string | null
  customer_id: string | null
  amount_fcfa: number
  provider: string
  momo_reference: string | null
  momo_number: string | null
  status: string
  raw_sms: string | null
  paid_at: string
}

export type CreditLedgerEntry = {
  id: string
  customer_id: string
  order_id: string | null
  entry_type: 'debit' | 'credit'
  amount_fcfa: number
  balance_after_fcfa: number | null
  due_date: string | null
  payment_method: string | null
  reference: string | null
  note: string | null
  created_at: string
}

export type CashbookEntry = {
  id: string
  owner_id: string
  entry_date: string
  direction: 'in' | 'out'
  category: string
  payment_method: string
  amount_fcfa: number
  reference: string | null
  counterparty: string | null
  note: string | null
  order_id: string | null
  customer_id: string | null
  payment_id: string | null
  credit_ledger_id: string | null
  created_at: string
}
