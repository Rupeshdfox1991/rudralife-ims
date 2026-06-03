// ============================================================================
// /api/batches — purchase-batch CRUD + the combined create-batch-with-lots
// endpoint that mirrors the existing repo.createBatch flow.
//
//   GET    /api/batches              — list (inventory.view)
//   GET    /api/batches/:id          — single
//   POST   /api/batches              — create batch + lots in one atomic flow
//                                       (procurement.manage)
//   PATCH  /api/batches/:id          — notes / receivedAt edits only
//
// Lot routes live in routes/lots.ts (they have their own lifecycle).
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { PurchaseBatch } from '../models/PurchaseBatch.js'
import { Lot } from '../models/Lot.js'
import { Location } from '../models/Location.js'
import { Movement } from '../models/Movement.js'
import { Bead } from '../models/Bead.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'

// A lot is identified by EITHER a mukhi count OR a named variety (Ganesh,
// Gaurishankar, Trijuti, Sawar). Exactly one must be set — refined below so
// the 400 surfaces a clear copy at the form rather than a generic schema error.
const GradeRefine = (val: { mukhi?: number; varietyName?: string }) =>
  (val.mukhi != null) !== (val.varietyName != null && val.varietyName.length > 0)

const AddLotBody = z.object({
  mukhi: z.number().int().min(1).optional(),
  varietyName: z.string().trim().min(1).optional(),
  quantity: z.number().int().min(1),
  purchasePrice: z.number().min(0),
  locationId: z.string().optional(),
}).refine(GradeRefine, { message: 'Pick either a Mukhi count or a named variety — not both.' })

const LotInputBody = z.object({
  mukhi: z.number().int().min(1).optional(),
  varietyName: z.string().trim().min(1).optional(),
  quantity: z.number().int().min(1),
  purchasePrice: z.number().min(0),
  locationId: z.string().optional(),
}).refine(GradeRefine, { message: 'Pick either a Mukhi count or a named variety — not both.' })

const CreateBatchBody = z.object({
  vendorId: z.string().min(1),
  /** Common destination — falls back per-lot when set, or stays blank when mixed. */
  locationId: z.string().optional(),
  receivedByUserId: z.string().min(1),
  notes: z.string().optional(),
  lots: z.array(LotInputBody).min(1, 'At least one lot is required.'),
})

const UpdateBatchBody = z.object({
  notes: z.string().optional(),
  receivedAt: z.string().datetime().optional(),
  /** Rename the batch code in place — used to migrate placeholder seeds
   *  (e.g. `INW-NAMED-PLACEHOLDER`) onto the real `INW-YYYY-NNNN` sequence. */
  batchCode: z.string().trim().min(1).optional(),
}).partial()

/** Allocate next `INW-YYYY-NNNN` based on existing batch codes for this year. */
async function nextBatchCode(): Promise<string> {
  const year = new Date().getFullYear()
  const prefix = `INW-${year}-`
  const docs = await PurchaseBatch.find({ batchCode: { $regex: `^${prefix}` } }, { batchCode: 1 }).lean()
  const max = docs.reduce((m, d) => {
    const n = parseInt((d.batchCode || '').replace(prefix, '').replace(/\D/g, ''), 10)
    return isNaN(n) ? m : Math.max(m, n)
  }, 0)
  return `${prefix}${String(max + 1).padStart(4, '0')}`
}

/** Highest current `LOT-YYYY-NNNN` sequence number for this year. Counting
 *  documents fails when the seed has non-contiguous IDs; the right answer is
 *  to scan the codes and pick max. */
async function nextLotSeqStart(): Promise<number> {
  const year = new Date().getFullYear()
  const prefix = `LOT-${year}-`
  const docs = await Lot.find({ lotCode: { $regex: `^${prefix}` } }, { lotCode: 1 }).lean()
  return docs.reduce((m, d) => {
    const n = parseInt((d.lotCode || '').replace(prefix, '').replace(/\D/g, ''), 10)
    return isNaN(n) ? m : Math.max(m, n)
  }, 0)
}

export async function batchesRoutes(app: FastifyInstance) {
  app.get('/batches', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const expand = (req.query as { expand?: string }).expand === 'lots'
    const batches = await PurchaseBatch.find({}).sort({ batchCode: -1 })
    if (!expand) return { batches: batches.map((b) => b.toJSON()) }
    const lots = await Lot.find({ batchId: { $in: batches.map((b) => b._id) } })
    const byBatch = new Map<string, ReturnType<typeof Lot.prototype.toJSON>[]>()
    lots.forEach((l) => {
      const arr = byBatch.get(String(l.batchId)) ?? []
      arr.push(l.toJSON())
      byBatch.set(String(l.batchId), arr)
    })
    return {
      batches: batches.map((b) => ({
        ...b.toJSON(),
        lots: byBatch.get(String(b._id)) ?? [],
      })),
    }
  })

  app.get('/batches/:id', { preHandler: [requirePerm('inventory.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const batch = await PurchaseBatch.findById(id)
    if (!batch) return reply.code(404).send({ error: 'Batch not found.' })
    const lots = await Lot.find({ batchId: id })
    return { batch: batch.toJSON(), lots: lots.map((l) => l.toJSON()) }
  })

  app.post('/batches', { preHandler: [requirePerm('procurement.manage')] }, async (req, reply) => {
    const parsed = CreateBatchBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const { vendorId, receivedByUserId, locationId, notes, lots: lotInputs } = parsed.data

    // Compute totalValue + the common batch location (blank when mixed/unset).
    const totalValue = lotInputs.reduce((s, li) => s + (li.purchasePrice || 0), 0)
    const lotLocs = lotInputs.map((li) => li.locationId ?? locationId ?? '')
    const distinct = [...new Set(lotLocs.filter(Boolean))]
    const batchLoc = locationId ?? (distinct.length === 1 ? distinct[0] : '')

    // Resolve custodian per lot from the destination location's custodianUserId.
    const locIds = [...new Set(lotLocs.filter(Boolean))]
    const locs = locIds.length > 0
      ? await Location.find({ _id: { $in: locIds } })
      : []
    const custodianByLoc = new Map<string, string | undefined>()
    locs.forEach((l) => custodianByLoc.set(String(l._id), l.custodianUserId ?? undefined))

    const batchCode = await nextBatchCode()
    const batch = await PurchaseBatch.create({
      batchCode, vendorId, receivedByUserId,
      locationId: batchLoc, totalValue, currency: 'INR', notes,
      receivedAt: new Date(),
    })

    // Mongoose has no built-in batch insert with sequence allocation — find
    // the highest existing code for this year once, then offset by index.
    const seqStart = await nextLotSeqStart()
    const year = new Date().getFullYear()
    const created = await Promise.all(lotInputs.map(async (li, i) => {
      const loc = li.locationId ?? locationId ?? ''
      const lotCode = `LOT-${year}-${String(seqStart + 1 + i).padStart(4, '0')}`
      return Lot.create({
        lotCode, batchId: batch._id, vendorId,
        mukhi: li.mukhi, varietyName: li.varietyName,
        quantity: li.quantity, initialQuantity: li.quantity, purchasePrice: li.purchasePrice,
        state: 'uninspected', locationId: loc, custodianUserId: custodianByLoc.get(loc),
      })
    }))

    return reply.code(201).send({
      batch: batch.toJSON(),
      lots: created.map((l) => l.toJSON()),
    })
  })

  app.patch('/batches/:id', { preHandler: [requirePerm('procurement.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateBatchBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const payload: Record<string, unknown> = { ...parsed.data }
    if (parsed.data.receivedAt) payload.receivedAt = new Date(parsed.data.receivedAt)
    const updated = await PurchaseBatch.findByIdAndUpdate(id, payload, { new: true })
    if (!updated) return reply.code(404).send({ error: 'Batch not found.' })
    return { batch: updated.toJSON() }
  })

  // Super-admin batch deletion. Refuses if ANY lot has progressed past
  // `uninspected` (i.e. inspected, at-lab, certified, rejected, consumed, etc.)
  // or if ANY beads were minted from this batch's lots — those would be
  // orphaned. Safe deletes cascade-remove the lots + their inward Movement
  // rows, write a `batch.delete` AuditLog with a snapshot of what was removed.
  app.delete('/batches/:id', { preHandler: [requirePerm('reconciliation.approve')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const actorId = req.user!._id

    const batch = await PurchaseBatch.findById(id)
    if (!batch) return reply.code(404).send({ error: 'Batch not found.' })

    const lots = await Lot.find({ batchId: id })
    const advanced = lots.filter((l) => l.state !== 'uninspected')
    if (advanced.length > 0) {
      const sample = advanced.slice(0, 3).map((l) => `${l.lotCode} (${l.state})`).join(', ')
      return reply.code(409).send({
        error: `Cannot delete — ${advanced.length} lot${advanced.length === 1 ? '' : 's'} already moved past intake (${sample}${advanced.length > 3 ? ', …' : ''}). Edit metadata instead.`,
      })
    }

    const lotIds = lots.map((l) => l._id)
    const beadCount = lotIds.length > 0 ? await Bead.countDocuments({ lotId: { $in: lotIds } }) : 0
    if (beadCount > 0) {
      return reply.code(409).send({
        error: `Cannot delete — ${beadCount} bead${beadCount === 1 ? '' : 's'} were minted from this batch. Edit metadata instead.`,
      })
    }

    // Snapshot for audit trail before the cascade.
    const snapshot = {
      batchCode: batch.batchCode,
      vendorId: batch.vendorId,
      totalValue: batch.totalValue,
      receivedAt: batch.receivedAt,
      lotCount: lots.length,
      lotCodes: lots.map((l) => l.lotCode),
    }

    if (lotIds.length > 0) {
      await Movement.deleteMany({ entityKind: 'lot', entityId: { $in: lotIds } })
      await Lot.deleteMany({ _id: { $in: lotIds } })
    }
    await PurchaseBatch.deleteOne({ _id: id })

    await AuditLog.create({
      actorUserId: actorId, action: 'batch.delete', entityKind: 'batch', entityId: id,
      meta: snapshot,
    })

    return reply.code(200).send({ ok: true, removed: snapshot })
  })

  // Add a new lot to an existing batch (starts uninspected). Lot code uses
  // the global LOT-YYYY-NNNN sequence; batch.totalValue is recomputed.
  app.post('/batches/:id/lots', { preHandler: [requirePerm('procurement.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = AddLotBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const batch = await PurchaseBatch.findById(id)
    if (!batch) return reply.code(404).send({ error: 'Batch not found.' })
    const loc = input.locationId ?? batch.locationId ?? ''
    const dest = loc ? await Location.findById(loc) : null
    const seqStart = await nextLotSeqStart()
    const year = new Date().getFullYear()
    const lotCode = `LOT-${year}-${String(seqStart + 1).padStart(4, '0')}`
    const lot = await Lot.create({
      lotCode, batchId: batch._id, vendorId: batch.vendorId,
      mukhi: input.mukhi, varietyName: input.varietyName,
      quantity: input.quantity, initialQuantity: input.quantity,
      purchasePrice: input.purchasePrice, state: 'uninspected',
      locationId: loc, custodianUserId: dest?.custodianUserId,
    })
    // Recompute batch.totalValue.
    const sib = await Lot.find({ batchId: batch._id }, { purchasePrice: 1 }).lean()
    batch.totalValue = sib.reduce((s, l) => s + (l.purchasePrice || 0), 0)
    await batch.save()
    const gradeLabel = input.varietyName ? input.varietyName : `${input.mukhi} Mukhi`
    await Movement.create({
      entityKind: 'lot', entityId: lot._id, type: 'inward',
      toLocationId: loc || undefined, toState: 'uninspected', byUserId: actorId,
      note: `${input.quantity}× ${gradeLabel} (added)`,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'batch.add_lot', entityKind: 'lot', entityId: lot._id,
      meta: { mukhi: input.mukhi, varietyName: input.varietyName },
    })
    return reply.code(201).send({ lot: lot.toJSON(), batch: batch.toJSON() })
  })
}
