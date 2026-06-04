// ============================================================================
// Dispatches — Phase 4c-6a.
//
//   GET    /api/dispatches                        — list (?status= ?toExhibitionId= ?limit=)
//   POST   /api/dispatches                        — create (pack-gate, reserves beads/combos)
//   POST   /api/dispatches/:id/accept             — recommender-code gated acceptance
//   POST   /api/dispatches/transfer-in            — Mumbai recall / inward (handles in-transit recall)
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Dispatch } from '../models/Dispatch.js'
import { Bead } from '../models/Bead.js'
import { Combination } from '../models/Combination.js'
import { Exhibition } from '../models/Exhibition.js'
import { Location } from '../models/Location.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'

const ENTITY_KIND = z.enum(['lot', 'bead', 'combination', 'sku'])

const ItemBody = z.object({
  kind: ENTITY_KIND,
  id: z.string().min(1),
})

const CreateDispatchBody = z.object({
  fromLocationId: z.string().min(1),
  toLocationId: z.string().min(1),
  toExhibitionId: z.string().optional(),
  items: z.array(ItemBody).min(1, 'Pick at least one item to dispatch.'),
  note: z.string().optional(),
})

const AcceptDecision = z.object({
  kind: ENTITY_KIND,
  id: z.string().min(1),
  accepted: z.boolean(),
  note: z.string().optional(),
})

const AcceptBody = z.object({
  decisions: z.array(AcceptDecision).min(1),
  code: z.string().min(1, 'Recommender code is required.'),
})

const TransferInBody = z.object({
  items: z.array(ItemBody).min(1, 'Pick at least one item to receive.'),
})

const ListQuery = z.object({
  status: z.enum(['dispatched', 'in_transit', 'partially_accepted', 'accepted', 'rejected', 'cancelled']).optional(),
  toExhibitionId: z.string().optional(),
  toLocationId: z.string().optional(),
  limit: z.string().optional(),
})

/** DSP-YYYY-NNNN allocator — find-max on the year prefix. */
async function nextDispatchCode(): Promise<string> {
  const year = new Date().getFullYear()
  const prefix = `DSP-${year}-`
  const docs = await Dispatch.find({ code: { $regex: `^${prefix}` } }, { code: 1 }).lean()
  const max = docs.reduce((m, d) => {
    const n = parseInt((d.code || '').slice(prefix.length).replace(/\D/g, ''), 10)
    return isNaN(n) ? m : Math.max(m, n)
  }, 0)
  return `${prefix}${String(max + 1).padStart(4, '0')}`
}

export async function dispatchesRoutes(app: FastifyInstance) {
  app.get('/dispatches', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const parsed = ListQuery.safeParse(req.query)
    if (!parsed.success) return { dispatches: [] }
    const q = parsed.data
    const filter: Record<string, unknown> = {}
    if (q.status) filter.status = q.status
    if (q.toExhibitionId) filter.toExhibitionId = q.toExhibitionId
    if (q.toLocationId) filter.toLocationId = q.toLocationId
    const limit = Math.min(5000, Number(q.limit ?? 2000))
    const dsps = await Dispatch.find(filter).sort({ dispatchedAt: -1 }).limit(limit)
    return { dispatches: dsps.map((d) => d.toJSON()) }
  })

  // Create — Mumbai → exhibition OR Mumbai → retail store. Pack-gate refuses
  // any bead missing packedAt (RRTL must pack first). Each accepted bead/combo
  // gets reserved + a Movement('dispatch') row.
  app.post('/dispatches', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const parsed = CreateDispatchBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    // Pack gate — every bead leaving the lab must carry the RRTL pack stamp.
    const beadIds = input.items.filter((i) => i.kind === 'bead').map((i) => i.id)
    const beads = await Bead.find({ _id: { $in: beadIds } })
    const unpacked = beads.filter((b) => !b.packedAt)
    if (unpacked.length > 0) {
      const sample = unpacked.slice(0, 3).map((b) => b.barcode).join(', ')
      return reply.code(409).send({
        error: `${unpacked.length} bead${unpacked.length === 1 ? '' : 's'} not packed yet (${sample}${unpacked.length > 3 ? '…' : ''}). RRTL must pack before dispatch.`,
      })
    }

    // Exhibition-active gate — server-side defence to mirror the client-side
    // filter. Planned exhibitions don't receive stock; closed exhibitions are
    // wound down. Only 'active' exhibitions can be a dispatch destination.
    if (input.toExhibitionId) {
      const dest = await Exhibition.findById(input.toExhibitionId)
      if (!dest) return reply.code(404).send({ error: 'Destination exhibition not found.' })
      if (dest.status === 'planned') return reply.code(409).send({ error: `${dest.name} is still planned — super admin must activate it before stock can be dispatched.` })
      if (dest.status === 'closed') return reply.code(409).send({ error: `${dest.name} is closed — stock can no longer be dispatched there.` })
    }

    const code = await nextDispatchCode()
    const dsp = await Dispatch.create({
      code,
      fromLocationId: input.fromLocationId,
      toLocationId: input.toLocationId,
      toExhibitionId: input.toExhibitionId,
      items: input.items.map((i) => ({ kind: i.kind, id: i.id })),
      status: 'dispatched',
      dispatchedByUserId: actorId,
      dispatchedAt: new Date(),
      note: input.note,
    })

    // Reserve beads + combos.
    for (const item of input.items) {
      if (item.kind === 'bead') {
        const bead = beads.find((b) => b._id === item.id)
        if (bead && bead.state === 'sellable') { bead.state = 'reserved'; await bead.save() }
        await Movement.create({
          entityKind: 'bead', entityId: item.id, type: 'dispatch',
          fromLocationId: input.fromLocationId, byUserId: actorId, barcodeScanned: true, note: code,
        })
      } else if (item.kind === 'combination') {
        const combo = await Combination.findById(item.id)
        if (combo && ['sellable', 'assembled'].includes(combo.state)) { combo.state = 'reserved'; await combo.save() }
        await Movement.create({
          entityKind: 'combination', entityId: item.id, type: 'dispatch',
          fromLocationId: input.fromLocationId, byUserId: actorId, note: code,
        })
      }
    }

    await AuditLog.create({
      actorUserId: actorId, action: 'dispatch.create',
      entityKind: 'dispatch', entityId: dsp._id,
      meta: { count: input.items.length, to: input.toExhibitionId ?? input.toLocationId },
    })

    // Founder Vault destinations skip the recommender-code acceptance step —
    // the founder personally controls both ends of the transfer, so there's
    // nobody at the other end to "scan and approve". Auto-promote everything
    // to sellable at the vault and stamp the dispatch as accepted in the same
    // request. Same accept-Movement rows + audit entry get written so the
    // lifecycle ledger looks identical to a recommender-accepted transfer.
    if (!input.toExhibitionId) {
      const destLoc = await Location.findById(input.toLocationId)
      if (destLoc?.type === 'founder_store') {
        for (const item of input.items) {
          if (item.kind === 'bead') {
            const bead = beads.find((b) => b._id === item.id)
            if (bead) {
              bead.state = 'sellable'
              bead.locationId = destLoc._id
              if (destLoc.custodianUserId) bead.custodianUserId = destLoc.custodianUserId
              await bead.save()
              await Movement.create({
                entityKind: 'bead', entityId: item.id, type: 'accept',
                toState: 'sellable', toLocationId: destLoc._id, byUserId: actorId,
                note: `${code} · auto-accepted at Founder Vault`,
              })
            }
          } else if (item.kind === 'combination') {
            const combo = await Combination.findById(item.id)
            if (combo) {
              combo.state = 'sellable'
              combo.locationId = destLoc._id
              for (const bid of combo.componentBeadIds) {
                const b = await Bead.findById(bid)
                if (b) { b.locationId = destLoc._id; await b.save() }
              }
              await combo.save()
              await Movement.create({
                entityKind: 'combination', entityId: item.id, type: 'accept',
                toLocationId: destLoc._id, byUserId: actorId,
                note: `${code} · auto-accepted at Founder Vault`,
              })
            }
          }
        }
        for (const it of dsp.items) it.accepted = true
        dsp.status = 'accepted'
        dsp.acceptedByUserId = actorId as string
        dsp.acceptedAt = new Date()
        await dsp.save()
        await AuditLog.create({
          actorUserId: actorId, action: 'dispatch.accept',
          entityKind: 'dispatch', entityId: dsp._id,
          meta: { auto: true, count: input.items.length, reason: 'founder_store destination — no recommender code required' },
        })
      }
    }

    return reply.code(201).send({ dispatch: dsp.toJSON() })
  })

  // Accept — recommender code gates EVERY decision. Accepted items move to
  // the destination (exhibition or retail store) as sellable + the bead's
  // custodian flips to the destination's first recommender. Declined items
  // go back to the source as sellable. Already-recalled items skip.
  app.post('/dispatches/:id/accept', { preHandler: [requirePerm('exhibition.accept')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = AcceptBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { decisions, code } = parsed.data
    const actorId = req.user!._id

    const dsp = await Dispatch.findById(id)
    if (!dsp) return reply.code(404).send({ error: 'Dispatch not found.' })
    if (['accepted', 'rejected', 'cancelled'].includes(dsp.status)) {
      return reply.code(400).send({ error: 'Dispatch is already closed.' })
    }

    // Resolve destination: exhibition OR any retail store (Mumbai included).
    // The earlier `$ne: 'loc_mum'` blocked vault → Mumbai dispatches from being
    // accepted, stranding the stock in `reserved` state with no UI path forward.
    const ex = dsp.toExhibitionId ? await Exhibition.findById(dsp.toExhibitionId) : null
    const storeLoc = !ex
      ? await Location.findOne({ _id: dsp.toLocationId, type: 'retail_store' })
      : null

    // Code gate — match against exhibition's OR store's recommenderCodes.
    // Exception: an INTERNAL move from the founder vault into Mumbai (the head
    // office) is between the same business unit, so the recommender-code gate
    // is skipped. External destinations (exhibitions, Delhi retail) still
    // require the code as before.
    const isInternalToMumbai = !ex && storeLoc?._id === 'loc_mum'
    if (!isInternalToMumbai) {
      const codes = [...(ex?.recommenderCodes ?? []), ...(storeLoc?.recommenderCodes ?? [])]
      if (!codes.some((c) => c.code === code)) {
        return reply.code(403).send({ error: 'Invalid recommender secret code.' })
      }
    }

    const destLocId = ex?.locationId ?? storeLoc?._id
    const destCustodian = ex?.recommenderUserIds?.[0] ?? storeLoc?.recommenderUserIds?.[0]

    for (const d of decisions) {
      const item = dsp.items.find((it) => it.kind === d.kind && it.id === d.id)
      if (!item || item.recalled) continue
      item.accepted = d.accepted
      item.note = d.note

      if (d.kind === 'bead') {
        const bead = await Bead.findById(d.id)
        if (!bead) continue
        if (d.accepted && destLocId) {
          bead.state = 'sellable'
          bead.locationId = destLocId
          if (destCustodian) bead.custodianUserId = destCustodian
          await bead.save()
          await Movement.create({
            entityKind: 'bead', entityId: d.id, type: 'accept',
            toState: 'sellable', toLocationId: destLocId, byUserId: actorId, barcodeScanned: true,
          })
        } else {
          // Declined or no resolvable dest → back to source.
          bead.state = 'sellable'
          bead.locationId = dsp.fromLocationId
          await bead.save()
          await Movement.create({
            entityKind: 'bead', entityId: d.id, type: 'state_change',
            toState: 'sellable', toLocationId: dsp.fromLocationId, byUserId: actorId,
            reason: d.note ?? 'Marked missing at acceptance',
          })
        }
      } else if (d.kind === 'combination') {
        const combo = await Combination.findById(d.id)
        if (!combo) continue
        combo.state = 'sellable'
        if (d.accepted && destLocId) {
          combo.locationId = destLocId
          // Component beads follow the product to the destination.
          for (const bid of combo.componentBeadIds) {
            const b = await Bead.findById(bid)
            if (b) { b.locationId = destLocId; await b.save() }
          }
        } else {
          combo.locationId = dsp.fromLocationId
        }
        await combo.save()
        await Movement.create({
          entityKind: 'combination', entityId: d.id,
          type: d.accepted ? 'accept' : 'state_change',
          toLocationId: combo.locationId, byUserId: actorId,
          reason: d.accepted ? undefined : (d.note ?? 'Marked missing at acceptance'),
        })
      }
    }

    const remaining = dsp.items.filter((i) => !i.recalled)
    const accepted = remaining.filter((i) => i.accepted).length
    dsp.status = remaining.length === 0
      ? 'rejected'
      : accepted === remaining.length
        ? 'accepted'
        : accepted === 0
          ? 'rejected'
          : 'partially_accepted'
    dsp.acceptedByUserId = actorId as string
    dsp.acceptedAt = new Date()
    await dsp.save()

    await AuditLog.create({
      actorUserId: actorId, action: 'dispatch.accept',
      entityKind: 'dispatch', entityId: dsp._id,
      meta: { accepted, total: dsp.items.length },
    })
    return { dispatch: dsp.toJSON() }
  })

  // Transfer In — Mumbai receives out-of-Mumbai stock (returns from a store
  // or on-site exhibition) AND/OR recalls in-transit items from a still-
  // 'dispatched' dispatch. Items destined for a pending dispatch get marked
  // recalled; if every item in a dispatch ends up recalled, status flips to
  // 'cancelled'.
  app.post('/dispatches/transfer-in', { preHandler: [requirePerm('inventory.transition')] }, async (req, reply) => {
    const parsed = TransferInBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const actorId = req.user!._id

    const dest = await Location.findOne({ code: 'MUM' }) ?? await Location.findOne({ type: 'retail_store' })
    if (!dest) return reply.code(500).send({ error: 'Mumbai Main Store not found.' })

    const touched = new Set<string>()
    const recallInDispatch = async (kind: string, id: string): Promise<boolean> => {
      // Any dispatched (still-pending) dispatch with this item still un-recalled.
      const dsp = await Dispatch.findOne({ status: 'dispatched', 'items.kind': kind, 'items.id': id, 'items.recalled': { $ne: true } } as never)
      if (!dsp) return false
      const it = dsp.items.find((x) => x.kind === kind && x.id === id)
      if (!it) return false
      it.recalled = true
      it.accepted = false
      it.note = 'Recalled to Mumbai via Transfer In'
      await dsp.save()
      touched.add(String(dsp._id))
      return true
    }

    for (const i of parsed.data.items) {
      if (i.kind === 'bead') {
        const bead = await Bead.findById(i.id)
        if (!bead) continue
        const from = bead.locationId
        const inTransit = bead.state === 'reserved'
        if (inTransit) await recallInDispatch('bead', i.id)
        bead.state = 'sellable'
        bead.locationId = dest._id
        if (dest.custodianUserId) bead.custodianUserId = dest.custodianUserId
        await bead.save()
        await Movement.create({
          entityKind: 'bead', entityId: i.id, type: 'transfer',
          fromLocationId: from, toLocationId: dest._id, byUserId: actorId, barcodeScanned: true,
          note: inTransit ? 'Recalled to Mumbai (in transit)' : 'Returned to Mumbai Main Store',
        })
      } else if (i.kind === 'combination') {
        const combo = await Combination.findById(i.id)
        if (!combo) continue
        const from = combo.locationId
        const inTransit = combo.state === 'reserved'
        if (inTransit) await recallInDispatch('combination', i.id)
        combo.state = 'sellable'
        combo.locationId = dest._id
        await combo.save()
        for (const bid of combo.componentBeadIds) {
          const b = await Bead.findById(bid)
          if (b) { b.locationId = dest._id; await b.save() }
        }
        await Movement.create({
          entityKind: 'combination', entityId: i.id, type: 'transfer',
          fromLocationId: from, toLocationId: dest._id, byUserId: actorId,
          note: inTransit ? 'Recalled to Mumbai (in transit)' : 'Returned to Mumbai Main Store',
        })
      }
    }

    // Any touched dispatch that's now 100% recalled → cancelled.
    for (const dspId of touched) {
      const dsp = await Dispatch.findById(dspId)
      if (dsp && dsp.items.every((it) => it.recalled)) {
        dsp.status = 'cancelled'
        dsp.acceptedByUserId = actorId as string
        dsp.acceptedAt = new Date()
        await dsp.save()
      }
    }

    await AuditLog.create({
      actorUserId: actorId, action: 'transfer.in',
      entityKind: 'location', entityId: dest._id,
      meta: { count: parsed.data.items.length, recalled: touched.size },
    })
    return { ok: true, recalledDispatches: touched.size }
  })
}
