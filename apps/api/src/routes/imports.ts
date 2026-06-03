// ============================================================================
// Legacy CSV import routes — Phase 4c-6c.
//
//   GET    /api/import-batches              — list (most-recent first)
//   POST   /api/import/customers            — bulk-import customers
//                                              dedup by phone-digits + email
//                                              tags every row with importBatchId
//   POST   /api/import/beads                — bulk-import certified beads
//                                              lazy-creates VND-LEG vendor +
//                                              INW-LEGACY-MIGRATION batch +
//                                              per-Mukhi LOT-LEGACY-XM lots
//                                              every row → Bead + Certificate
//                                              at Mumbai Main Store, sellable
//   POST   /api/import-batches/:id/undo     — cascade-delete every tagged row
//                                              (synthetic anchors kept — safe
//                                              to keep; re-imports re-use them)
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { ImportBatch } from '../models/ImportBatch.js'
import { Customer } from '../models/Customer.js'
import { Bead } from '../models/Bead.js'
import { Certificate } from '../models/Certificate.js'
import { Vendor } from '../models/Vendor.js'
import { PurchaseBatch } from '../models/PurchaseBatch.js'
import { Lot } from '../models/Lot.js'
import { Location } from '../models/Location.js'
import { SKU } from '../models/SKU.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'
import { nanoid } from 'nanoid'

const RowBody = z.record(z.string(), z.string())
const ImportRequestBody = z.object({
  rows: z.array(RowBody).min(1, 'No rows to import.'),
  sourceFileName: z.string().optional(),
})

function anyAddressFilled(row: Record<string, string>, kind: 'billing' | 'shipping'): boolean {
  return ['Line1', 'Line2', 'City', 'State', 'Pincode'].some((k) => (row[`${kind}${k}`] || '').trim() !== '')
}

export async function importsRoutes(app: FastifyInstance) {
  app.get('/import-batches', { preHandler: [requirePerm('users.manage')] }, async () => {
    const batches = await ImportBatch.find().sort({ importedAt: -1 })
    return { importBatches: batches.map((b) => b.toJSON()) }
  })

  // -- Customers --------------------------------------------------------------
  app.post('/import/customers', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const parsed = ImportRequestBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { rows, sourceFileName } = parsed.data
    const actorId = req.user!._id

    // Pre-compute dedup sets from existing customers (one DB hit).
    const existing = await Customer.find({}, { phone: 1, email: 1 }).lean()
    const phones = new Set(existing.map((c) => (c.phone || '').replace(/\D/g, '')))
    const emails = new Set(existing.map((c) => (c.email ?? '').toLowerCase()).filter(Boolean))

    const batchId = `imp_${nanoid(10)}`
    const issues: string[] = []
    let created = 0
    let skipped = 0

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx]
      const rowNo = idx + 2
      const name = (row.name || '').trim()
      const phone = (row.phone || '').trim()
      if (!name || !phone) { skipped++; issues.push(`Row ${rowNo}: missing name or phone`); continue }
      const digits = phone.replace(/\D/g, '')
      if (phones.has(digits)) { skipped++; issues.push(`Row ${rowNo}: phone already exists (${phone})`); continue }
      const email = (row.email || '').trim()
      if (email && emails.has(email.toLowerCase())) { skipped++; issues.push(`Row ${rowNo}: email already exists (${email})`); continue }

      const billing = anyAddressFilled(row, 'billing') ? {
        line1: row.billingLine1 || undefined,
        line2: row.billingLine2 || undefined,
        city: row.billingCity || undefined,
        state: row.billingState || undefined,
        pincode: row.billingPincode || undefined,
        country: row.billingCountry || 'India',
      } : undefined
      const shipping = anyAddressFilled(row, 'shipping') ? {
        line1: row.shippingLine1 || undefined,
        line2: row.shippingLine2 || undefined,
        city: row.shippingCity || undefined,
        state: row.shippingState || undefined,
        pincode: row.shippingPincode || undefined,
        country: row.shippingCountry || 'India',
      } : undefined

      await Customer.create({
        _id: `cust_${nanoid(10)}`,
        name, phone,
        email: email || undefined,
        gotra: row.gotra || undefined,
        city: row.city || row.billingCity || undefined,
        billingAddress: billing,
        shippingAddress: shipping,
        importBatchId: batchId,
      })
      phones.add(digits)
      if (email) emails.add(email.toLowerCase())
      created++
    }

    const batch = await ImportBatch.create({
      _id: batchId, kind: 'customers',
      sourceFileName, rowCount: created, skippedCount: skipped,
      importedAt: new Date(), importedByUserId: actorId,
      status: 'completed', issues: issues.slice(0, 50),
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'import.customers',
      entityKind: 'import_batch', entityId: batchId,
      meta: { created, skipped, sourceFileName },
    })
    return reply.code(201).send({ importBatch: batch.toJSON(), created, skipped, issues })
  })

  // -- Beads ------------------------------------------------------------------
  app.post('/import/beads', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const parsed = ImportRequestBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const { rows, sourceFileName } = parsed.data
    const actorId = req.user!._id

    const mainStore = await Location.findOne({ code: 'MUM' }) ?? await Location.findOne({ type: 'retail_store' })
    if (!mainStore) {
      return reply.code(500).send({ error: 'Mumbai Main Store not found — cannot anchor imported stock.' })
    }
    const mainStoreId = mainStore._id

    // Lazy-create synthetic vendor + procurement batch.
    let vendor = await Vendor.findOne({ code: 'VND-LEG' })
    if (!vendor) {
      vendor = await Vendor.create({
        _id: `ven_${nanoid(10)}`,
        code: 'VND-LEG',
        name: 'Legacy Stock (pre-migration)',
        notes: 'Synthetic vendor anchoring beads imported from the previous IMS.',
      })
    }
    let pBatch = await PurchaseBatch.findOne({ batchCode: 'INW-LEGACY-MIGRATION' })
    if (!pBatch) {
      pBatch = await PurchaseBatch.create({
        _id: `batch_${nanoid(10)}`,
        batchCode: 'INW-LEGACY-MIGRATION',
        vendorId: vendor._id,
        receivedByUserId: actorId,
        locationId: mainStoreId,
        receivedAt: new Date(),
        totalValue: 0,
        currency: 'INR',
        notes: 'Synthetic procurement batch grouping all legacy-imported stock.',
      })
    }

    // Per-Mukhi lot cache for this run.
    const lotCache = new Map<number, string>()
    async function resolveLotId(mukhi: number): Promise<string> {
      if (lotCache.has(mukhi)) return lotCache.get(mukhi)!
      const code = `LOT-LEGACY-${mukhi}M`
      let lot = await Lot.findOne({ lotCode: code })
      if (!lot) {
        lot = await Lot.create({
          _id: `lot_${nanoid(10)}`,
          lotCode: code, batchId: pBatch!._id, vendorId: vendor!._id,
          mukhi, quantity: 0, initialQuantity: 0, purchasePrice: 0,
          state: 'consumed', locationId: mainStoreId,
        })
      }
      lotCache.set(mukhi, lot._id)
      return lot._id
    }

    // Pre-load existing barcodes for dedup.
    const existingBarcodeDocs = await Bead.find({}, { barcode: 1 }).lean()
    const existingBarcodes = new Set(existingBarcodeDocs.map((b) => (b.barcode || '').toLowerCase()))

    // Pre-load single-category SKUs so each imported bead can be linked by
    // (mukhi, sizeTier). Without this the Catalog "N in stock" chip stays 0.
    const skus = await SKU.find({ category: 'single' }, { mukhi: 1, sizeTier: 1 }).lean()
    const skuByMukhiTier = new Map<string, string>()
    for (const s of skus) {
      if (s.mukhi == null || !s.sizeTier) continue
      skuByMukhiTier.set(`${s.mukhi}:${s.sizeTier}`, String(s._id))
    }

    const batchId = `imp_${nanoid(10)}`
    const issues: string[] = []
    let created = 0
    let skipped = 0
    let certCount = await Certificate.countDocuments()

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx]
      const rowNo = idx + 2
      const barcode = (row.barcode || '').trim()
      const mukhiRaw = (row.mukhi || '').trim()
      const sizeTier = (row.sizeTier || '').trim()
      const priceRaw = (row.price || '').trim()

      if (!barcode) { skipped++; issues.push(`Row ${rowNo}: missing barcode`); continue }
      if (existingBarcodes.has(barcode.toLowerCase())) { skipped++; issues.push(`Row ${rowNo}: barcode already exists (${barcode})`); continue }
      const mukhi = parseInt(mukhiRaw, 10)
      if (!Number.isFinite(mukhi) || mukhi <= 0) { skipped++; issues.push(`Row ${rowNo}: invalid mukhi (${mukhiRaw})`); continue }
      if (!sizeTier) { skipped++; issues.push(`Row ${rowNo}: missing sizeTier`); continue }
      const price = parseFloat(priceRaw) || 0
      const cost = parseFloat((row.costValue || '').trim()) || 0
      const weight = parseFloat((row.weightGrams || '').trim()) || undefined

      const lotId = await resolveLotId(mukhi)
      const beadId = `bead_${nanoid(10)}`
      const certId = `cert_${nanoid(10)}`
      certCount++
      const now = new Date()
      const certNo = row.certNumber?.trim() || `LEG-${String(certCount).padStart(5, '0')}`
      await Certificate.create({
        _id: certId, certNo,
        beadId, issuedByUserId: actorId,
        issuedAt: now,
        testedAt: row.certIssuedAt?.trim() ? new Date(row.certIssuedAt) : now,
        params: {
          productName: row.productName?.trim() || `${mukhi} Mukhi ${sizeTier}`,
          origin: row.origin?.trim() || undefined,
          weightGrams: weight,
          specifications: 'Legacy import — original params from previous system',
        },
        realImageUrls: [], xrayImageUrls: [],
      })
      await Bead.create({
        _id: beadId, barcode,
        legacyBarcode: barcode, importBatchId: batchId,
        lotId, batchId: pBatch._id, vendorId: vendor._id,
        mukhi, sizeTier, state: 'sellable', locationId: mainStoreId,
        certificateId: certId, costValue: cost, price,
        skuId: skuByMukhiTier.get(`${mukhi}:${sizeTier}`),
        highValue: mukhi >= 14,
        packedAt: now,
      })
      await Movement.create({
        entityKind: 'bead', entityId: beadId, type: 'inward',
        toState: 'sellable', toLocationId: mainStoreId, byUserId: actorId,
        note: 'Legacy import — pre-migration stock',
      })
      existingBarcodes.add(barcode.toLowerCase())
      created++
    }

    const batch = await ImportBatch.create({
      _id: batchId, kind: 'beads',
      sourceFileName, rowCount: created, skippedCount: skipped,
      importedAt: new Date(), importedByUserId: actorId,
      status: 'completed', issues: issues.slice(0, 50),
    })
    await AuditLog.create({
      actorUserId: actorId, action: 'import.beads',
      entityKind: 'import_batch', entityId: batchId,
      meta: { created, skipped, sourceFileName },
    })
    return reply.code(201).send({ importBatch: batch.toJSON(), created, skipped, issues })
  })

  // -- Undo -------------------------------------------------------------------
  app.post('/import-batches/:id/undo', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const actorId = req.user!._id

    const batch = await ImportBatch.findById(id)
    if (!batch) return reply.code(404).send({ error: 'Import batch not found.' })
    if (batch.status === 'reverted') return reply.code(400).send({ error: 'Already reverted.' })

    let removed = 0
    if (batch.kind === 'customers') {
      const r = await Customer.deleteMany({ importBatchId: id })
      removed = r.deletedCount ?? 0
    } else if (batch.kind === 'beads') {
      const beads = await Bead.find({ importBatchId: id }, { _id: 1, certificateId: 1 }).lean()
      const beadIds = beads.map((b) => b._id)
      const certIds = beads.map((b) => b.certificateId).filter(Boolean) as string[]
      await Bead.deleteMany({ _id: { $in: beadIds } })
      if (certIds.length > 0) await Certificate.deleteMany({ _id: { $in: certIds } })
      await Movement.deleteMany({ entityKind: 'bead', entityId: { $in: beadIds } })
      removed = beads.length
      // Synthetic anchors (VND-LEG / INW-LEGACY-MIGRATION / LOT-LEGACY-XM)
      // intentionally kept — future imports reuse them.
    }

    batch.status = 'reverted'
    batch.revertedAt = new Date()
    batch.revertedByUserId = actorId as string
    await batch.save()
    await AuditLog.create({
      actorUserId: actorId, action: 'import.undo',
      entityKind: 'import_batch', entityId: id,
      meta: { kind: batch.kind, removed },
    })
    return { importBatch: batch.toJSON(), removed }
  })
}
