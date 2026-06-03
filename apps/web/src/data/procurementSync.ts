// ============================================================================
// Procurement sync — batches + lots from the API into the in-memory store.
// Same pattern as customersSync / mastersSync. Lots reference batches +
// vendors + locations which are all already API-backed.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { PurchaseBatch, Lot } from '@/lib/types'

interface BatchesRes { batches: PurchaseBatch[] }
interface LotsRes { lots: Lot[] }

export async function refreshProcurement(): Promise<void> {
  try {
    const [b, l] = await Promise.all([
      api.get<BatchesRes>('/api/batches'),
      api.get<LotsRes>('/api/lots'),
    ])
    update((db) => {
      db.batches = b.batches.map(strip)
      db.lots = l.lots.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[procurement] refresh failed', e)
  }
}

export function removeLocalBatch(batchId: string): void {
  update((db) => {
    db.batches = db.batches.filter((b) => b.id !== batchId)
    // The lots were cascade-deleted server-side; drop them locally too so the
    // procurement view doesn't render orphaned tiles after a delete.
    db.lots = db.lots.filter((l) => l.batchId !== batchId)
  })
}

export function upsertLocalBatch(b: PurchaseBatch): void {
  update((db) => {
    const n = strip(b)
    const i = db.batches.findIndex((x) => x.id === n.id)
    if (i === -1) db.batches.push(n)
    else db.batches[i] = n
  })
}

export function upsertLocalLot(l: Lot): void {
  update((db) => {
    const n = strip(l)
    const i = db.lots.findIndex((x) => x.id === n.id)
    if (i === -1) db.lots.push(n)
    else db.lots[i] = n
  })
}

export function upsertLocalLots(lots: Lot[]): void {
  update((db) => {
    const stripped = lots.map(strip)
    stripped.forEach((nl) => {
      const i = db.lots.findIndex((x) => x.id === nl.id)
      if (i === -1) db.lots.push(nl)
      else db.lots[i] = nl
    })
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
