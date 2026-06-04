// ============================================================================
// Lab pipeline routes — Phase 4c-6b.
//
//   POST   /api/inspection-requests              — store sends NT lots to bay
//   POST   /api/inspection-requests/:lotId/session — inspector accept/reject
//                                                    (per-lot, partial sessions allowed)
//   GET    /api/inspection-requests
//
//   POST   /api/testing-requests                 — store sends NT lots direct to RRTL
//   GET    /api/testing-requests
//
//   GET    /api/lab-batches
//   POST   /api/lab-batches/:id/claim            — atomic claim (findOneAndUpdate)
//   POST   /api/lab-batches/:id/release
//
//   POST   /api/lots/:id/reject-request          — RRTL declines, lot back to source store
//                                                  (merged into parent if same NT state)
//   POST   /api/lots/:id/reject-rrtl-beads       — split off rejected portion as child lot
//   POST   /api/lots/:id/certify                 — mint beads + certificates from this lot
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { InspectionRequest } from '../models/InspectionRequest.js'
import { TestingRequest } from '../models/TestingRequest.js'
import { LabBatch } from '../models/LabBatch.js'
import { Lot } from '../models/Lot.js'
import { Bead } from '../models/Bead.js'
import { Certificate } from '../models/Certificate.js'
import { SKU } from '../models/SKU.js'
import { SizeGrade } from '../models/SizeGrade.js'
import { Location } from '../models/Location.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'
import { nanoid } from 'nanoid'

// --- Helpers ----------------------------------------------------------------

async function nextSeqCode(model: { countDocuments: () => Promise<number> }, prefix: string, padding: number): Promise<string> {
  const n = (await model.countDocuments()) + 1
  return `${prefix}${String(n).padStart(padding, '0')}`
}

/**
 * Derived child lot code (LOT-2026-0008 → -A, -B, …).
 *
 * The root lookup is best-effort — if the root has been deleted (orphan
 * lineage from a historic `repo.removeLot` before that route gated on
 * children), we fall through three salvage paths so the new child never
 * loses its parent context: (1) the caller's hint lotCode with the trailing
 * suffix stripped; (2) any existing sibling's lotCode with the suffix
 * stripped; (3) the year. Each ensures siblings stay grouped under one base.
 */
const LOT_CODE_SUFFIX = /-(Z\d+|[A-Z])$/
async function childLotCode(rootId: string, hintLotCode?: string): Promise<string> {
  const root = await Lot.findById(rootId, { lotCode: 1 }).lean()
  let base: string | undefined = root?.lotCode ?? undefined
  if (!base && hintLotCode) base = hintLotCode.replace(LOT_CODE_SUFFIX, '')
  if (!base) {
    const sibling = await Lot.findOne({ sourceLotId: rootId }, { lotCode: 1 }).lean()
    if (sibling?.lotCode) base = sibling.lotCode.replace(LOT_CODE_SUFFIX, '')
  }
  base = base ?? `LOT-${new Date().getFullYear()}`
  const n = await Lot.countDocuments({ sourceLotId: rootId })
  const suffix = n < 26 ? String.fromCharCode(65 + n) : `Z${n - 25}`
  return `${base}-${suffix}`
}

async function newLabBatch(source: string, founderPriority = false): Promise<{ id: string; code: string }> {
  const year = new Date().getFullYear()
  const prefix = `RRTL-${year}-B`
  const n = (await LabBatch.countDocuments()) + 1
  const code = `${prefix}${String(n).padStart(2, '0')}`
  const lb = await LabBatch.create({ code, source, founderPriority })
  return { id: lb._id, code }
}

/** Mirror the web's barcode builder: RUD<mukhi>M<gradeCode><YYYY><MM><seq>. */
function buildBeadBarcode(mukhi: number, gradeCode: string, seq: number, date = new Date()): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const padded = String(seq).padStart(5, '0')
  return `RUD${mukhi}M${(gradeCode || 'NA').toUpperCase()}${yyyy}${mm}${padded}`
}

// --- Validation bodies ------------------------------------------------------

const RequestLineBody = z.object({
  lotId: z.string().min(1),
  quantity: z.number().int().min(1),
})

const CreateInspectionBody = z.object({
  sourceLocationId: z.string().min(1),
  notes: z.string().optional(),
  lines: z.array(RequestLineBody).min(1),
})

const InspectSessionBody = z.object({
  accepted: z.number().int().min(0),
  rejected: z.number().int().min(0),
  checklist: z.array(z.string()).optional(),
  notes: z.string().optional(),
})

const CreateTestingBody = z.object({
  sourceLocationId: z.string().min(1),
  priority: z.enum(['high', 'medium', 'low']),
  notes: z.string().optional(),
  lines: z.array(RequestLineBody).min(1),
})

const RejectBeadsBody = z.object({
  count: z.number().int().min(1),
  reason: z.string().optional(),
})

const CertParamsBody = z.object({
  weightGrams: z.number().optional(),
  diameterMm: z.number().optional(),
  origin: z.string().optional(),
  authentication: z.string().optional(),
  shape: z.string().optional(),
  compartment: z.string().optional(),
  specifications: z.string().optional(),
  productName: z.string().optional(),
  faces: z.number().optional(),
  authenticity: z.enum(['genuine', 'doubtful']).optional(),
  xrayObservations: z.string().optional(),
  remarks: z.string().optional(),
})

const CertifyBody = z.object({
  count: z.number().int().min(1),
  sizeTier: z.string().min(1),
  params: CertParamsBody.default({}),
  skuId: z.string().optional(),
  realImageUrls: z.array(z.string()).optional(),
  xrayImageUrls: z.array(z.string()).optional(),
  toLocationId: z.string().optional(),
})

// --- Routes -----------------------------------------------------------------

export async function labRoutes(app: FastifyInstance) {
  // Lists --------------------------------------------------------------------
  app.get('/inspection-requests', { preHandler: [requirePerm('inspection.manage')] }, async () => {
    const reqs = await InspectionRequest.find().sort({ createdAt: -1 })
    return { inspectionRequests: reqs.map((r) => r.toJSON()) }
  })

  app.get('/testing-requests', { preHandler: [requirePerm('lab.manage')] }, async () => {
    const reqs = await TestingRequest.find().sort({ createdAt: -1 })
    return { testingRequests: reqs.map((r) => r.toJSON()) }
  })

  app.get('/lab-batches', { preHandler: [requirePerm('lab.manage')] }, async () => {
    const bs = await LabBatch.find().sort({ createdAt: -1 })
    return { labBatches: bs.map((b) => b.toJSON()) }
  })

  // Inspection: create + session --------------------------------------------
  app.post('/inspection-requests', { preHandler: [requirePerm('inspection.manage')] }, async (req, reply) => {
    const parsed = CreateInspectionBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const bay = await Location.findOne({ type: 'inspection' })
    if (!bay) return reply.code(500).send({ error: 'No inspection bay is configured.' })

    const code = await nextSeqCode(InspectionRequest, `INSP-${new Date().getFullYear()}-`, 4)
    const ir = await InspectionRequest.create({
      code, sourceLocationId: input.sourceLocationId,
      requestedByUserId: actorId, notes: input.notes,
    })

    for (const ln of input.lines) {
      const lot = await Lot.findById(ln.lotId)
      if (!lot || lot.locationId !== input.sourceLocationId || !['uninspected', 'partially_certified'].includes(lot.state)) continue
      const qty = Math.min(ln.quantity, lot.quantity)
      if (qty <= 0) continue
      const from = lot.locationId
      const perBead = lot.quantity > 0 ? (lot.purchasePrice || 0) / lot.quantity : 0
      if (lot.state === 'uninspected' && qty >= lot.quantity) {
        lot.locationId = bay._id
        lot.custodianUserId = undefined
        lot.inspectionRequestId = ir._id as string
        await lot.save()
      } else {
        const rootId = lot.sourceLotId ?? lot._id
        const childPrice = Math.round(perBead * qty)
        const childCode = await childLotCode(rootId, lot.lotCode)
        await Lot.create({
          _id: `lot_${nanoid(10)}`,
          lotCode: childCode,
          batchId: lot.batchId, vendorId: lot.vendorId, mukhi: lot.mukhi,
          quantity: qty, initialQuantity: qty, purchasePrice: childPrice,
          state: 'uninspected', locationId: bay._id, custodianUserId: undefined,
          sourceLotId: rootId, inspectionRequestId: ir._id,
        })
        lot.quantity -= qty
        lot.initialQuantity = Math.max(0, lot.initialQuantity - qty)
        lot.purchasePrice = Math.max(0, (lot.purchasePrice || 0) - childPrice)
        if (lot.quantity <= 0 && lot.state === 'partially_certified') lot.state = 'consumed'
        await lot.save()
      }
      await Movement.create({
        entityKind: 'lot', entityId: ln.lotId, type: 'transfer',
        fromLocationId: from, toLocationId: bay._id, byUserId: actorId,
        note: `${code} · ${qty}× sent for inspection`,
      })
    }

    await AuditLog.create({
      actorUserId: actorId, action: 'inspection_request.create',
      entityKind: 'lot', entityId: ir._id, meta: { code, lines: input.lines.length },
    })
    return reply.code(201).send({ inspectionRequest: ir.toJSON() })
  })

  app.post('/inspection-requests/:lotId/session', { preHandler: [requirePerm('inspection.manage')] }, async (req, reply) => {
    const { lotId } = req.params as { lotId: string }
    const parsed = InspectSessionBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const lot = await Lot.findById(lotId)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })
    if (lot.state !== 'uninspected') return reply.code(400).send({ error: 'This lot is not awaiting inspection.' })
    const accepted = Math.max(0, Math.floor(input.accepted || 0))
    const rejected = Math.max(0, Math.floor(input.rejected || 0))
    const total = accepted + rejected
    if (total <= 0) return reply.code(400).send({ error: 'Enter an accepted or rejected quantity.' })
    if (total > lot.quantity) return reply.code(400).send({ error: `Only ${lot.quantity} available to inspect.` })

    const perBead = lot.quantity > 0 ? (lot.purchasePrice || 0) / lot.quantity : 0
    const rootId = lot.sourceLotId ?? lot._id
    const ir = lot.inspectionRequestId ? await InspectionRequest.findById(lot.inspectionRequestId) : null
    const sourceStore = ir?.sourceLocationId
    const lab = await Location.findOne({ type: 'lab' })

    // Accepted → split to RRTL.
    if (accepted > 0 && lab) {
      const existing = lot.inspectionRequestId
        ? await Lot.findOne({ inspectionRequestId: lot.inspectionRequestId, labBatchId: { $ne: null } }, { labBatchId: 1 }).lean()
        : null
      const labBatchId = existing?.labBatchId
        ?? (await newLabBatch(`${(await Location.findById(sourceStore))?.name ?? 'Store'} inspection`)).id
      const childCode = await childLotCode(rootId, lot.lotCode)
      await Lot.create({
        _id: `lot_${nanoid(10)}`,
        lotCode: childCode,
        batchId: lot.batchId, vendorId: lot.vendorId, mukhi: lot.mukhi,
        quantity: accepted, initialQuantity: accepted, purchasePrice: Math.round(perBead * accepted),
        state: 'sent_to_lab', locationId: lab._id, custodianUserId: lab.custodianUserId,
        sentFromLocationId: sourceStore, preLabState: 'visually_inspected',
        inspectedByUserId: actorId, labBatchId, sourceLotId: rootId,
        // Carry the inspection-request link to the accepted split so reports +
        // chip math can roll up everything that came out of this request.
        inspectionRequestId: lot.inspectionRequestId ?? undefined,
      })
    }
    // Rejected → vendor return.
    if (rejected > 0) {
      const childCode = await childLotCode(rootId, lot.lotCode)
      await Lot.create({
        _id: `lot_${nanoid(10)}`,
        lotCode: childCode,
        batchId: lot.batchId, vendorId: lot.vendorId, mukhi: lot.mukhi,
        quantity: rejected, initialQuantity: rejected, purchasePrice: Math.round(perBead * rejected),
        state: 'vendor_return', rejectStage: 'visual',
        inspectedByUserId: actorId, sourceLotId: rootId,
        // Same link as the accept-split — every outcome of this request is now
        // discoverable via `Lot.find({ inspectionRequestId })`.
        inspectionRequestId: lot.inspectionRequestId ?? undefined,
      })
    }
    // Reduce bay lot by what was processed; tag the inspector.
    lot.quantity -= total
    lot.initialQuantity = Math.max(0, lot.initialQuantity - total)
    lot.purchasePrice = Math.max(0, (lot.purchasePrice || 0) - Math.round(perBead * total))
    lot.inspectedByUserId = actorId as string
    if (lot.quantity <= 0) lot.state = 'consumed'
    await lot.save()

    await Movement.create({
      entityKind: 'lot', entityId: lot._id, type: 'inspection',
      toState: lot.state, byUserId: actorId,
      note: `${accepted} accepted → RRTL · ${rejected} vendor-return${input.notes ? ' · ' + input.notes : ''}`,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'lot.inspect_session',
      entityKind: 'lot', entityId: lot._id, meta: { accepted, rejected },
    })
    return { lot: lot.toJSON() }
  })

  // Testing request (store → RRTL direct) ------------------------------------
  app.post('/testing-requests', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const parsed = CreateTestingBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const lab = await Location.findOne({ type: 'lab' })
    if (!lab) return reply.code(500).send({ error: 'No RRTL lab is configured.' })

    // Founder fast-track: when the requester's primary role is founder, the
    // resulting TestingRequest + LabBatch get a `founderPriority` flag. The lab
    // queue ranks these above all regular work and shows a crown badge so the
    // RRTL team knows the founder is waiting on this batch personally.
    const founderPriority = (req.user as unknown as { role?: string })?.role === 'founder'

    const code = await nextSeqCode(TestingRequest, `REQ-${new Date().getFullYear()}-`, 4)
    const tr = await TestingRequest.create({
      code, sourceLocationId: input.sourceLocationId,
      requestedByUserId: actorId, priority: input.priority, notes: input.notes,
      founderPriority,
    })

    // One lab batch per testing request.
    const srcLoc = await Location.findById(input.sourceLocationId)
    const batchSource = srcLoc?.type === 'founder_store' ? `${srcLoc.name} (founder)` : (srcLoc?.name ?? 'Store')
    const batch = await newLabBatch(batchSource, founderPriority)

    for (const ln of input.lines) {
      const lot = await Lot.findById(ln.lotId)
      if (!lot || lot.locationId !== input.sourceLocationId || !['uninspected', 'visually_inspected', 'partially_certified'].includes(lot.state)) continue
      const qty = Math.min(ln.quantity, lot.quantity)
      if (qty <= 0) continue
      const from = lot.locationId
      const perBead = lot.quantity > 0 ? (lot.purchasePrice || 0) / lot.quantity : 0
      if (qty >= lot.quantity) {
        lot.preLabState = lot.state
        lot.locationId = lab._id
        lot.custodianUserId = lab.custodianUserId
        lot.state = 'sent_to_lab'
        lot.sentFromLocationId = input.sourceLocationId
        lot.testPriority = input.priority
        lot.testRequestId = tr._id as string
        lot.labBatchId = batch.id
        await lot.save()
      } else {
        const rootId = lot.sourceLotId ?? lot._id
        const childPrice = Math.round(perBead * qty)
        const childCode = await childLotCode(rootId, lot.lotCode)
        await Lot.create({
          _id: `lot_${nanoid(10)}`,
          lotCode: childCode,
          batchId: lot.batchId, vendorId: lot.vendorId, mukhi: lot.mukhi,
          quantity: qty, initialQuantity: qty, purchasePrice: childPrice,
          state: 'sent_to_lab', locationId: lab._id, custodianUserId: lab.custodianUserId,
          preLabState: lot.state, sentFromLocationId: input.sourceLocationId,
          testPriority: input.priority, testRequestId: tr._id, labBatchId: batch.id,
          sourceLotId: rootId,
        })
        lot.quantity -= qty
        lot.initialQuantity = Math.max(0, lot.initialQuantity - qty)
        lot.purchasePrice = Math.max(0, (lot.purchasePrice || 0) - childPrice)
        await lot.save()
      }
      await Movement.create({
        entityKind: 'lot', entityId: ln.lotId, type: 'transfer',
        fromLocationId: from, toLocationId: lab._id, byUserId: actorId,
        note: `${code} · ${qty}× to RRTL · ${input.priority.toUpperCase()}`,
      })
    }

    await AuditLog.create({
      actorUserId: actorId, action: 'testing_request.create',
      entityKind: 'lot', entityId: tr._id, meta: { code, lines: input.lines.length, priority: input.priority },
    })
    return reply.code(201).send({ testingRequest: tr.toJSON() })
  })

  // Lab batch claim / release ------------------------------------------------
  app.post('/lab-batches/:id/claim', { preHandler: [requirePerm('lab.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const actorId = req.user!._id
    // Atomic claim — only set claimedByUserId if currently unclaimed OR already-mine.
    const claimed = await LabBatch.findOneAndUpdate(
      { _id: id, $or: [{ claimedByUserId: null }, { claimedByUserId: actorId }] },
      { $set: { claimedByUserId: actorId, claimedAt: new Date() } },
      { new: true },
    )
    if (!claimed) {
      const existing = await LabBatch.findById(id)
      if (!existing) return reply.code(404).send({ error: 'Batch not found.' })
      return reply.code(409).send({ error: 'Already claimed by another member.' })
    }
    await AuditLog.create({
      actorUserId: actorId, action: 'lab_batch.claim',
      entityKind: 'lab_batch', entityId: claimed._id, meta: { code: claimed.code },
    })
    return { labBatch: claimed.toJSON() }
  })

  app.post('/lab-batches/:id/release', { preHandler: [requirePerm('lab.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const actorId = req.user!._id
    const b = await LabBatch.findById(id)
    if (!b) return reply.code(404).send({ error: 'Batch not found.' })
    b.claimedByUserId = undefined
    b.claimedAt = undefined
    await b.save()
    await AuditLog.create({
      actorUserId: actorId, action: 'lab_batch.release',
      entityKind: 'lab_batch', entityId: id, meta: { code: b.code },
    })
    return { labBatch: b.toJSON() }
  })

  // Reject request (whole lot returns to source store) -----------------------
  app.post('/lots/:id/reject-request', { preHandler: [requirePerm('lab.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const actorId = req.user!._id
    const lot = await Lot.findById(id)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })
    if (!['sent_to_lab', 'partially_certified'].includes(lot.state)) {
      return reply.code(400).send({ error: 'Only lots at the lab can be returned.' })
    }
    const backTo = lot.sentFromLocationId
    const dest = backTo ? await Location.findById(backTo) : null
    if (!dest) return reply.code(400).send({ error: 'No source store recorded for this lot.' })

    const restoredState = lot.preLabState ?? 'uninspected'
    const from = lot.locationId
    // If parent lot exists at the source store in the same NT state, merge back.
    const parent = lot.sourceLotId ? await Lot.findById(lot.sourceLotId) : null
    if (parent && parent._id !== lot._id && parent.locationId === dest._id && parent.state === restoredState) {
      parent.quantity += lot.quantity
      parent.initialQuantity += lot.initialQuantity
      parent.purchasePrice = (parent.purchasePrice || 0) + (lot.purchasePrice || 0)
      await parent.save()
      await lot.deleteOne()
      await Movement.create({
        entityKind: 'lot', entityId: parent._id, type: 'transfer',
        fromLocationId: from, toLocationId: dest._id, byUserId: actorId,
        note: `Request cancelled — ${lot.quantity}× merged back into ${parent.lotCode} at ${dest.name}`,
      })
      await AuditLog.create({
        actorUserId: actorId, action: 'lot.reject_request',
        entityKind: 'lot', entityId: parent._id, meta: { returnedTo: dest._id, mergedFrom: lot.lotCode },
      })
      return { lot: parent.toJSON(), merged: true }
    }
    // Standalone return.
    lot.locationId = dest._id
    lot.custodianUserId = dest.custodianUserId
    lot.state = restoredState
    lot.sentFromLocationId = undefined
    lot.testPriority = undefined
    lot.testRequestId = undefined
    lot.preLabState = undefined
    await lot.save()
    await Movement.create({
      entityKind: 'lot', entityId: id, type: 'transfer',
      fromLocationId: from, toLocationId: dest._id, byUserId: actorId,
      note: `Request cancelled — returned to ${dest.name}`,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'lot.reject_request',
      entityKind: 'lot', entityId: id, meta: { returnedTo: dest._id },
    })
    return { lot: lot.toJSON(), merged: false }
  })

  // Reject beads at lab (split off rejected portion) -------------------------
  app.post('/lots/:id/reject-rrtl-beads', { preHandler: [requirePerm('lab.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = RejectBeadsBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { count, reason } = parsed.data
    const actorId = req.user!._id

    const lot = await Lot.findById(id)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })
    const qty = Math.min(count, lot.quantity)
    if (qty <= 0) return reply.code(400).send({ error: 'Nothing to reject.' })

    const prevState = lot.state
    const perBead = lot.quantity > 0 ? (lot.purchasePrice || 0) / lot.quantity : 0
    const rejPrice = Math.round(perBead * qty)
    const rootId = lot.sourceLotId ?? lot._id
    const childCode = await childLotCode(rootId, lot.lotCode)
    await Lot.create({
      _id: `lot_${nanoid(10)}`,
      lotCode: childCode,
      batchId: lot.batchId, vendorId: lot.vendorId, mukhi: lot.mukhi,
      quantity: qty, initialQuantity: qty, purchasePrice: rejPrice,
      state: 'rejected', rejectStage: 'rrtl',
      rejectedByUserId: actorId, rejectedAt: new Date(),
      sourceLotId: rootId,
    })
    lot.quantity -= qty
    lot.initialQuantity = Math.max(0, lot.initialQuantity - qty)
    lot.purchasePrice = Math.max(0, (lot.purchasePrice || 0) - rejPrice)
    if (lot.quantity <= 0) lot.state = 'consumed'
    await lot.save()
    await Movement.create({
      entityKind: 'lot', entityId: id, type: 'inspection',
      fromState: prevState, toState: 'rejected', byUserId: actorId,
      reason, note: `${qty}× rejected by RRTL`,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'lot.reject_rrtl',
      entityKind: 'lot', entityId: id, meta: { qty, reason },
    })
    return { lot: lot.toJSON() }
  })

  // Certify beads (mint Bead + Certificate rows) -----------------------------
  app.post('/lots/:id/certify', { preHandler: [requirePerm('lab.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = CertifyBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const lot = await Lot.findById(id)
    if (!lot) return reply.code(404).send({ error: 'Lot not found.' })
    if (lot.quantity < input.count) return reply.code(400).send({ error: `Only ${lot.quantity} bead(s) remain in this lot.` })

    // High-value beads surface on the dashboard's "High-value holdings" tile.
    // The threshold is 14+ Mukhi for numbered grades, OR any named variety
    // (Ganesh / Gaurishankar / Trijuti / Sawar) — those are individually
    // priced premium beads regardless of mukhi.
    const highValue = (lot.mukhi != null && lot.mukhi >= 14) || lot.varietyName != null
    // Placement rule:
    //   1. Explicit toLocationId from the caller wins (operator override).
    //   2. Else high-value → Founder Vault (Store T) by convention.
    //   3. Else the default Mumbai Main Store / first retail store.
    // The custodian on the bead follows the placement so audits stay clean.
    const explicit = input.toLocationId ? await Location.findById(input.toLocationId) : null
    const vault = highValue ? await Location.findOne({ type: 'founder_store' }) : null
    const mainStore = await Location.findOne({ code: 'MUM' }) ?? await Location.findOne({ type: 'retail_store' })
    const placement = explicit ?? vault ?? mainStore
    const destId = placement?._id ?? lot.locationId

    // Grade code from the SizeGrade master.
    const grade = await SizeGrade.findOne({ name: input.sizeTier })
    const gradeCode = grade?.code ?? String(input.sizeTier)

    // Price from SKU master (individually-priced → undefined, super admin sets later).
    let masterPrice: number | undefined
    if (input.skuId) {
      const sku = await SKU.findById(input.skuId)
      masterPrice = sku?.individuallyPriced ? undefined : sku?.basePrice
    }

    const perBead = lot.quantity > 0 ? (lot.purchasePrice || 0) / lot.quantity : 0
    const totalBeads = await Bead.countDocuments()
    const totalCerts = await Certificate.countDocuments()
    const minted: unknown[] = []
    const certCreated: unknown[] = []
    const year = new Date().getFullYear()

    for (let i = 0; i < input.count; i++) {
      const seq = totalBeads + 1 + i
      const beadId = `bead_${nanoid(10)}`
      const certId = `cert_${nanoid(10)}`
      const barcode = buildBeadBarcode(lot.mukhi, gradeCode, seq)
      const now = new Date()
      const bead = await Bead.create({
        _id: beadId, barcode,
        lotId: lot._id, batchId: lot.batchId, vendorId: lot.vendorId,
        mukhi: lot.mukhi, sizeTier: input.sizeTier, state: 'sellable', locationId: destId,
        custodianUserId: placement?.custodianUserId ?? lot.custodianUserId,
        certificateId: certId, costValue: perBead,
        skuId: input.skuId, price: masterPrice, highValue,
        packedAt: now,
      })
      const cert = await Certificate.create({
        _id: certId,
        certNo: `RRTL-${year}-${String(totalCerts + 1 + i).padStart(5, '0')}`,
        beadId, issuedByUserId: actorId, issuedAt: now, testedAt: now,
        params: input.params,
        realImageUrls: input.realImageUrls ?? [],
        xrayImageUrls: input.xrayImageUrls ?? [],
      })
      minted.push(bead.toJSON())
      certCreated.push(cert.toJSON())
      await Movement.create({
        entityKind: 'bead', entityId: beadId, type: 'certified',
        toState: 'sellable', toLocationId: destId, byUserId: actorId,
        note: `${input.params.productName ?? (lot.varietyName ? `${lot.varietyName} ${input.sizeTier}` : `${lot.mukhi} Mukhi ${input.sizeTier}`)} certified → ${placement?.name ?? 'store'}`,
      })
    }

    lot.quantity -= input.count
    lot.purchasePrice = Math.max(0, (lot.purchasePrice || 0) - perBead * input.count)
    lot.state = lot.quantity <= 0 ? 'consumed' : 'partially_certified'
    await lot.save()
    await AuditLog.create({
      actorUserId: actorId, action: 'lot.certify',
      entityKind: 'lot', entityId: lot._id, meta: { count: input.count },
    })
    return reply.code(201).send({ beads: minted, certificates: certCreated, lot: lot.toJSON() })
  })
}
