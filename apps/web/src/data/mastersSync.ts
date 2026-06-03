// ============================================================================
// Masters sync — pulls vendors + locations from the API into the in-memory
// store so legacy reads (db.vendors, db.locations) see live data. Mutations
// in repo.ts call the API directly and mirror back via the upsert helpers.
//
// Same pattern as customersSync.ts; kept in a single file because vendors and
// locations are always loaded together at boot.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Vendor, Location } from '@/lib/types'

interface VendorsRes { vendors: Vendor[] }
interface LocationsRes { locations: Location[] }

export async function refreshMasters(): Promise<void> {
  try {
    const [v, l] = await Promise.all([
      api.get<VendorsRes>('/api/vendors'),
      api.get<LocationsRes>('/api/locations', { query: { includeInactive: '1' } }),
    ])
    update((db) => {
      db.vendors = v.vendors.map(stripMongoId)
      db.locations = l.locations.map(stripMongoId)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[masters] refresh failed', e)
  }
}

export function upsertLocalVendor(v: Vendor): void {
  update((db) => {
    const n = stripMongoId(v)
    const i = db.vendors.findIndex((x) => x.id === n.id)
    if (i === -1) db.vendors.push(n)
    else db.vendors[i] = n
  })
}

export function removeLocalVendor(id: string): void {
  update((db) => {
    db.vendors = db.vendors.filter((v) => v.id !== id)
  })
}

export function upsertLocalLocation(l: Location): void {
  update((db) => {
    const n = stripMongoId(l)
    const i = db.locations.findIndex((x) => x.id === n.id)
    if (i === -1) db.locations.push(n)
    else db.locations[i] = n
  })
}

function stripMongoId<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
