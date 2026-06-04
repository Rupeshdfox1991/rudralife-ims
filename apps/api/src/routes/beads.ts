// ============================================================================
// /api/beads — list + read + the two simple writers shipped in Phase 4a.
//
//   GET   /api/beads                — list with filters (?state, ?locationId,
//                                     ?mukhi, ?sizeTier, ?lotId, ?highValue)
//   GET   /api/beads/:id            — single
//   PATCH /api/beads/:id/convert    — re-grade (sizeTier + skuId + price)
//                                     writes Movement + AuditLog rows
//   POST  /api/beads/:id/repack     — re-stamp packedAt + record reason
//
// State-machine writers (certify, sell, transfer, break, recombine, accept-
// dispatch, etc.) come in Phase 4b/4c.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Bead } from '../models/Bead.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { Conversion } from '../models/Conversion.js'
import { Location } from '../models/Location.js'
import { requirePerm } from '../middleware/auth.js'

const ListQuery = z.object({
  state: z.string().optional(),
  locationId: z.string().optional(),
  mukhi: z.string().optional(),
  sizeTier: z.string().optional(),
  lotId: z.string().optional(),
  highValue: z.enum(['0', '1']).optional(),
  limit: z.string().optional(),
})

const ConvertBody = z.object({
  toSizeTier: z.string().optional(),
  toSkuId: z.string().optional(),
  price: z.number().min(0).optional(),
  reason: z.string().min(1, 'A reason is required.'),
})

const RepackBody = z.object({
  reason: z.string().min(1, 'A reason is required for every repack.'),
})

const SetPriceBody = z.object({
  price: z.number().min(0),
})

const ProductizeBody = z.object({
  skuId: z.string().min(1),
  price: z.number().min(0),
  toLocationId: z.string().min(1),
})

const BEAD_STATES = [
  'certified', 'sellable', 'reserved', 'sold', 'returned',
  'missing', 'broken', 'recombined', 'repacked', 'archived',
] as const

const TransitionBody = z.object({
  to: z.enum(BEAD_STATES),
  reason: z.string().optional(),
  locationId: z.string().optional(),
  custodianUserId: z.string().optional(),
})

const TransferBeadBody = z.object({
  toLocationId: z.string().min(1),
  custodianUserId: z.string().optional(),
})

// Mirror of canTransitionBead — kept in sync with apps/web/src/lib/stateMachine.ts.
const BEAD_TRANSITIONS: Record<string, string[]> = {
  certified: ['sellable', 'recombined', 'archived'],
  sellable: ['reserved', 'sold', 'recombined', 'broken', 'missing', 'archived'],
  reserved: ['sellable', 'sold', 'broken', 'missing'],
  sold: ['returned'],
  returned: ['sellable', 'archived', 'broken'],
  missing: ['sellable', 'archived'],
  broken: ['archived'],
  recombined: ['sellable', 'broken', 'missing', 'archived'],
  repacked: ['sellable'],
  archived: [],
}

function canTransitionBead(from: string, to: string): boolean {
  return (BEAD_TRANSITIONS[from] || []).includes(to)
}

export async function beadsRoutes(app: FastifyInstance) {
  app.get('/beads', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const parsed = ListQuery.safeParse(req.query)
    if (!parsed.success) return { beads: [] }
    const q = parsed.data
    const filter: Record<string, unknown> = {}
    if (q.state) filter.state = q.state
    if (q.locationId) filter.locationId = q.locationId
    if (q.mukhi) filter.mukhi = Number(q.mukhi)
    if (q.sizeTier) filter.sizeTier = q.sizeTier
    if (q.lotId) filter.lotId = q.lotId
    if (q.highValue) filter.highValue = q.highValue === '1'
    const limit = Math.min(5000, Number(q.limit ?? 5000))
    const beads = await Bead.find(filter).sort({ barcode: 1 }).limit(limit)
    return { beads: beads.map((b) => b.toJSON()) }
  })

  app.get('/beads/:id', { preHandler: [requirePerm('inventory.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const bead = await Bead.findById(id)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })
    return { bead: bead.toJSON() }
  })

  // Convert grade — keeps the same barcode (permanent identity); the sizeTier,
  // skuId, and price update. Audit + Movement rows make it permanently traceable.
  app.patch('/beads/:id/convert', { preHandler: [requirePerm('combination.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = ConvertBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const bead = await Bead.findById(id)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })
    const fromSize = bead.sizeTier
    const fromSku = bead.skuId
    if (parsed.data.toSizeTier) bead.sizeTier = parsed.data.toSizeTier
    if (parsed.data.toSkuId) bead.skuId = parsed.data.toSkuId
    if (parsed.data.price != null) bead.price = parsed.data.price
    await bead.save()
    await Movement.create({
      entityKind: 'bead', entityId: id, type: 'conversion',
      byUserId: req.user!._id, reason: parsed.data.reason,
    })
    // Conversion ledger row — what the Bead Passport reads for the "Re-graded"
    // timeline event. Was previously written client-side after the convert
    // call; now lives where it belongs so reads/replays are consistent.
    await Conversion.create({
      beadId: id,
      fromSizeTier: fromSize,
      toSizeTier: parsed.data.toSizeTier,
      fromSkuId: fromSku,
      toSkuId: parsed.data.toSkuId,
      reason: parsed.data.reason,
      operatorUserId: req.user!._id,
    })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'bead.convert',
      entityKind: 'bead', entityId: id,
      reason: parsed.data.reason,
      meta: { fromSize, toSize: parsed.data.toSizeTier },
    })
    return { bead: bead.toJSON() }
  })

  // Repack — re-stamps packedAt + records the mandatory reason. The bead's
  // identity, grade, price all stay; only the packaging is new.
  app.post('/beads/:id/repack', { preHandler: [requirePerm('lab.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = RepackBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const bead = await Bead.findById(id)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })
    const previousPackedAt = bead.packedAt ?? null
    bead.packedAt = new Date()
    await bead.save()
    await Movement.create({
      entityKind: 'bead', entityId: id, type: 'repack',
      byUserId: req.user!._id, reason: parsed.data.reason,
    })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'bead.repack',
      entityKind: 'bead', entityId: id,
      reason: parsed.data.reason,
      meta: { previousPackedAt },
    })
    return { bead: bead.toJSON() }
  })

  // Super admin sets / updates an individual bead's price (for individually-
  // priced products like 1 Mukhi / 14 Mukhi). Barcode + SKU unchanged.
  app.patch('/beads/:id/price', { preHandler: [requirePerm('product.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SetPriceBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const bead = await Bead.findById(id)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })
    bead.price = parsed.data.price
    await bead.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'bead.set_price',
      entityKind: 'bead', entityId: id, meta: { price: parsed.data.price },
    })
    return { bead: bead.toJSON() }
  })

  // Productize — flip a 'certified' bead into 'sellable' at the chosen
  // location, assigning its SKU and price. Writes Movement('productized').
  app.post('/beads/:id/productize', { preHandler: [requirePerm('product.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = ProductizeBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { skuId, price, toLocationId } = parsed.data
    const actorId = req.user!._id
    const bead = await Bead.findById(id)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })
    if (bead.state !== 'certified') return reply.code(409).send({ error: 'Only certified beads can be productized.' })
    bead.skuId = skuId
    bead.price = price
    bead.state = 'sellable'
    bead.locationId = toLocationId
    await bead.save()
    await Movement.create({
      entityKind: 'bead', entityId: id, type: 'productized',
      toState: 'sellable', toLocationId, byUserId: actorId,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'bead.productize',
      entityKind: 'bead', entityId: id, meta: { skuId, price },
    })
    return { bead: bead.toJSON() }
  })

  // Generic bead state transition — gated by the same canTransitionBead rules
  // the web uses. For admin / manual fixes; everyday paths use the specific
  // endpoints (convert, sell, accept-dispatch, return-sale-line, etc.).
  app.patch('/beads/:id/transition', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = TransitionBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { to, reason, locationId, custodianUserId } = parsed.data
    const actorId = req.user!._id
    const bead = await Bead.findById(id)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })
    if (!canTransitionBead(bead.state, to)) {
      return reply.code(409).send({ error: `Cannot transition from ${bead.state} to ${to}.` })
    }
    const from = bead.state
    bead.state = to
    if (locationId) bead.locationId = locationId
    if (custodianUserId) bead.custodianUserId = custodianUserId
    await bead.save()
    await Movement.create({
      entityKind: 'bead', entityId: id, type: 'state_change',
      fromState: from, toState: to, toLocationId: locationId,
      byUserId: actorId, reason,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'bead.transition',
      entityKind: 'bead', entityId: id, reason, meta: { from, to },
    })
    return { bead: bead.toJSON(), ok: true }
  })

  // Transfer a bead between locations (no state change). Optional custodian
  // override; barcode-scanned movement entry.
  app.patch('/beads/:id/transfer', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = TransferBeadBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { toLocationId, custodianUserId } = parsed.data
    const actorId = req.user!._id
    const bead = await Bead.findById(id)
    if (!bead) return reply.code(404).send({ error: 'Bead not found.' })
    const from = bead.locationId
    bead.locationId = toLocationId
    // Custodian rule: explicit override from the caller wins. Otherwise adopt
    // the destination location's configured custodian so the bead always has a
    // responsible person at its current home (Mumbai → u_store, vault →
    // u_founder, etc.). Falls back to the bead's existing custodian if the
    // destination has none configured. Mirrors the certify-beads placement rule.
    if (custodianUserId) {
      bead.custodianUserId = custodianUserId
    } else {
      const destLoc = await Location.findById(toLocationId, { custodianUserId: 1 }).lean()
      if (destLoc?.custodianUserId) bead.custodianUserId = destLoc.custodianUserId
    }
    await bead.save()
    await Movement.create({
      entityKind: 'bead', entityId: id, type: 'transfer',
      fromLocationId: from, toLocationId, byUserId: actorId, barcodeScanned: true,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'bead.transfer',
      entityKind: 'bead', entityId: id, meta: { from, to: toLocationId },
    })
    return { bead: bead.toJSON() }
  })
}
