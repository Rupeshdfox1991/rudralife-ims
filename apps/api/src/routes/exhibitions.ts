// ============================================================================
// Exhibitions + ExhibitionExpense routes — Phase 4c-4.
//
//   GET    /api/exhibitions                      — list
//   POST   /api/exhibitions                      — create (auto-allocates EXH-YYYY-NNNN)
//   PATCH  /api/exhibitions/:id                  — update (name/dates/venue/team)
//   DELETE /api/exhibitions/:id                  — delete (blocked on stock/dispatches/sales)
//   POST   /api/exhibitions/:id/close            — close (blocked on open discrepancies / dues)
//   POST   /api/exhibitions/:id/reopen           — re-open a closed exhibition
//   PATCH  /api/exhibitions/:id/recommender-code — super admin sets per-recommender password
//
//   GET    /api/exhibition-expenses              — list (optional ?exhibitionId=)
//   POST   /api/exhibition-expenses              — add
//   PATCH  /api/exhibition-expenses/:id          — update (category/amount/comment)
//   DELETE /api/exhibition-expenses/:id          — delete (entry owner OR exhibition.manage)
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Exhibition } from '../models/Exhibition.js'
import { ExhibitionExpense } from '../models/ExhibitionExpense.js'
import { Bead } from '../models/Bead.js'
import { Combination } from '../models/Combination.js'
import { Sale } from '../models/Sale.js'
import { Location } from '../models/Location.js'
import { Discrepancy } from '../models/Discrepancy.js'
import { Dispatch } from '../models/Dispatch.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'

const EXPENSE_CATEGORIES = ['online_marketing', 'offline_marketing', 'pandit_dakshina', 'decoration', 'travelling', 'hotel_stay', 'food', 'miscellaneous'] as const

const CreateExhibitionBody = z.object({
  name: z.string().min(1).trim(),
  city: z.string().min(1).trim(),
  venue: z.string().optional(),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  status: z.enum(['planned', 'active', 'closing', 'closed']).optional(),
  locationId: z.string().min(1),
  recommenderUserIds: z.array(z.string()).default([]),
  accountantUserIds: z.array(z.string()).default([]),
  malaMakerUserIds: z.array(z.string()).default([]),
  helperUserIds: z.array(z.string()).default([]),
  otherRoles: z.array(z.object({ role: z.string(), userIds: z.array(z.string()) })).optional(),
  recommenderCodes: z.array(z.object({ userId: z.string(), code: z.string() })).optional(),
})

const UpdateExhibitionBody = CreateExhibitionBody.partial()

const SetCodeBody = z.object({
  userId: z.string().min(1),
  code: z.string().min(1),
})

const AddExpenseBody = z.object({
  exhibitionId: z.string().min(1),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: z.number().min(0.01, 'Amount must be greater than zero.'),
  comment: z.string().optional(),
})

const UpdateExpenseBody = z.object({
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  amount: z.number().min(0.01).optional(),
  comment: z.string().optional(),
})

/** EXH-YYYY-NNNN allocator — find-max on the year prefix (survives non-contiguous IDs). */
async function nextExhibitionCode(): Promise<string> {
  const year = new Date().getFullYear()
  const prefix = `EXH-${year}-`
  const docs = await Exhibition.find({ code: { $regex: `^${prefix}` } }, { code: 1 }).lean()
  const max = docs.reduce((m, d) => {
    const n = parseInt((d.code || '').slice(prefix.length).replace(/\D/g, ''), 10)
    return isNaN(n) ? m : Math.max(m, n)
  }, 0)
  return `${prefix}${String(max + 1).padStart(4, '0')}`
}

/** Coerce a date string OR Date into a Date — body validation already ensured the string. */
function asDate(v: string | undefined): Date | undefined {
  return v ? new Date(v) : undefined
}

export async function exhibitionsRoutes(app: FastifyInstance) {
  // Exhibitions --------------------------------------------------------------
  app.get('/exhibitions', { preHandler: [requirePerm('exhibition.accept')] }, async () => {
    const exs = await Exhibition.find().sort({ startDate: -1 })
    return { exhibitions: exs.map((e) => e.toJSON()) }
  })

  app.post('/exhibitions', { preHandler: [requirePerm('exhibition.manage')] }, async (req, reply) => {
    const parsed = CreateExhibitionBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const code = await nextExhibitionCode()
    const ex = await Exhibition.create({
      code,
      name: input.name,
      city: input.city,
      venue: input.venue,
      startDate: new Date(input.startDate),
      endDate: new Date(input.endDate),
      status: input.status ?? 'planned',
      locationId: input.locationId,
      recommenderUserIds: input.recommenderUserIds,
      accountantUserIds: input.accountantUserIds,
      malaMakerUserIds: input.malaMakerUserIds,
      helperUserIds: input.helperUserIds,
      otherRoles: input.otherRoles ?? [],
      recommenderCodes: input.recommenderCodes ?? [],
    })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.create',
      entityKind: 'exhibition', entityId: ex._id, meta: { code, name: ex.name },
    })
    return reply.code(201).send({ exhibition: ex.toJSON() })
  })

  app.patch('/exhibitions/:id', { preHandler: [requirePerm('exhibition.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateExhibitionBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const patch = parsed.data
    const ex = await Exhibition.findById(id)
    if (!ex) return reply.code(404).send({ error: 'Exhibition not found.' })
    // Hand-merge — Date fields and arrays need shape coercion.
    if (patch.name != null) ex.name = patch.name
    if (patch.city != null) ex.city = patch.city
    if (patch.venue != null) ex.venue = patch.venue
    if (patch.startDate != null) ex.startDate = new Date(patch.startDate)
    if (patch.endDate != null) ex.endDate = new Date(patch.endDate)
    if (patch.status != null) ex.status = patch.status
    if (patch.locationId != null) ex.locationId = patch.locationId
    if (patch.recommenderUserIds != null) ex.recommenderUserIds = patch.recommenderUserIds
    if (patch.accountantUserIds != null) ex.accountantUserIds = patch.accountantUserIds
    if (patch.malaMakerUserIds != null) ex.malaMakerUserIds = patch.malaMakerUserIds
    if (patch.helperUserIds != null) ex.helperUserIds = patch.helperUserIds
    if (patch.otherRoles != null) ex.otherRoles = patch.otherRoles as never
    if (patch.recommenderCodes != null) ex.recommenderCodes = patch.recommenderCodes as never
    await ex.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.update',
      entityKind: 'exhibition', entityId: ex._id, meta: patch,
    })
    return { exhibition: ex.toJSON() }
  })

  app.delete('/exhibitions/:id', { preHandler: [requirePerm('exhibition.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const ex = await Exhibition.findById(id)
    if (!ex) return reply.code(404).send({ error: 'Exhibition not found.' })

    const hasStock = await Bead.exists({ locationId: ex.locationId, state: 'sellable' })
      || await Combination.exists({ locationId: ex.locationId, state: { $in: ['sellable', 'reserved', 'assembled'] } })
    if (hasStock) return reply.code(409).send({ error: 'Transfer the on-site stock back to Mumbai before deleting this exhibition.' })

    const pending = await Dispatch.exists({ toExhibitionId: id, status: 'dispatched' })
    if (pending) return reply.code(409).send({ error: 'There are pending dispatches to this exhibition — accept or cancel them first.' })
    const hasSales = await Sale.exists({ exhibitionId: id })
    if (hasSales) return reply.code(409).send({ error: 'This exhibition has sales on record — close & reconcile instead of deleting.' })

    await ex.deleteOne()
    // Deactivate the exhibition's location.
    const loc = await Location.findById(ex.locationId)
    if (loc) { loc.active = false; await loc.save() }
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.delete',
      entityKind: 'exhibition', entityId: id, meta: { name: ex.name },
    })
    return { ok: true }
  })

  app.post('/exhibitions/:id/close', { preHandler: [requirePerm('reconciliation.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const ex = await Exhibition.findById(id)
    if (!ex) return reply.code(404).send({ error: 'Not found' })
    if (ex.status === 'closed') return reply.code(400).send({ error: 'Exhibition is already closed.' })
    const openDisc = await Discrepancy.countDocuments({ exhibitionId: id, status: 'open' })
    if (openDisc > 0) return reply.code(409).send({ error: `${openDisc} unresolved discrepancy(ies) — founder approval required.` })
    const openDues = await Sale.countDocuments({ exhibitionId: id, dueTotal: { $gt: 0 } })
    if (openDues > 0) return reply.code(409).send({ error: `${openDues} bill(s) with pending dues.` })
    ex.status = 'closed'
    ex.closedAt = new Date()
    await ex.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.close',
      entityKind: 'exhibition', entityId: id,
    })
    return { exhibition: ex.toJSON() }
  })

  app.post('/exhibitions/:id/reopen', { preHandler: [requirePerm('reconciliation.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const ex = await Exhibition.findById(id)
    if (!ex) return reply.code(404).send({ error: 'Not found' })
    if (ex.status !== 'closed') return reply.code(400).send({ error: 'Exhibition is already open.' })
    ex.status = 'active'
    ex.closedAt = undefined
    await ex.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.reopen',
      entityKind: 'exhibition', entityId: id,
    })
    return { exhibition: ex.toJSON() }
  })

  app.patch('/exhibitions/:id/recommender-code', { preHandler: [requirePerm('exhibition.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SetCodeBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const ex = await Exhibition.findById(id)
    if (!ex) return reply.code(404).send({ error: 'Exhibition not found.' })
    const codes = ex.recommenderCodes ?? []
    const existing = codes.find((c) => c.userId === parsed.data.userId)
    if (existing) existing.code = parsed.data.code
    else codes.push(parsed.data as never)
    ex.recommenderCodes = codes
    await ex.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.set_code',
      entityKind: 'exhibition', entityId: id, meta: { userId: parsed.data.userId },
    })
    return { exhibition: ex.toJSON() }
  })

  // Expenses -----------------------------------------------------------------
  app.get('/exhibition-expenses', { preHandler: [requirePerm('exhibition.accept')] }, async (req) => {
    const q = req.query as { exhibitionId?: string }
    const filter: Record<string, unknown> = {}
    if (q.exhibitionId) filter.exhibitionId = q.exhibitionId
    const exps = await ExhibitionExpense.find(filter).sort({ createdAt: -1 })
    return { exhibitionExpenses: exps.map((e) => e.toJSON()) }
  })

  app.post('/exhibition-expenses', { preHandler: [requirePerm('exhibition.operate')] }, async (req, reply) => {
    const parsed = AddExpenseBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const ex = await Exhibition.findById(parsed.data.exhibitionId)
    if (!ex) return reply.code(400).send({ error: 'Exhibition not found.' })
    const exp = await ExhibitionExpense.create({
      ...parsed.data,
      amount: Math.round(parsed.data.amount),
      enteredByUserId: req.user!._id,
    })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.expense.add',
      entityKind: 'exhibition', entityId: parsed.data.exhibitionId,
      meta: { category: exp.category, amount: exp.amount },
    })
    return reply.code(201).send({ exhibitionExpense: exp.toJSON() })
  })

  app.patch('/exhibition-expenses/:id', { preHandler: [requirePerm('exhibition.operate')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateExpenseBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const exp = await ExhibitionExpense.findById(id)
    if (!exp) return reply.code(404).send({ error: 'Expense not found.' })
    if (parsed.data.category != null) exp.category = parsed.data.category
    if (parsed.data.amount != null) exp.amount = Math.round(parsed.data.amount)
    if (parsed.data.comment != null) exp.comment = parsed.data.comment.trim() || undefined
    exp.updatedByUserId = req.user!._id as string
    await exp.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.expense.update',
      entityKind: 'exhibition', entityId: exp.exhibitionId, meta: { expenseId: id, ...parsed.data },
    })
    return { exhibitionExpense: exp.toJSON() }
  })

  app.delete('/exhibition-expenses/:id', { preHandler: [requirePerm('exhibition.operate')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const exp = await ExhibitionExpense.findById(id)
    if (!exp) return reply.code(404).send({ error: 'Expense not found.' })
    // Ownership: entry owner or anyone with exhibition.manage.
    const isOwner = exp.enteredByUserId === req.user!._id
    const isAdmin = (req.user! as unknown as { hasPermission?: (p: string) => boolean }).hasPermission?.('exhibition.manage') ?? false
    if (!isOwner && !isAdmin) return reply.code(403).send({ error: 'Only the entry owner or an admin can delete this expense.' })
    await exp.deleteOne()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'exhibition.expense.delete',
      entityKind: 'exhibition', entityId: exp.exhibitionId,
      meta: { expenseId: id, category: exp.category, amount: exp.amount },
    })
    return { ok: true }
  })
}
