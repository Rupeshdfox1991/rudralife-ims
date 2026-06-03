// ============================================================================
// Customer sync — the customer master is now owned by the API. This module
// pulls the full list on demand and writes it into the existing in-memory
// store (db.customers) so every legacy selector that does
// `db.customers.find(...)` keeps working unchanged.
//
// Mutations (createCustomer / updateCustomer in repo.ts) go through the API
// directly and then mirror the result into the local store.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Customer } from '@/lib/types'

interface ListResponse { customers: Customer[] }

/** Fetch every customer and replace the in-memory cache with the server list. */
export async function refreshCustomers(): Promise<void> {
  try {
    const res = await api.get<ListResponse>('/api/customers')
    update((db) => {
      db.customers = res.customers.map((c) => normalise(c))
    })
  } catch (e) {
    // 401 means the user isn't signed in yet — the AuthProvider will sync later.
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[customers] refresh failed', e)
  }
}

/** Mirror a server-confirmed customer into the local cache (upsert by id). */
export function upsertLocalCustomer(c: Customer): void {
  update((db) => {
    const normalised = normalise(c)
    const i = db.customers.findIndex((x) => x.id === normalised.id)
    if (i === -1) db.customers.push(normalised)
    else db.customers[i] = normalised
  })
}

// The server returns customers with `_id` + `id` (virtual). Use `id` everywhere
// the web code already expects it; drop the Mongoose-only fields.
function normalise(c: Customer & { _id?: string }): Customer {
  const { _id: _drop, ...rest } = c as Customer & { _id?: string }
  void _drop
  return { ...rest, id: c.id ?? (c as { _id: string })._id }
}
