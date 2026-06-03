// ============================================================================
// /api/locations — locations master CRUD + roster updates.
//
//   GET    /api/locations             — list (inventory.view)
//   GET    /api/locations/:id         — single
//   POST   /api/locations             — create (exhibition.manage — used by the
//                                       exhibition create flow + admin store
//                                       provisioning)
//   PATCH  /api/locations/:id         — update incl. roster (exhibition.manage)
//
// Roster fields (recommenderUserIds, accountantUserIds, malaMakerUserIds,
// helperUserIds, recommenderCodes) are first-class on PATCH so the
// EditStoreTeamModal flow works without a special endpoint.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Location } from '../models/Location.js'
import { Bead } from '../models/Bead.js'
import { Combination } from '../models/Combination.js'
import { Dispatch } from '../models/Dispatch.js'
import { Lot } from '../models/Lot.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'

const SetCodeBody = z.object({
  userId: z.string().min(1),
  code: z.string().min(1),
})

const LocationTypeEnum = z.enum([
  'founder_store', 'warehouse', 'retail_store', 'lab',
  'inspection', 'exhibition', 'transit',
])

const RecommenderCodeBody = z.object({
  userId: z.string().min(1),
  code: z.string().min(1),
})

const LocationBody = z.object({
  code: z.string().trim().min(1),
  name: z.string().trim().min(1),
  type: LocationTypeEnum,
  city: z.string().optional(),
  custodianUserId: z.string().optional(),
  isHighValueVault: z.boolean().optional(),
  exhibitionId: z.string().optional(),
  recommenderUserIds: z.array(z.string()).optional(),
  accountantUserIds: z.array(z.string()).optional(),
  malaMakerUserIds: z.array(z.string()).optional(),
  helperUserIds: z.array(z.string()).optional(),
  recommenderCodes: z.array(RecommenderCodeBody).optional(),
  active: z.boolean().optional(),
})

const UpdateBody = LocationBody.partial()

export async function locationsRoutes(app: FastifyInstance) {
  app.get('/locations', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const includeInactive = (req.query as { includeInactive?: string }).includeInactive === '1'
    const locations = await Location.find(includeInactive ? {} : { active: true }).sort({ code: 1 })
    return { locations: locations.map((l) => l.toJSON()) }
  })

  app.get('/locations/:id', { preHandler: [requirePerm('inventory.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const loc = await Location.findById(id)
    if (!loc) return reply.code(404).send({ error: 'Location not found.' })
    return { location: loc.toJSON() }
  })

  app.post('/locations', { preHandler: [requirePerm('exhibition.manage')] }, async (req, reply) => {
    const parsed = LocationBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    try {
      const created = await Location.create(parsed.data)
      return reply.code(201).send({ location: created.toJSON() })
    } catch (e) {
      const err = e as { code?: number; message?: string }
      if (err.code === 11000) {
        return reply.code(409).send({ error: `Location code "${parsed.data.code}" is already in use.` })
      }
      throw e
    }
  })

  app.patch('/locations/:id', { preHandler: [requirePerm('exhibition.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const updated = await Location.findByIdAndUpdate(id, parsed.data, { new: true })
    if (!updated) return reply.code(404).send({ error: 'Location not found.' })
    return { location: updated.toJSON() }
  })

  // Set / update a recommender's per-store secret PIN (mirror of the
  // /api/exhibitions/:id/recommender-code endpoint). Used by retail outposts
  // to gate stock acceptance + bill edits at that specific store.
  app.patch('/locations/:id/recommender-code', { preHandler: [requirePerm('exhibition.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SetCodeBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const loc = await Location.findById(id)
    if (!loc) return reply.code(404).send({ error: 'Location not found.' })
    const codes = (loc.recommenderCodes ?? []) as { userId: string; code: string }[]
    const existing = codes.find((c) => c.userId === parsed.data.userId)
    if (existing) existing.code = parsed.data.code
    else codes.push(parsed.data)
    loc.recommenderCodes = codes as never
    await loc.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'location.set_code',
      entityKind: 'location', entityId: id, meta: { userId: parsed.data.userId },
    })
    return { location: loc.toJSON() }
  })

  // Super-admin location deletion. Soft-delete by flipping `active: false` so
  // historic sales / dispatches / audit rows that reference the location keep
  // resolving. Refuses if anything live still points at it (stock, pending
  // dispatches, or it's a core system location that the app can't function
  // without). Safety gate mirrors the batch + lot delete gates.
  app.delete('/locations/:id', { preHandler: [requirePerm('reconciliation.approve')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const actorId = req.user!._id

    const loc = await Location.findById(id)
    if (!loc) return reply.code(404).send({ error: 'Location not found.' })

    // Hard-list of locations the app can't run without. These are seeded once
    // and stay forever — refuse delete with a friendly message.
    const SYSTEM_LOCATIONS = new Set(['loc_mum', 'loc_t', 'loc_s', 'loc_insp', 'loc_lab'])
    if (SYSTEM_LOCATIONS.has(id)) {
      return reply.code(409).send({
        error: 'Cannot delete a core system location (Mumbai / vault / warehouse / inspection / lab). These are required by the app.',
      })
    }
    // Exhibition locations get cleaned up via the exhibition delete flow, not here.
    if (loc.type === 'exhibition') {
      return reply.code(409).send({
        error: 'Exhibition locations are managed by the parent exhibition. Delete or close the exhibition instead.',
      })
    }

    // Count what's referencing this location. Stock counts include any bead OR
    // combination physically at this location, regardless of state — even
    // missing/broken stuff should be reconciled before delete.
    const [beadCount, combCount, dispCount, lotCount] = await Promise.all([
      Bead.countDocuments({ locationId: id }),
      Combination.countDocuments({ locationId: id }),
      // In-flight dispatches (any non-terminal status referencing this loc as
      // src/dest). Accepted/rejected/cancelled dispatches are historical and
      // OK — they just reference for the audit trail.
      Dispatch.countDocuments({
        $or: [{ fromLocationId: id }, { toLocationId: id }],
        status: { $in: ['dispatched', 'in_transit', 'partially_accepted'] },
      }),
      Lot.countDocuments({ locationId: id, state: { $ne: 'consumed' } }),
    ])

    const blockers: string[] = []
    if (beadCount > 0) blockers.push(`${beadCount} bead${beadCount === 1 ? '' : 's'} on-site`)
    if (combCount > 0) blockers.push(`${combCount} product${combCount === 1 ? '' : 's'} on-site`)
    if (lotCount > 0) blockers.push(`${lotCount} active lot${lotCount === 1 ? '' : 's'} at this location`)
    if (dispCount > 0) blockers.push(`${dispCount} in-flight dispatch${dispCount === 1 ? '' : 'es'} touching this location`)

    if (blockers.length > 0) {
      return reply.code(409).send({
        error: `Cannot delete — ${blockers.join(', ')}. Resolve these first (transfer stock out, accept or recall pending dispatches).`,
      })
    }

    // Soft-delete — flip active=false. Frontend filters by active in the
    // default location list so this hides the store from every picker, but
    // historical references (sales tied to recommenders rostered here, etc.)
    // keep resolving the location's name via `Location.findById`.
    loc.active = false
    await loc.save()
    await AuditLog.create({
      actorUserId: actorId, action: 'location.delete',
      entityKind: 'location', entityId: id,
      meta: { code: loc.code, name: loc.name, type: loc.type, softDelete: true },
    })
    return { ok: true, location: loc.toJSON() }
  })
}
