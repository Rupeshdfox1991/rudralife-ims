// ============================================================================
// Catalog sync — SizeGrade master + SKU price master + Conversion ledger.
// One boot fetch populates `db.skus` / `db.sizeGrades` / `db.conversions` so
// every existing selector (livePrice, priceForGrade, Catalog page, Bead
// Passport "Re-graded" timeline event) keeps working unchanged.
//
// Writes — catalog mutations in repo.ts (createSKU, updateSKU, create/update/
// deleteSizeGrade) go through the API directly and mirror via the upsert
// helpers exported here. Conversion writes happen server-side inside
// convertBead — refreshConversions() picks them up on the next boot.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { SKU, SizeGrade, Conversion } from '@/lib/types'

interface SKUsRes { skus: SKU[] }
interface GradesRes { sizeGrades: SizeGrade[] }
interface ConvsRes { conversions: Conversion[] }

export async function refreshCatalog(): Promise<void> {
  try {
    const [s, g, c] = await Promise.all([
      api.get<SKUsRes>('/api/skus'),
      api.get<GradesRes>('/api/sizegrades'),
      api.get<ConvsRes>('/api/conversions'),
    ])
    update((db) => {
      db.skus = s.skus.map(strip)
      db.sizeGrades = g.sizeGrades.map(strip)
      db.conversions = c.conversions.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[catalog] refresh failed', e)
  }
}

export function upsertLocalSKU(s: SKU): void {
  update((db) => {
    const n = strip(s)
    const i = db.skus.findIndex((x) => x.id === n.id)
    if (i === -1) db.skus.push(n)
    else db.skus[i] = n
  })
}

export function upsertLocalSizeGrade(g: SizeGrade): void {
  update((db) => {
    const n = strip(g)
    const i = db.sizeGrades.findIndex((x) => x.id === n.id)
    if (i === -1) db.sizeGrades.push(n)
    else db.sizeGrades[i] = n
  })
}

export function removeLocalSizeGrade(id: string): void {
  update((db) => {
    db.sizeGrades = db.sizeGrades.filter((g) => g.id !== id)
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
