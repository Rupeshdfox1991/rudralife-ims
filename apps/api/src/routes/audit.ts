// ============================================================================
// /api/audit — read-only audit log. The web's Audit page consumes this with
// time-range + action + actor filters. Write side is internal — every repo
// action emits an AuditLog row server-side.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'

export async function auditRoutes(app: FastifyInstance) {
  app.get('/audit', { preHandler: [requirePerm('audit.view')] }, async (req) => {
    const q = req.query as { action?: string; entityKind?: string; entityId?: string; actorUserId?: string; from?: string; to?: string; limit?: string }
    const filter: Record<string, unknown> = {}
    if (q.action) filter.action = q.action
    if (q.entityKind) filter.entityKind = q.entityKind
    if (q.entityId) filter.entityId = q.entityId
    if (q.actorUserId) filter.actorUserId = q.actorUserId
    if (q.from || q.to) {
      const range: Record<string, Date> = {}
      if (q.from) range.$gte = new Date(q.from)
      if (q.to) range.$lte = new Date(q.to)
      filter.createdAt = range
    }
    const limit = Math.min(5000, Number(q.limit ?? 2000))
    const rows = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(limit)
    return { audit: rows.map((r) => r.toJSON()) }
  })
}
