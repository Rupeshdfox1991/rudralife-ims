// ============================================================================
// Sales sync — bills + payments are now owned by the API (Phase 4b). This
// module pulls every sale on boot and writes them into db.sales so every
// legacy selector (salesStats, customerLedger, billPaymentStatus, every Bills
// list, exhibitionReconciliation, etc.) keeps working unchanged.
//
// Mutations (createSale, addPayment, clearChequePayment, bouncePayment in
// repo.ts) go through the API directly and then mirror the result here.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Sale } from '@/lib/types'

interface ListResponse { sales: Sale[] }

/** Fetch every sale and replace the in-memory cache. */
export async function refreshSales(): Promise<void> {
  try {
    const res = await api.get<ListResponse>('/api/sales?limit=2000')
    update((db) => {
      db.sales = res.sales.map(normalise)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[sales] refresh failed', e)
  }
}

/** Mirror a server-confirmed sale into the local cache (upsert by id). */
export function upsertLocalSale(s: Sale): void {
  update((db) => {
    const n = normalise(s)
    const i = db.sales.findIndex((x) => x.id === n.id)
    if (i === -1) db.sales.push(n)
    else db.sales[i] = n
  })
}

// Top-level Sale carries `_id` + `id` virtual. Embedded subdocs (SaleLine,
// Payment, SaleEdit, ShipmentEvent, etc.) declare `_id: false` so they round-
// trip cleanly with their own custom `id` field — no recursion needed.
function normalise(s: Sale & { _id?: string }): Sale {
  const { _id: drop, ...rest } = s as Sale & { _id?: string }
  void drop
  return { ...rest, id: s.id ?? (s as { _id: string })._id }
}
