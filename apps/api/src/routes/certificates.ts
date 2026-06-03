// ============================================================================
// /api/certificates — read-only for now. Cert creation happens server-side as
// part of certifyBeads (Phase 4c). The Bead Detail card needs the cert params
// + images, hence the lookup route.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { Certificate } from '../models/Certificate.js'
import { requirePerm } from '../middleware/auth.js'

export async function certificatesRoutes(app: FastifyInstance) {
  app.get('/certificates/:id', { preHandler: [requirePerm('inventory.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const cert = await Certificate.findById(id)
    if (!cert) return reply.code(404).send({ error: 'Certificate not found.' })
    return { certificate: cert.toJSON() }
  })

  app.get('/certificates', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const q = req.query as { beadId?: string }
    const filter: Record<string, unknown> = {}
    if (q.beadId) filter.beadId = q.beadId
    const certs = await Certificate.find(filter).sort({ issuedAt: -1 }).limit(2000)
    return { certificates: certs.map((c) => c.toJSON()) }
  })
}
