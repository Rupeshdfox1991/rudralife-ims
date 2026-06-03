// ============================================================================
// /api/movements — read-only. The Bead Passport timeline + Bead Movements
// report + Reconciliation page all consume this. Write side is internal —
// every state-changing repo action emits a Movement as a side-effect.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { Movement } from '../models/Movement.js'
import { requirePerm } from '../middleware/auth.js'

export async function movementsRoutes(app: FastifyInstance) {
  app.get('/movements', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const q = req.query as { entityKind?: string; entityId?: string; type?: string; limit?: string }
    const filter: Record<string, unknown> = {}
    if (q.entityKind) filter.entityKind = q.entityKind
    if (q.entityId) filter.entityId = q.entityId
    if (q.type) filter.type = q.type
    const limit = Math.min(10000, Number(q.limit ?? 10000))
    // Newest first by default; the report layer re-sorts when needed.
    const rows = await Movement.find(filter).sort({ createdAt: -1 }).limit(limit)
    return { movements: rows.map((m) => m.toJSON()) }
  })
}
