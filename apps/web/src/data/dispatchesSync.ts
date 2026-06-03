// ============================================================================
// Dispatches sync — Phase 4c-6a. Boot fetch populates db.dispatches so every
// existing selector (dispatch list, exhibition reconciliation pending count,
// transfer-in UI safety net) keeps working unchanged.
//
// Writes — repo.createDispatch + repo.acceptDispatch + repo.transferIn go
// through the API and mirror via upsertLocalDispatch here.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Dispatch } from '@/lib/types'

interface ListResponse { dispatches: Dispatch[] }

export async function refreshDispatches(): Promise<void> {
  try {
    const res = await api.get<ListResponse>('/api/dispatches?limit=2000')
    update((db) => {
      db.dispatches = res.dispatches.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[dispatches] refresh failed', e)
  }
}

export function upsertLocalDispatch(d: Dispatch): void {
  update((db) => {
    const n = strip(d)
    const i = db.dispatches.findIndex((x) => x.id === n.id)
    if (i === -1) db.dispatches.push(n)
    else db.dispatches[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
