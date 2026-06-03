// ============================================================================
// /api/customers — customer master CRUD.
//
//   GET    /api/customers                  — list (paginated optional)
//   GET    /api/customers?contact=987...   — phone-tail OR email lookup (used at POS)
//   GET    /api/customers/:id              — single
//   POST   /api/customers                  — create (gated by crm.manage)
//   PATCH  /api/customers/:id              — update (gated by crm.manage)
//
// All routes require crm.view; mutations require crm.manage.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Customer } from '../models/Customer.js'
import { requirePerm } from '../middleware/auth.js'

const AddressBody = z.object({
  line1: z.string().optional(),
  line2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
  country: z.string().optional(),
}).partial()

const CustomerBody = z.object({
  name: z.string().min(1),
  phone: z.string().min(1),
  email: z.string().email().optional().or(z.literal('')),
  city: z.string().optional(),
  gender: z.enum(['male', 'female', 'other']).optional(),
  dob: z.string().optional(),
  gotra: z.string().optional(),
  billingAddress: AddressBody.optional(),
  shippingAddress: AddressBody.optional(),
  spiritualPreferences: z.array(z.string()).optional(),
  recommenderUserId: z.string().optional(),
  tags: z.array(z.string()).optional(),
  notes: z.string().optional(),
})

const UpdateBody = CustomerBody.partial()

export async function customersRoutes(app: FastifyInstance) {
  // List — supports a single "contact" query param that matches phone-tail OR
  // email-substring. Mirrors `findCustomerByContact` from the web's selectors so
  // the POS lookup widget plugs in unchanged.
  app.get('/customers', { preHandler: [requirePerm('crm.view')] }, async (req) => {
    const q = (req.query as { contact?: string; q?: string }).contact?.trim() || (req.query as { q?: string }).q?.trim() || ''
    if (q) {
      const digits = q.replace(/\D/g, '')
      const filters: Record<string, unknown>[] = []
      if (digits.length >= 4) {
        // Phone tail-match against the normalised digits-only mirror field.
        filters.push({ phoneDigits: { $regex: digits + '$' } })
      }
      if (q.includes('@') || /[a-z]/i.test(q)) {
        filters.push({ email: { $regex: q.toLowerCase(), $options: 'i' } })
        filters.push({ name: { $regex: q, $options: 'i' } })
      }
      const customers = await Customer.find(filters.length ? { $or: filters } : {}).limit(50).sort({ name: 1 })
      return { customers: customers.map((c) => c.toJSON()) }
    }
    // Default full list — capped to keep payloads small. Pagination comes in Phase 3.
    const customers = await Customer.find({}).limit(500).sort({ name: 1 })
    return { customers: customers.map((c) => c.toJSON()) }
  })

  app.get('/customers/:id', { preHandler: [requirePerm('crm.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const customer = await Customer.findById(id)
    if (!customer) return reply.code(404).send({ error: 'Customer not found.' })
    return { customer: customer.toJSON() }
  })

  app.post('/customers', { preHandler: [requirePerm('crm.manage')] }, async (req, reply) => {
    const parsed = CustomerBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    // Cheap duplicate check — same phone-tail (10+ digits) is almost certainly the same person.
    const digits = parsed.data.phone.replace(/\D/g, '')
    if (digits.length >= 10) {
      const dup = await Customer.findOne({ phoneDigits: { $regex: digits.slice(-10) + '$' } })
      if (dup) {
        return reply.code(409).send({ error: 'A customer with this phone already exists.', existingId: dup._id })
      }
    }
    const payload = {
      ...parsed.data,
      email: parsed.data.email ? parsed.data.email : undefined,
      updatedByUserId: req.user?._id,
    }
    const created = await Customer.create(payload)
    return reply.code(201).send({ customer: created.toJSON() })
  })

  app.patch('/customers/:id', { preHandler: [requirePerm('crm.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const updated = await Customer.findByIdAndUpdate(
      id,
      { ...parsed.data, updatedByUserId: req.user?._id },
      { new: true },
    )
    if (!updated) return reply.code(404).send({ error: 'Customer not found.' })
    return { customer: updated.toJSON() }
  })
}
