// ============================================================================
// Discrepancies — Phase 4c-5a. Missing / broken / damaged bead reports.
//
//   GET    /api/discrepancies                 — list (?status= ?exhibitionId= ?beadId=)
//   POST   /api/discrepancies                 — report (flips bead state, writes Movement + Audit)
//   POST   /api/discrepancies/:id/approve     — super-admin sign-off
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Discrepancy } from '../models/Discrepancy.js'
import { Bead } from '../models/Bead.js'
import { Exhibition } from '../models/Exhibition.js'
import { Location } from '../models/Location.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm, requireAuth } from '../middleware/auth.js'

const ReportBody = z.object({
  beadId: z.string().min(1),
  type: z.enum(['missing', 'broken', 'damaged']),
  reason: z.string().min(1, 'Reason is required.'),
  imageUrls: z.array(z.string()).optional(),
  responsibleUserId: z.string().optional(),
  locationId: z.string().optional(),
  exhibitionId: z.string().optional(),
})

const ListQuery = z.object({
  status: z.enum(['open', 'approved', 'resolved', 'written_off']).optional(),
  exhibitionId: z.string().optional(),
  beadId: z.string().optional(),
  limit: z.string().optional(),
})

export async function discrepanciesRoutes(app: FastifyInstance) {
  app.get('/discrepancies', { preHandler: [requireAuth] }, async (req) => {
    const parsed = ListQuery.safeParse(req.query)
    if (!parsed.success) return { discrepancies: [] }
    const q = parsed.data
    const filter: Record<string, unknown> = {}
    if (q.status) filter.status = q.status
    if (q.exhibitionId) filter.exhibitionId = q.exhibitionId
    if (q.beadId) filter.beadId = q.beadId
    // Users without reconciliation.manage see only reports they're personally
    // attached to — either as the original reporter OR as the responsible
    // person. The responsible person needs to see the record so they can add
    // context (CCTV findings, customer follow-up notes) before founder review.
    if (!req.user!.hasPermission('reconciliation.manage')) {
      filter.$or = [
        { reportedByUserId: req.user!._id },
        { responsibleUserId: req.user!._id },
      ]
    }
    const limit = Math.min(5000, Number(q.limit ?? 2000))
    const disc = await Discrepancy.find(filter).sort({ createdAt: -1 }).limit(limit)
    return { discrepancies: disc.map((d) => d.toJSON()) }
  })

  // Report — universal entry point. Caller passes locationId (store flow) OR
  // exhibitionId (on-site exhibition flow); the server fills the other side
  // by resolving the bead's location → exhibition or vice versa.
  // Report — universal entry point. Any authenticated user can raise a
  // discrepancy from where they're standing: exhibition team at the booth,
  // store team at the shelf, inspection team in the bay. The reporter's
  // identity is captured on the Discrepancy + Movement + AuditLog rows so the
  // accountability trail is intact regardless of role.
  app.post('/discrepancies', { preHandler: [requireAuth] }, async (req, reply) => {
    const parsed = ReportBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const bead = await Bead.findById(input.beadId)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })

    // Resolve the exhibition ↔ location pair so reads/filters across the
    // central reconciliation tab + exhibition reconciliation tab agree.
    let resolvedLocationId = input.locationId
    let resolvedExhibitionId = input.exhibitionId
    if (input.exhibitionId && !input.locationId) {
      const ex = await Exhibition.findById(input.exhibitionId)
      if (ex) resolvedLocationId = ex.locationId
    }
    if (!resolvedLocationId) resolvedLocationId = bead.locationId
    if (!resolvedExhibitionId && resolvedLocationId) {
      const loc = await Location.findById(resolvedLocationId)
      if (loc?.type === 'exhibition' && loc.exhibitionId) resolvedExhibitionId = loc.exhibitionId as string
    }

    const disc = await Discrepancy.create({
      beadId: input.beadId,
      type: input.type,
      reason: input.reason,
      imageUrls: input.imageUrls ?? [],
      responsibleUserId: input.responsibleUserId,
      locationId: resolvedLocationId,
      exhibitionId: resolvedExhibitionId,
      status: 'open',
      reportedByUserId: actorId,
    })

    // Flip bead state. 'damaged' is grouped with 'broken' for state purposes
    // (the discrepancy carries the finer-grained type).
    bead.state = input.type === 'missing' ? 'missing' : 'broken'
    await bead.save()
    await Movement.create({
      entityKind: 'bead', entityId: bead._id, type: 'discrepancy',
      toState: input.type === 'missing' ? 'missing' : 'broken',
      byUserId: actorId, reason: input.reason,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'discrepancy.report',
      entityKind: 'discrepancy', entityId: disc._id,
      reason: input.reason,
      meta: { type: input.type, locationId: resolvedLocationId, exhibitionId: resolvedExhibitionId },
    })
    return reply.code(201).send({ discrepancy: disc.toJSON() })
  })

  // PATCH — edit an OPEN discrepancy. Clerical fixes (typo, wrong responsible
  // person, expand the reason) need a path that doesn't require deleting and
  // re-reporting. Editable only while open — once the founder has approved the
  // write-off the original reason is locked. Every edit captures the before/
  // after diff + a mandatory edit-reason on the audit log so the trail is
  // preserved (the original creation row stays unchanged).
  app.patch('/discrepancies/:id', { preHandler: [requireAuth] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const EditBody = z.object({
      reason: z.string().min(1).optional(),
      responsibleUserId: z.union([z.string(), z.null()]).optional(),
      editReason: z.string().min(1, 'Edit reason is required.'),
    }).refine((d) => d.reason !== undefined || d.responsibleUserId !== undefined, {
      message: 'Provide at least one field to change.',
    })
    const parsed = EditBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const disc = await Discrepancy.findById(id)
    if (!disc) return reply.code(404).send({ error: 'Discrepancy not found.' })
    // Permissive edit rule: anyone with `reconciliation.manage` (founder /
    // admin / warehouse manager) can edit any open report; the field reporter
    // OR the person tagged as responsible can also edit. The responsible
    // person edits so they can clarify the record (e.g. "CCTV review shows
    // the bead was taken by …") before founder review. Every edit lands on
    // the audit log so accountability stays intact.
    const isReporter = String(disc.reportedByUserId) === String(req.user!._id)
    const isResponsible = disc.responsibleUserId != null && String(disc.responsibleUserId) === String(req.user!._id)
    const canManage = req.user!.hasPermission('reconciliation.manage')
    if (!isReporter && !isResponsible && !canManage) {
      return reply.code(403).send({ error: 'You can only edit discrepancies you reported or were tagged responsible for.' })
    }
    if (disc.status !== 'open') return reply.code(409).send({ error: 'This discrepancy is already closed — reasons are locked after founder approval.' })
    const before = {
      reason: disc.reason,
      responsibleUserId: disc.responsibleUserId ?? null,
    }
    if (input.reason !== undefined) disc.reason = input.reason
    if (input.responsibleUserId !== undefined) disc.responsibleUserId = (input.responsibleUserId ?? undefined) as string | undefined
    await disc.save()
    const after = {
      reason: disc.reason,
      responsibleUserId: disc.responsibleUserId ?? null,
    }
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'discrepancy.edit',
      entityKind: 'discrepancy', entityId: id,
      reason: input.editReason,
      meta: { before, after, editReason: input.editReason },
    })
    return { discrepancy: disc.toJSON() }
  })

  app.post('/discrepancies/:id/approve', { preHandler: [requirePerm('reconciliation.approve')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    // Founder write-off must be accompanied by a note explaining the call —
    // this becomes the audit-trail entry for the loss. No empty approvals.
    const parsed = z.object({ writeOffNote: z.string().min(1, 'Write-off note is required.') }).safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Write-off note is required.' })
    const disc = await Discrepancy.findById(id)
    if (!disc) return reply.code(404).send({ error: 'Discrepancy not found.' })
    if (disc.status === 'approved') return reply.code(400).send({ error: 'Already approved.' })
    disc.status = 'approved'
    disc.approvedByUserId = req.user!._id as string
    disc.resolutionNote = parsed.data.writeOffNote
    disc.resolvedAt = new Date()
    await disc.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'discrepancy.approve',
      entityKind: 'discrepancy', entityId: id, approvalUsed: true,
      reason: parsed.data.writeOffNote,
      meta: { writeOffNote: parsed.data.writeOffNote },
    })
    return { discrepancy: disc.toJSON() }
  })
}
