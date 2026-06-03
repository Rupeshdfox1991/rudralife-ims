// ============================================================================
// ImportBatch sync — Phase 4c-6c. Boot fetch populates db.importBatches so the
// /import page's "Recent imports" list renders without a refetch.
//
// Writes — repo.importCustomers / importLegacyBeads / undoImportBatch — all
// go through the API and mirror via upsertLocalImportBatch here. Cross-
// collection effects (Customers / Beads / Certificates / Movements / Vendors
// / Lots / PurchaseBatches) are background-refreshed by the caller.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { ImportBatch } from '@/lib/types'

interface ListResponse { importBatches: ImportBatch[] }

export async function refreshImportBatches(): Promise<void> {
  try {
    const res = await api.get<ListResponse>('/api/import-batches')
    update((db) => {
      db.importBatches = res.importBatches.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[imports] refresh failed', e)
  }
}

export function upsertLocalImportBatch(b: ImportBatch): void {
  update((db) => {
    const n = strip(b)
    const i = db.importBatches.findIndex((x) => x.id === n.id)
    if (i === -1) db.importBatches.push(n)
    else db.importBatches[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
