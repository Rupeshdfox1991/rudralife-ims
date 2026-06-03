// ============================================================================
// /api/lots — list + read + the simple `updateLot` mutator. State-machine
// transitions (transferLot, sendToInspection, sendToLab, certifyBeads,
// rejectAtLab, etc.) come in a follow-up phase — they each need bead/movement
// side-effects that are best built in one coordinated push.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Lot } from '../models/Lot.js'
import { Bead } from '../models/Bead.js'
import { Location } from '../models/Location.js'
import { InspectionRequest } from '../models/InspectionRequest.js'
import { LabBatch } from '../models/LabBatch.js'
import { PurchaseBatch } from '../models/PurchaseBatch.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'
import { nanoid } from 'nanoid'

const TransferLotBody = z.object({
  toLocationId: z.string().min(1),
  quantity: z.number().int().min(1).optional(),
  priority: z.enum(['high', 'medium', 'low']).optional(),
})

async function childLotCode(rootId: string): Promise<string> {
  const root = await Lot.findById(rootId, { lotCode: 1 }).lean()
  const base = root?.lotCode ?? `LOT-${new Date().getFullYear()}`
  const n = await Lot.countDocuments({ sourceLotId: rootId })
  const suffix = n < 26 ? String.fromCharCode(65 + n) : `Z${n - 25}`
  return `${base}-${suffix}`
}

async function newLabBatchForLot(sourceName: string): Promise<string> {
  const year = new Date().getFullYear()
  const prefix = `RRTL-${year}-B`
  const n = (await LabBatch.countDocuments()) + 1
  const code = `${prefix}${String(n).padStart(2, '0')}`
  const lb = await LabBatch.create({ code, source: sourceName })
  return lb._id
}

const UpdateLotBody = z.object({
  /** Pre-certification quantity correction — also resets initialQuantity. */
  quantity: z.number().int().min(0).optional(),
  purchasePrice: z.number().min(0).optional(),
  /** Mukhi grade fixup — only allowed while `state === 'uninspected'`. */
  mukhi: z.number().int().min(1).optional(),
  /** Named-variety fixup — same uninspected-only gate as mukhi. Sending one
   *  clears the other so a row can switch between Mukhi and Ganesh/etc. */
  varietyName: z.string().trim().min(1).optional(),
  /** Transfer within Mumbai (T ↔ S ↔ MUM) before inspection. */
  locationId: z.string().optional(),
}).partial()

export async function lotsRoutes(app: FastifyInstance) {
  app.get('/lots', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const q = req.query as { state?: string; vendorId?: string; locationId?: string; batchId?: string }
    const filter: Record<string, unknown> = {}
    if (q.state) filter.state = q.state
    if (q.vendorId) filter.vendorId = q.vendorId
    if (q.locationId) filter.locationId = q.locationId
    if (q.batchId) filter.batchId = q.batchId
    const lots = await Lot.find(filter).sort({ lotCode: -1 }).limit(2000)
    return { lots: lots.map((l) => l.toJSON()) }
  })

  app.get('/lots/:id', { preHandler: [requirePerm('inventory.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const lot = await Lot.findById(id)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })
    return { lot: lot.toJSON() }
  })

  app.patch('/lots/:id', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateLotBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const lot = await Lot.findById(id)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })

    if (parsed.data.quantity != null) {
      lot.quantity = parsed.data.quantity
      lot.initialQuantity = parsed.data.quantity
    }
    if (parsed.data.purchasePrice != null) lot.purchasePrice = parsed.data.purchasePrice
    if (parsed.data.mukhi != null) {
      if (lot.state !== 'uninspected') {
        return reply.code(409).send({ error: 'Grade can only be changed while the lot is uninspected.' })
      }
      lot.mukhi = parsed.data.mukhi
      lot.varietyName = undefined
    }
    if (parsed.data.varietyName != null) {
      if (lot.state !== 'uninspected') {
        return reply.code(409).send({ error: 'Grade can only be changed while the lot is uninspected.' })
      }
      lot.varietyName = parsed.data.varietyName
      lot.mukhi = undefined
    }
    if (parsed.data.locationId !== undefined && parsed.data.locationId !== lot.locationId) {
      if (lot.state !== 'uninspected') {
        return reply.code(409).send({ error: 'Location can only be changed while the lot is uninspected.' })
      }
      lot.locationId = parsed.data.locationId
    }
    await lot.save()
    return { lot: lot.toJSON() }
  })

  // Move a lot between locations. Optional `quantity` triggers a partial split:
  // a new child lot is minted with the requested portion (lotCode auto -A/-B
  // via sourceLotId rollup), the original stays put with the remainder.
  // Lab destination: state flips to 'sent_to_lab' + a new LabBatch is created.
  app.post('/lots/:id/transfer', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = TransferLotBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { toLocationId, quantity, priority } = parsed.data
    const actorId = req.user!._id

    const lot = await Lot.findById(id)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })
    if (['consumed', 'rejected', 'vendor_return'].includes(lot.state)) {
      return reply.code(400).send({ error: 'This lot can no longer be moved.' })
    }
    const dest = await Location.findById(toLocationId)
    if (!dest) return reply.code(400).send({ error: 'Invalid location.' })
    // Sequencing rule: unassigned stock must be assigned to a store before it can go to RRTL.
    if (dest.type === 'lab' && !lot.locationId) {
      return reply.code(409).send({ error: 'Assign this lot to Store T or Store S before sending it to RRTL.' })
    }
    // Inspection lock: a lot tied to an open InspectionRequest can only go TO
    // the inspection bay (continuing or resuming the inspection). Direct
    // transfers to any other destination — even RRTL — must flow through the
    // inspection session route so the accept/reject lifecycle stays the single
    // source of truth and the lot can't get orphaned from its request.
    if (lot.inspectionRequestId && dest.type !== 'inspection') {
      const ir = await InspectionRequest.findById(lot.inspectionRequestId, { code: 1 }).lean()
      const code = ir?.code ?? lot.inspectionRequestId
      return reply.code(409).send({
        error: `This lot is tied to inspection request ${code}. Finish or cancel the inspection from the Visual Inspection page before transferring it elsewhere.`,
      })
    }

    const isPartial = typeof quantity === 'number' && quantity > 0 && quantity < lot.quantity
    if (typeof quantity === 'number' && (quantity <= 0 || quantity > lot.quantity)) {
      return reply.code(400).send({ error: `Quantity must be between 1 and ${lot.quantity}.` })
    }

    let labBatchId: string | undefined
    if (dest.type === 'lab') {
      const sourceLoc = await Location.findById(lot.locationId)
      labBatchId = await newLabBatchForLot(sourceLoc?.name ?? 'RRTL')
    }

    if (isPartial) {
      const perBead = lot.initialQuantity > 0 && lot.purchasePrice
        ? lot.purchasePrice / lot.initialQuantity
        : 0
      const childPrice = perBead ? Math.round(perBead * (quantity as number)) : 0
      const from = lot.locationId
      const rootId = lot.sourceLotId ?? lot._id
      const childCode = await childLotCode(rootId)
      const child = await Lot.create({
        _id: `lot_${nanoid(10)}`,
        lotCode: childCode,
        batchId: lot.batchId, vendorId: lot.vendorId, mukhi: lot.mukhi,
        quantity: quantity as number, initialQuantity: quantity as number, purchasePrice: childPrice,
        state: dest.type === 'lab' ? 'sent_to_lab' : lot.state,
        locationId: toLocationId,
        custodianUserId: dest.custodianUserId,
        sourceLotId: rootId,
        preLabState: dest.type === 'lab' ? lot.state : undefined,
        sentFromLocationId: dest.type === 'lab' ? from : undefined,
        testPriority: dest.type === 'lab' ? (priority ?? 'medium') : undefined,
        labBatchId,
      })
      lot.quantity -= quantity as number
      lot.initialQuantity = Math.max(0, lot.initialQuantity - (quantity as number))
      if (lot.purchasePrice && childPrice) lot.purchasePrice = Math.max(0, lot.purchasePrice - childPrice)
      await lot.save()
      await Movement.create({
        entityKind: 'lot', entityId: child._id, type: 'transfer',
        fromLocationId: from, toLocationId, byUserId: actorId,
        note: `Split from ${lot.lotCode} · ${quantity}× to ${dest.name}${dest.type === 'lab' ? ` · ${(priority ?? 'medium').toUpperCase()} priority` : ''}`,
      })
      await AuditLog.create({
        actorUserId: actorId, action: 'lot.transfer', entityKind: 'lot', entityId: child._id,
        meta: { from, to: toLocationId, quantity, splitFrom: lot._id, priority },
      })
      return { ok: true, movedLotId: child._id, lot: child.toJSON() }
    } else {
      const from = lot.locationId
      lot.locationId = toLocationId
      lot.custodianUserId = dest.custodianUserId
      if (dest.type === 'lab') {
        lot.preLabState = lot.state
        lot.state = 'sent_to_lab'
        lot.sentFromLocationId = from
        lot.testPriority = priority ?? 'medium'
        lot.labBatchId = labBatchId
      } else {
        if (lot.state === 'sent_to_lab') lot.state = 'visually_inspected'
        lot.sentFromLocationId = undefined
        lot.testPriority = undefined
      }
      await lot.save()
      await Movement.create({
        entityKind: 'lot', entityId: id, type: 'transfer',
        fromLocationId: from, toLocationId, byUserId: actorId,
        note: dest.type === 'lab' ? `Sent to RRTL for testing · ${(priority ?? 'medium').toUpperCase()} priority` : undefined,
      })
      await AuditLog.create({
        actorUserId: actorId, action: 'lot.transfer', entityKind: 'lot', entityId: id,
        meta: { from, to: toLocationId, priority },
      })
      return { ok: true, movedLotId: id, lot: lot.toJSON() }
    }
  })

  // Delete an uninspected lot (blocked once it has any certified beads).
  // Recomputes the parent batch's totalValue afterwards.
  app.delete('/lots/:id', { preHandler: [requirePerm('procurement.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const actorId = req.user!._id
    const lot = await Lot.findById(id)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })
    if (lot.state !== 'uninspected') return reply.code(409).send({ error: 'Only uninspected lots can be removed.' })
    const beadCount = await Bead.countDocuments({ lotId: id })
    if (beadCount > 0) return reply.code(409).send({ error: 'Lot already has certified beads.' })
    // Refuse if any descendant lot points back here — deleting would orphan
    // them and break lineage code generation (see childLotCode salvage paths).
    const children = await Lot.find({ sourceLotId: id }, { lotCode: 1 }).lean()
    if (children.length > 0) {
      const sample = children.slice(0, 3).map((c) => c.lotCode).join(', ')
      return reply.code(409).send({
        error: `Cannot delete — ${children.length} child lot${children.length === 1 ? '' : 's'} reference this one (${sample}${children.length > 3 ? ', …' : ''}). Resolve the lineage first.`,
      })
    }
    const batchId = lot.batchId
    await lot.deleteOne()
    const batch = await PurchaseBatch.findById(batchId)
    if (batch) {
      const sib = await Lot.find({ batchId }, { purchasePrice: 1 }).lean()
      batch.totalValue = sib.reduce((s, l) => s + (l.purchasePrice || 0), 0)
      await batch.save()
    }
    await AuditLog.create({
      actorUserId: actorId, action: 'lot.remove',
      entityKind: 'lot', entityId: id,
    })
    return { ok: true }
  })
}
