// ============================================================================
// /api/vendors — vendor master CRUD.
//
//   GET    /api/vendors             — list (inventory.view)
//   GET    /api/vendors/:id         — single
//   POST   /api/vendors             — create (procurement.manage)
//   PATCH  /api/vendors/:id         — update (procurement.manage)
//   DELETE /api/vendors/:id         — delete (procurement.manage; blocked if referenced)
//
// Vendor codes are auto-allocated server-side when omitted (`VND-001`,
// `VND-002`, …) so the team never has to manage numbering by hand.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Vendor } from '../models/Vendor.js'
import { requirePerm } from '../middleware/auth.js'

const VendorBody = z.object({
  code: z.string().trim().optional(),
  name: z.string().trim().min(1),
  contactPerson: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().optional(),
  gstin: z.string().optional(),
  rating: z.number().int().min(1).max(5).optional(),
  notes: z.string().optional(),
})

const UpdateBody = VendorBody.partial()

/** Allocate the next `VND-NNN` code by scanning existing vendor codes.
 *  Atomicity is good-enough at this scale — collisions only happen if two
 *  admins post at the exact same millisecond; the unique index catches it. */
async function nextVendorCode(): Promise<string> {
  const docs = await Vendor.find({ code: { $regex: /^VND-\d+$/ } }, { code: 1 }).lean()
  const max = docs.reduce((m, d) => {
    const n = parseInt((d.code || '').replace(/\D/g, ''), 10)
    return isNaN(n) ? m : Math.max(m, n)
  }, 0)
  return `VND-${String(max + 1).padStart(3, '0')}`
}

export async function vendorsRoutes(app: FastifyInstance) {
  app.get('/vendors', { preHandler: [requirePerm('inventory.view')] }, async () => {
    const vendors = await Vendor.find({}).sort({ code: 1 })
    return { vendors: vendors.map((v) => v.toJSON()) }
  })

  app.get('/vendors/:id', { preHandler: [requirePerm('inventory.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const vendor = await Vendor.findById(id)
    if (!vendor) return reply.code(404).send({ error: 'Vendor not found.' })
    return { vendor: vendor.toJSON() }
  })

  app.post('/vendors', { preHandler: [requirePerm('procurement.manage')] }, async (req, reply) => {
    const parsed = VendorBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const code = parsed.data.code?.trim() || (await nextVendorCode())
    try {
      const created = await Vendor.create({
        ...parsed.data,
        code,
        email: parsed.data.email || undefined,
      })
      return reply.code(201).send({ vendor: created.toJSON() })
    } catch (e) {
      const err = e as { code?: number; message?: string }
      if (err.code === 11000) {
        return reply.code(409).send({ error: `Vendor code "${code}" is already in use.` })
      }
      throw e
    }
  })

  app.patch('/vendors/:id', { preHandler: [requirePerm('procurement.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const updated = await Vendor.findByIdAndUpdate(id, parsed.data, { new: true })
    if (!updated) return reply.code(404).send({ error: 'Vendor not found.' })
    return { vendor: updated.toJSON() }
  })

  app.delete('/vendors/:id', { preHandler: [requirePerm('procurement.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    // Referential integrity: blocked when any purchase batch references this
    // vendor. Once PurchaseBatch is migrated to Mongo we'll cross-check there;
    // for now allow delete (Phase 2 hand-off; Phase 3 lays down the FK guards).
    const deleted = await Vendor.findByIdAndDelete(id)
    if (!deleted) return reply.code(404).send({ error: 'Vendor not found.' })
    return { ok: true }
  })
}
