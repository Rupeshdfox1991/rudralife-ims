// ============================================================================
// Users sync — Phase 4c-6d (final mop-up). The seed already populates
// db.users on first boot; this module pulls the live list from the API on
// refresh and mirrors createUser/updateUser results into the local cache.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { User } from '@/lib/types'

interface ListResponse { users: User[] }

export async function refreshUsers(opts?: { includeInactive?: boolean; includeDeleted?: boolean }): Promise<void> {
  try {
    const params = new URLSearchParams()
    if (opts?.includeInactive) params.set('includeInactive', '1')
    if (opts?.includeDeleted) params.set('includeDeleted', '1')
    const q = params.toString()
    const res = await api.get<ListResponse>(`/api/users${q ? `?${q}` : ''}`)
    update((db) => {
      db.users = res.users.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[users] refresh failed', e)
  }
}

export function removeLocalUser(id: string): void {
  update((db) => {
    db.users = db.users.filter((u) => u.id !== id)
  })
}

export function upsertLocalUser(u: User): void {
  update((db) => {
    const n = strip(u)
    const i = db.users.findIndex((x) => x.id === n.id)
    if (i === -1) db.users.push(n)
    else db.users[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
