// ============================================================================
// /api/users — full user management (Phase 5a).
//
//   GET    /api/users                          — list (?includeInactive=1, ?includeDeleted=1)
//   GET    /api/users/:id                      — single
//   POST   /api/users                          — create (with initial password)
//   PATCH  /api/users/:id                      — update name/role/perms/active/etc.
//   POST   /api/users/:id/reset-password       — admin sets a new password
//   POST   /api/users/:id/deactivate           — flip active=false (reversible)
//   POST   /api/users/:id/activate             — flip active=true
//   POST   /api/users/:id/soft-delete          — set deletedAt + active=false
//   POST   /api/users/:id/restore              — clear deletedAt + active=true
//   DELETE /api/users/:id                      — hard delete (blocked on FK refs)
//
// All gated by `users.manage`. Soft-deleted users vanish from the default
// list but their FK references on sales/dispatches/audit survive.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { User } from '../models/User.js'
import { Sale } from '../models/Sale.js'
import { Dispatch } from '../models/Dispatch.js'
import { AuditLog } from '../models/AuditLog.js'
import { Exhibition } from '../models/Exhibition.js'
import { hashPassword } from '../utils/passwords.js'
import { requirePerm } from '../middleware/auth.js'

const RoleEnum = z.enum([
  'founder', 'admin', 'warehouse_manager', 'store_team', 'inspection_team',
  'lab_team', 'recommender', 'accountant', 'mala_maker', 'support',
])

const InviteUserBody = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  phone: z.string().optional(),
  role: RoleEnum,
  additionalRoles: z.array(RoleEnum).optional(),
  secretCode: z.string().optional(),
  avatarColor: z.string().optional(),
  extraPermissions: z.array(z.string()).optional(),
  revokedPermissions: z.array(z.string()).optional(),
})

const UpdateUserBody = z.object({
  name: z.string().optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  role: RoleEnum.optional(),
  additionalRoles: z.array(RoleEnum).optional(),
  active: z.boolean().optional(),
  secretCode: z.string().optional(),
  avatarColor: z.string().optional(),
  extraPermissions: z.array(z.string()).optional(),
  revokedPermissions: z.array(z.string()).optional(),
})

const ResetPasswordBody = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters.'),
})

export async function usersRoutes(app: FastifyInstance) {
  // List ----------------------------------------------------------------------
  app.get('/users', { preHandler: [requirePerm('users.manage')] }, async (req) => {
    const q = req.query as { includeInactive?: string; includeDeleted?: string }
    const includeInactive = q.includeInactive === '1'
    const includeDeleted = q.includeDeleted === '1'
    const filter: Record<string, unknown> = {}
    if (!includeInactive) filter.active = true
    if (!includeDeleted) filter.deletedAt = { $exists: false }
    const users = await User.find(filter).sort({ name: 1 })
    return { users: users.map((u) => u.toJSON()) }
  })

  app.get('/users/:id', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const user = await User.findById(id)
    if (!user) return reply.code(404).send({ error: 'User not found.' })
    return { user: user.toJSON() }
  })

  // Create --------------------------------------------------------------------
  app.post('/users', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const parsed = InviteUserBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const { password, ...rest } = parsed.data
    const exists = await User.findOne({ email: rest.email.toLowerCase() })
    if (exists) {
      return reply.code(409).send({ error: 'A user with that email already exists.' })
    }
    const passwordHash = await hashPassword(password)
    const created = await User.create({ ...rest, passwordHash })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.create',
      entityKind: 'user', entityId: created._id,
      meta: { email: rest.email, role: rest.role },
    })
    return reply.code(201).send({ user: created.toJSON() })
  })

  // Update --------------------------------------------------------------------
  app.patch('/users/:id', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = UpdateUserBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    // Email changes need a uniqueness check (the DB has a unique index, but
    // a friendly 409 is nicer than a raw E11000 leak).
    if (parsed.data.email) {
      const normalized = parsed.data.email.toLowerCase().trim()
      const collision = await User.findOne({ email: normalized, _id: { $ne: id } })
      if (collision) {
        return reply.code(409).send({ error: 'Another user already has that email.' })
      }
      parsed.data.email = normalized
    }
    const user = await User.findByIdAndUpdate(id, parsed.data, { new: true })
    if (!user) return reply.code(404).send({ error: 'User not found.' })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.update',
      entityKind: 'user', entityId: id, meta: parsed.data,
    })
    return { user: user.toJSON() }
  })

  // Reset password ------------------------------------------------------------
  // Admin enters the new password directly. Bumps passwordHash + clears the
  // failed-login counter. Audit-logged (no plaintext leaked into the log).
  app.post('/users/:id/reset-password', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = ResetPasswordBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const user = await User.findById(id)
    if (!user) return reply.code(404).send({ error: 'User not found.' })
    ;(user as unknown as { passwordHash: string; failedLoginCount: number }).passwordHash = await hashPassword(parsed.data.newPassword)
    ;(user as unknown as { passwordHash: string; failedLoginCount: number }).failedLoginCount = 0
    await user.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.reset_password',
      entityKind: 'user', entityId: id, approvalUsed: true,
    })
    return { ok: true }
  })

  // Deactivate / Activate (reversible) ----------------------------------------
  app.post('/users/:id/deactivate', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    if (id === req.user!._id) return reply.code(400).send({ error: "You can't deactivate yourself." })
    const user = await User.findById(id)
    if (!user) return reply.code(404).send({ error: 'User not found.' })
    ;(user as unknown as { active: boolean }).active = false
    await user.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.deactivate',
      entityKind: 'user', entityId: id,
    })
    return { user: user.toJSON() }
  })

  app.post('/users/:id/activate', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const user = await User.findById(id)
    if (!user) return reply.code(404).send({ error: 'User not found.' })
    if (user.deletedAt) return reply.code(409).send({ error: 'Restore the user first — they were soft-deleted.' })
    ;(user as unknown as { active: boolean }).active = true
    await user.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.activate',
      entityKind: 'user', entityId: id,
    })
    return { user: user.toJSON() }
  })

  // Soft-delete / Restore -----------------------------------------------------
  app.post('/users/:id/soft-delete', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    if (id === req.user!._id) return reply.code(400).send({ error: "You can't delete yourself." })
    const user = await User.findById(id)
    if (!user) return reply.code(404).send({ error: 'User not found.' })
    ;(user as unknown as { deletedAt: Date; deletedByUserId: string; active: boolean }).deletedAt = new Date()
    ;(user as unknown as { deletedAt: Date; deletedByUserId: string; active: boolean }).deletedByUserId = req.user!._id as string
    ;(user as unknown as { deletedAt: Date; deletedByUserId: string; active: boolean }).active = false
    await user.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.soft_delete',
      entityKind: 'user', entityId: id, approvalUsed: true,
    })
    return { user: user.toJSON() }
  })

  app.post('/users/:id/restore', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const user = await User.findById(id)
    if (!user) return reply.code(404).send({ error: 'User not found.' })
    ;(user as unknown as { deletedAt: Date | undefined; deletedByUserId: string | undefined; active: boolean }).deletedAt = undefined
    ;(user as unknown as { deletedAt: Date | undefined; deletedByUserId: string | undefined; active: boolean }).deletedByUserId = undefined
    ;(user as unknown as { deletedAt: Date | undefined; deletedByUserId: string | undefined; active: boolean }).active = true
    await user.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.restore',
      entityKind: 'user', entityId: id,
    })
    return { user: user.toJSON() }
  })

  // Hard delete ---------------------------------------------------------------
  // Blocked when any audit log, sale, dispatch, or exhibition roster still
  // references this user. Soft-delete is the right answer in 95% of cases —
  // hard delete is for typo / test accounts only.
  app.delete('/users/:id', { preHandler: [requirePerm('users.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    if (id === req.user!._id) return reply.code(400).send({ error: "You can't delete yourself." })
    const user = await User.findById(id)
    if (!user) return reply.code(404).send({ error: 'User not found.' })

    // FK reference check — any of these would orphan a foreign key.
    const auditRefs = await AuditLog.countDocuments({ actorUserId: id })
    const saleRefsRec = await Sale.countDocuments({ recommenderUserId: id })
    const saleRefsAcc = await Sale.countDocuments({ accountantUserId: id })
    const dispatchRefs = await Dispatch.countDocuments({
      $or: [{ dispatchedByUserId: id }, { acceptedByUserId: id }],
    })
    const exhibitionRefs = await Exhibition.countDocuments({
      $or: [
        { recommenderUserIds: id },
        { accountantUserIds: id },
        { malaMakerUserIds: id },
        { helperUserIds: id },
      ],
    })
    const total = auditRefs + saleRefsRec + saleRefsAcc + dispatchRefs + exhibitionRefs
    if (total > 0) {
      const parts: string[] = []
      if (auditRefs) parts.push(`${auditRefs} audit log${auditRefs === 1 ? '' : 's'}`)
      if (saleRefsRec) parts.push(`${saleRefsRec} sale${saleRefsRec === 1 ? '' : 's'} as recommender`)
      if (saleRefsAcc) parts.push(`${saleRefsAcc} sale${saleRefsAcc === 1 ? '' : 's'} as accountant`)
      if (dispatchRefs) parts.push(`${dispatchRefs} dispatch${dispatchRefs === 1 ? '' : 'es'}`)
      if (exhibitionRefs) parts.push(`${exhibitionRefs} exhibition roster${exhibitionRefs === 1 ? '' : 's'}`)
      return reply.code(409).send({
        error: `Cannot hard-delete — this user is referenced by ${parts.join(', ')}. Soft-delete instead to preserve the audit trail.`,
      })
    }

    await user.deleteOne()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'user.hard_delete',
      entityKind: 'user', entityId: id, approvalUsed: true,
      meta: { email: user.email, role: user.role },
    })
    return { ok: true }
  })
}
