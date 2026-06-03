// ============================================================================
// Beads + certificates + movements + audit sync. Single boot fetch populates
// db.beads / db.certificates / db.movements / db.audit so every legacy
// selector (beadPassport, exhibitionReconciliation, beadMovements report,
// audit log page) keeps working unchanged.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Bead, Certificate, Movement, AuditLog } from '@/lib/types'

interface BeadsRes { beads: Bead[] }
interface CertsRes { certificates: Certificate[] }
interface MovementsRes { movements: Movement[] }
interface AuditRes { audit: AuditLog[] }

export async function refreshBeads(): Promise<void> {
  try {
    const [b, c, m, a] = await Promise.all([
      api.get<BeadsRes>('/api/beads'),
      api.get<CertsRes>('/api/certificates'),
      api.get<MovementsRes>('/api/movements'),
      api.get<AuditRes>('/api/audit'),
    ])
    update((db) => {
      db.beads = b.beads.map(strip)
      db.certificates = c.certificates.map(strip)
      db.movements = m.movements.map(strip)
      db.audit = a.audit.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[beads] refresh failed', e)
  }
}

export function upsertLocalBead(b: Bead): void {
  update((db) => {
    const n = strip(b)
    const i = db.beads.findIndex((x) => x.id === n.id)
    if (i === -1) db.beads.push(n)
    else db.beads[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
