// ============================================================================
// Catalog routes — SizeGrade master, SKU (price master), Conversion ledger.
//
//   GET    /api/sizegrades                — list (sorted by order)
//   POST   /api/sizegrades                — create (catalog.manage)
//   PATCH  /api/sizegrades/:id            — update
//   DELETE /api/sizegrades/:id            — delete (blocked if in use)
//
//   GET    /api/skus                      — list
//   POST   /api/skus                      — create
//   PATCH  /api/skus/:id                  — update (basePrice / title / active)
//
//   GET    /api/conversions               — read-only ledger. Writes happen
//                                           server-side inside PATCH /beads/:id/convert.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { SKU } from '../models/SKU.js'
import { SizeGrade } from '../models/SizeGrade.js'
import { Conversion } from '../models/Conversion.js'
import { Combination } from '../models/Combination.js'
import { Bead } from '../models/Bead.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'

const COMBINATION_TYPES = ['combination', 'mala', 'saraswati_bandh', 'rashtra_bandh', 'custom'] as const

/** Category letter prefix on assembled-product barcodes so a finished Mala /
 *  Bandh / Combination can never share its prefix with a single bead variety
 *  (e.g. the Gauri-Shankar single bead is `GAU…` and the Gauri-Shankar Kantha
 *  mala is `MGAU…`). Mirrors web's productPrefix.
 *    B = Bandh, C = Combination, M = Mala, X = Custom (ad-hoc / no SKU). */
type AssembledCategory = 'bandh' | 'combination' | 'mala' | 'custom'
const CATEGORY_LETTER: Record<AssembledCategory, string> = { bandh: 'B', combination: 'C', mala: 'M', custom: 'X' }

function productPrefix(name: string, category: AssembledCategory = 'custom'): string {
  const stem = (name.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'PRD').padEnd(3, 'X')
  return `${CATEGORY_LETTER[category]}${stem}`
}

/** Standalone-product barcode (price-print label only — NOT RUD bead identity). */
function buildProductBarcode(prefix: string, seq: number, date = new Date()): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const padded = String(seq).padStart(5, '0')
  return `${prefix.toUpperCase()}${yyyy}${mm}${padded}`
}

/** CMB-YYYY-NNNN allocator — find-max on the year prefix. */
async function nextCombinationCode(): Promise<string> {
  const year = new Date().getFullYear()
  const prefix = `CMB-${year}-`
  const docs = await Combination.find({ code: { $regex: `^${prefix}` } }, { code: 1 }).lean()
  const max = docs.reduce((m, d) => {
    const n = parseInt((d.code || '').slice(prefix.length).replace(/\D/g, ''), 10)
    return isNaN(n) ? m : Math.max(m, n)
  }, 0)
  return `${prefix}${String(max + 1).padStart(4, '0')}`
}

/** Next barcode sequence number — count of combinations that already carry a barcode. */
async function nextBarcodeSeq(): Promise<number> {
  return (await Combination.countDocuments({ barcode: { $exists: true, $ne: null } })) + 1
}

const SizeGradeBody = z.object({
  name: z.string().min(1).trim(),
  code: z.string().min(1).trim(),
  order: z.number().int().min(0).optional(),
  active: z.boolean().optional(),
})

const SizeGradePatchBody = SizeGradeBody.partial()

const SKUBody = z.object({
  sku: z.string().min(1).trim(),
  title: z.string().min(1).trim(),
  description: z.string().optional(),
  category: z.enum(['single', 'combination', 'mala', 'bandh', 'loose']),
  mukhi: z.number().int().min(1).optional(),
  sizeTier: z.string().optional(),
  basePrice: z.number().min(0),
  individuallyPriced: z.boolean().optional(),
  currency: z.string().default('INR'),
  active: z.boolean().optional(),
})

const SKUPatchBody = SKUBody.partial()

const CreateCombinationBody = z.object({
  title: z.string().min(1).trim(),
  type: z.enum(COMBINATION_TYPES),
  componentBeadIds: z.array(z.string().min(1)).min(1, 'Pick at least one component bead.'),
  makerUserId: z.string().optional(),
  price: z.number().min(0),
  locationId: z.string().min(1),
})

const CreateStandaloneBody = z.object({
  skuId: z.string().min(1),
  componentBeadIds: z.array(z.string().min(1)).min(1, 'Pick at least one component bead.'),
  toLocationId: z.string().optional(),
})

const BreakBody = z.object({
  reason: z.string().min(1, 'Reason is required.').default('Broken into component beads'),
  toLocationId: z.string().optional(),
})

export async function catalogRoutes(app: FastifyInstance) {
  // SizeGrade ----------------------------------------------------------------
  app.get('/sizegrades', { preHandler: [requirePerm('inventory.view')] }, async () => {
    const grades = await SizeGrade.find().sort({ order: 1, name: 1 })
    return { sizeGrades: grades.map((g) => g.toJSON()) }
  })

  app.post('/sizegrades', { preHandler: [requirePerm('product.manage')] }, async (req, reply) => {
    const parsed = SizeGradeBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    // Auto-allocate order = max+1 when not supplied.
    let order = parsed.data.order
    if (order == null) {
      const top = await SizeGrade.find({}, { order: 1 }).sort({ order: -1 }).limit(1).lean()
      order = (top[0]?.order ?? 0) + 1
    }
    try {
      const g = await SizeGrade.create({ ...parsed.data, order, active: parsed.data.active ?? true })
      await AuditLog.create({ actorUserId: req.user!._id, action: 'sizegrade.create', entityKind: 'sizegrade', entityId: g._id, meta: { name: g.name, code: g.code } })
      return reply.code(201).send({ sizeGrade: g.toJSON() })
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed.'
      return reply.code(409).send({ error: /duplicate/i.test(msg) ? 'A grade with that name or code already exists.' : msg })
    }
  })

  app.patch('/sizegrades/:id', { preHandler: [requirePerm('product.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SizeGradePatchBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const g = await SizeGrade.findByIdAndUpdate(id, parsed.data, { new: true })
    if (!g) return reply.code(404).send({ error: 'Size grade not found.' })
    await AuditLog.create({ actorUserId: req.user!._id, action: 'sizegrade.update', entityKind: 'sizegrade', entityId: g._id, meta: parsed.data })
    return { sizeGrade: g.toJSON() }
  })

  app.delete('/sizegrades/:id', { preHandler: [requirePerm('product.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const g = await SizeGrade.findById(id)
    if (!g) return reply.code(404).send({ error: 'Size grade not found.' })
    // Block delete when any bead or SKU still references this grade name.
    const beadCount = await Bead.countDocuments({ sizeTier: g.name })
    const skuCount = await SKU.countDocuments({ sizeTier: g.name })
    if (beadCount + skuCount > 0) {
      return reply.code(409).send({ error: `In use by ${beadCount} bead(s) and ${skuCount} SKU(s).` })
    }
    await g.deleteOne()
    await AuditLog.create({ actorUserId: req.user!._id, action: 'sizegrade.delete', entityKind: 'sizegrade', entityId: id, meta: { name: g.name } })
    return { ok: true }
  })

  // SKU ----------------------------------------------------------------------
  app.get('/skus', { preHandler: [requirePerm('inventory.view')] }, async () => {
    const skus = await SKU.find().sort({ category: 1, mukhi: 1, sizeTier: 1, title: 1 })
    return { skus: skus.map((s) => s.toJSON()) }
  })

  app.post('/skus', { preHandler: [requirePerm('product.manage')] }, async (req, reply) => {
    const parsed = SKUBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    try {
      const s = await SKU.create({ ...parsed.data, active: parsed.data.active ?? true })
      await AuditLog.create({ actorUserId: req.user!._id, action: 'sku.create', entityKind: 'sku', entityId: s._id, meta: { sku: s.sku, basePrice: s.basePrice } })
      return reply.code(201).send({ sku: s.toJSON() })
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed.'
      return reply.code(409).send({ error: /duplicate/i.test(msg) ? 'A SKU with that code or (mukhi, grade) already exists.' : msg })
    }
  })

  app.patch('/skus/:id', { preHandler: [requirePerm('product.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SKUPatchBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const s = await SKU.findByIdAndUpdate(id, parsed.data, { new: true })
    if (!s) return reply.code(404).send({ error: 'SKU not found.' })
    await AuditLog.create({ actorUserId: req.user!._id, action: 'sku.update', entityKind: 'sku', entityId: s._id, meta: parsed.data })
    return { sku: s.toJSON() }
  })

  // Conversion ledger --------------------------------------------------------
  app.get('/conversions', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const q = req.query as { beadId?: string; limit?: string }
    const filter: Record<string, unknown> = {}
    if (q.beadId) filter.beadId = q.beadId
    const limit = Math.min(5000, Number(q.limit ?? 2000))
    const convs = await Conversion.find(filter).sort({ createdAt: -1 }).limit(limit)
    return { conversions: convs.map((c) => c.toJSON()) }
  })

  // Combinations -------------------------------------------------------------
  app.get('/combinations', { preHandler: [requirePerm('inventory.view')] }, async (req) => {
    const q = req.query as { state?: string; locationId?: string; limit?: string }
    const filter: Record<string, unknown> = {}
    if (q.state) filter.state = q.state
    if (q.locationId) filter.locationId = q.locationId
    const limit = Math.min(5000, Number(q.limit ?? 2000))
    const combos = await Combination.find(filter).sort({ createdAt: -1 }).limit(limit)
    return { combinations: combos.map((c) => c.toJSON()) }
  })

  // Custom combination — creator-supplied title + price + components. No SKU
  // (custom builds aren't catalog entries). Component beads must be free
  // (state='sellable' AND no combinationId); they flip to 'recombined' and
  // their combinationId points at the new product.
  app.post('/combinations', { preHandler: [requirePerm('combination.manage')] }, async (req, reply) => {
    const parsed = CreateCombinationBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const components = await Bead.find({ _id: { $in: input.componentBeadIds } })
    if (components.length !== input.componentBeadIds.length) {
      return reply.code(400).send({ error: 'Some component beads were not found.' })
    }
    if (components.some((b) => b.state !== 'sellable' || b.combinationId)) {
      return reply.code(400).send({ error: 'All components must be free, sellable beads.' })
    }

    const code = await nextCombinationCode()
    const seq = await nextBarcodeSeq()
    // Custom-combination route — the operator-picked type drives the category
    // letter; everything outside the assembled set collapses to 'custom' (X).
    const customCategory: AssembledCategory = input.type === 'combination' || input.type === 'mala' ? input.type : 'custom'
    const barcode = buildProductBarcode(productPrefix(input.title, customCategory), seq)
    const combo = await Combination.create({
      code, barcode, title: input.title, type: input.type,
      componentBeadIds: input.componentBeadIds, makerUserId: input.makerUserId,
      createdByUserId: actorId, state: 'sellable', price: input.price, locationId: input.locationId,
    })

    for (const bead of components) {
      bead.state = 'recombined'
      bead.combinationId = combo._id
      await bead.save()
      await Movement.create({
        entityKind: 'bead', entityId: bead._id, type: 'combine',
        toState: 'recombined', byUserId: actorId, note: `${combo.title} (${barcode})`,
      })
    }
    await AuditLog.create({
      actorUserId: actorId, action: 'combination.create',
      entityKind: 'combination', entityId: combo._id,
      meta: { barcode, components: components.length },
    })
    return reply.code(201).send({ combination: combo.toJSON() })
  })

  // Standalone product (bandh) — built against a catalog SKU. Title/price/
  // barcode-prefix come from the SKU. Components flip to 'recombined' at the
  // destination location (Mumbai by default; exhibition for on-site builds).
  app.post('/combinations/standalone', { preHandler: [requirePerm('combination.manage')] }, async (req, reply) => {
    const parsed = CreateStandaloneBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const actorId = req.user!._id

    const sku = await SKU.findById(input.skuId)
    if (!sku) return reply.code(400).send({ error: 'Standalone product SKU not found.' })

    const components = await Bead.find({ _id: { $in: input.componentBeadIds } })
    if (components.length === 0) return reply.code(400).send({ error: 'Select at least one component bead.' })
    if (components.some((b) => b.state !== 'sellable' || b.combinationId)) {
      return reply.code(400).send({ error: 'All components must be free, sellable beads.' })
    }
    // Destination defaults to the first component's location (which is Mumbai
    // for routine builds, exhibition for on-site builds). Override via toLocationId.
    const destLocationId = input.toLocationId ?? components[0].locationId

    const code = await nextCombinationCode()
    const seq = await nextBarcodeSeq()
    const skuCategory: AssembledCategory = sku.category === 'bandh' || sku.category === 'combination' || sku.category === 'mala' ? sku.category : 'custom'
    const barcode = buildProductBarcode(productPrefix(sku.title, skuCategory), seq)
    // Resolve the Combination.type from the SKU category — malas and ad-hoc
    // combinations carry through verbatim; bandhs sub-type on the title so the
    // existing Saraswati / Rashtra reports keep matching.
    const lower = sku.title.toLowerCase()
    const comboType: typeof COMBINATION_TYPES[number] =
      sku.category === 'mala' ? 'mala'
      : sku.category === 'combination' ? 'combination'
      : sku.category === 'bandh'
        ? (lower.includes('saraswati') ? 'saraswati_bandh' : lower.includes('rashtra') ? 'rashtra_bandh' : 'custom')
        : 'custom'
    const combo = await Combination.create({
      code, barcode, skuId: sku._id, title: sku.title, type: comboType,
      componentBeadIds: input.componentBeadIds, createdByUserId: actorId,
      state: 'sellable', price: sku.basePrice, locationId: destLocationId,
    })

    for (const bead of components) {
      bead.state = 'recombined'
      bead.combinationId = combo._id
      bead.locationId = destLocationId
      await bead.save()
      await Movement.create({
        entityKind: 'bead', entityId: bead._id, type: 'combine',
        toState: 'recombined', toLocationId: destLocationId, byUserId: actorId,
        note: `${combo.title} (${barcode})`,
      })
    }
    await Movement.create({
      entityKind: 'combination', entityId: combo._id, type: 'productized',
      toState: 'sellable', toLocationId: destLocationId, byUserId: actorId,
      note: `${combo.title} assembled · ${barcode}`,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'product.create',
      entityKind: 'combination', entityId: combo._id,
      meta: { sku: sku.sku, barcode, components: components.length },
    })
    return reply.code(201).send({ combination: combo.toJSON() })
  })

  // Break a combination back into its component beads. Components land at the
  // requested location (defaults to current combo location — keeps them on-site
  // if the combo was at an exhibition). Sold combos can't be broken.
  app.post('/combinations/:id/break', { preHandler: [requirePerm('combination.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = BreakBody.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { reason, toLocationId } = parsed.data
    const actorId = req.user!._id

    const combo = await Combination.findById(id)
    if (!combo) return reply.code(404).send({ error: 'Product not found.' })
    if (combo.state === 'sold') return reply.code(400).send({ error: 'Sold products cannot be broken.' })

    const destLocationId = toLocationId ?? combo.locationId
    combo.state = 'broken'
    combo.brokenInfo = {
      brokenByUserId: actorId,
      reason,
      at: new Date(),
      returnedBeadIds: [...combo.componentBeadIds],
      soldBeadIds: [],
      pendingBeadIds: [],
    } as never
    await combo.save()

    for (const bid of combo.componentBeadIds) {
      const bead = await Bead.findById(bid)
      if (!bead) continue
      bead.combinationId = undefined
      bead.state = 'sellable'
      bead.locationId = destLocationId
      await bead.save()
      await Movement.create({
        entityKind: 'bead', entityId: bead._id, type: 'state_change',
        toState: 'sellable', toLocationId: destLocationId, byUserId: actorId,
        note: `Repacked from ${combo.title} → individually sellable`,
      })
    }
    await Movement.create({
      entityKind: 'combination', entityId: combo._id, type: 'break',
      byUserId: actorId, reason,
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'product.break',
      entityKind: 'combination', entityId: combo._id,
      reason, meta: { components: combo.componentBeadIds.length, toLocationId: destLocationId },
    })
    return { combination: combo.toJSON() }
  })
}
