// ============================================================================
// Exhibitions sync — Phase 4c-4. Boot fetch populates db.exhibitions +
// db.exhibitionExpenses so every selector (verifyExhibitionCode,
// exhibitionStock, exhibitionExpenseTotals, exhibitionReconciliation) keeps
// working unchanged.
//
// Writes — createExhibition / updateExhibition / deleteExhibition / close /
// reopen / setRecommenderCode / add+update+deleteExhibitionExpense in repo.ts
// go through the API and mirror via the upsert helpers exported here.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Exhibition, ExhibitionExpense } from '@/lib/types'

interface ExhibitionsRes { exhibitions: Exhibition[] }
interface ExpensesRes { exhibitionExpenses: ExhibitionExpense[] }

export async function refreshExhibitions(): Promise<void> {
  try {
    const [e, x] = await Promise.all([
      api.get<ExhibitionsRes>('/api/exhibitions'),
      api.get<ExpensesRes>('/api/exhibition-expenses'),
    ])
    update((db) => {
      db.exhibitions = e.exhibitions.map(strip)
      db.exhibitionExpenses = x.exhibitionExpenses.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[exhibitions] refresh failed', e)
  }
}

export function upsertLocalExhibition(e: Exhibition): void {
  update((db) => {
    const n = strip(e)
    const i = db.exhibitions.findIndex((x) => x.id === n.id)
    if (i === -1) db.exhibitions.push(n)
    else db.exhibitions[i] = n
  })
}

export function removeLocalExhibition(id: string): void {
  update((db) => {
    db.exhibitions = db.exhibitions.filter((e) => e.id !== id)
  })
}

export function upsertLocalExpense(x: ExhibitionExpense): void {
  update((db) => {
    const n = strip(x)
    const i = db.exhibitionExpenses.findIndex((e) => e.id === n.id)
    if (i === -1) db.exhibitionExpenses.push(n)
    else db.exhibitionExpenses[i] = n
  })
}

export function removeLocalExpense(id: string): void {
  update((db) => {
    db.exhibitionExpenses = db.exhibitionExpenses.filter((e) => e.id !== id)
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
