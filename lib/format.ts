export function fcfa(amount: number | null | undefined): string {
  const n = Number(amount ?? 0)
  if (!Number.isFinite(n)) return '0 FCFA'
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' FCFA'
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d)
}

export function shortDay(value: string | null | undefined): string {
  if (!value) return ''
  const d = new Date(value.length === 10 ? `${value}T12:00:00` : value)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }).format(d)
}

export const ORDER_STATUSES = ['new', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled', 'returned'] as const

export const ORDER_STATUS_LABELS: Record<string, string> = {
  new: 'Nouvelle',
  confirmed: 'Confirmée',
  packed: 'Emballée',
  out_for_delivery: 'En livraison',
  delivered: 'Livrée',
  cancelled: 'Annulée',
  returned: 'Retournée',
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: 'Non payé',
  partial: 'Partiel',
  paid: 'Payé',
  refunded: 'Remboursé',
}

export const PROVIDER_LABELS: Record<string, string> = {
  mtn_momo: 'MTN MoMo',
  orange_money: 'Orange Money',
  cash: 'Espèces',
  bank_transfer: 'Virement',
  credit_sale: 'Vente à crédit',
  adjustment: 'Ajustement',
  other: 'Autre',
}

export const PAYMENT_TX_LABELS: Record<string, string> = {
  pending: 'En attente',
  confirmed: 'Confirmé',
  failed: 'Échoué',
  reversed: 'Annulé',
  flagged: 'Suspect / Bloqué',
}

export const SMS_MATCH_STATUS_LABELS: Record<string, string> = {
  unmatched: 'À rapprocher',
  matched: 'Rapproché',
  duplicate: 'Doublon détecté',
  suspicious: 'Suspect',
  ignored: 'Ignoré',
}

export const SMS_DIRECTION_LABELS: Record<string, string> = {
  incoming: 'Reçu',
  pending_notice: 'Avis en attente',
  failed_notice: 'Échec opérateur',
  outgoing: 'Sortant',
  unknown: 'Non classé',
}

export const CASHBOOK_IN_CATEGORIES = [
  'sale_cash',
  'sale_momo',
  'credit_repayment',
  'other',
] as const

export const CASHBOOK_OUT_CATEGORIES = [
  'stock_purchase',
  'transport_delivery',
  'momo_fees',
  'rent_utilities',
  'salary_allowance',
  'owner_draw',
  'other',
] as const

export const CASHBOOK_CATEGORY_LABELS: Record<string, string> = {
  sale_cash: 'Vente espèces',
  sale_momo: 'Vente Mobile Money',
  credit_repayment: 'Remboursement crédit',
  stock_purchase: 'Achat marchandise / stock',
  transport_delivery: 'Transport / Coursier',
  momo_fees: 'Frais retrait MoMo / OM',
  rent_utilities: 'Loyer / Eau / ENEO',
  salary_allowance: 'Salaire / Ration',
  owner_draw: 'Prélèvement gérant',
  other: 'Autre',
}
