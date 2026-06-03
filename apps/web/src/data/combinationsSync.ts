// ============================================================================
// Combinations sync — Phase 4c-3b. Boot fetch populates `db.combinations` so
// every existing selector (standaloneProducts, exhibitionStock,
// exhibitionReconciliation, broken-product report) keeps working unchanged.
//
// Writes — createCombination / createStandaloneProduct / breakStandaloneProduct
// / breakCombination in repo.ts all go through the API and mirror via
// upsertLocalCombination here.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Combination } from '@/lib/types'

interface ListResponse { combinations: Combination[] }

export async function refreshCombinations(): Promise<void> {
  try {
    const res = await api.get<ListResponse>('/api/combinations?limit=2000')
    update((db) => {
      db.combinations = res.combinations.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[combinations] refresh failed', e)
  }
}

export function upsertLocalCombination(c: Combination): void {
  update((db) => {
    const n = strip(c)
    const i = db.combinations.findIndex((x) => x.id === n.id)
    if (i === -1) db.combinations.push(n)
    else db.combinations[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
