// ============================================================================
// Discrepancies sync — Phase 4c-5a. Boot fetch populates db.discrepancies so
// every selector (open-disc on Reconciliation, exhibition reconciliation
// counts, photo evidence display) keeps working unchanged.
//
// Writes — repo.reportDiscrepancy + repo.approveDiscrepancy go through the
// API and mirror via upsertLocalDiscrepancy here.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Discrepancy } from '@/lib/types'

interface ListResponse { discrepancies: Discrepancy[] }

export async function refreshDiscrepancies(): Promise<void> {
  try {
    const res = await api.get<ListResponse>('/api/discrepancies?limit=2000')
    update((db) => {
      db.discrepancies = res.discrepancies.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[discrepancies] refresh failed', e)
  }
}

export function upsertLocalDiscrepancy(d: Discrepancy): void {
  update((db) => {
    const n = strip(d)
    const i = db.discrepancies.findIndex((x) => x.id === n.id)
    if (i === -1) db.discrepancies.push(n)
    else db.discrepancies[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
