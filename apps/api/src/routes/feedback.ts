// ============================================================================
// Feedback routes — Phase 4c-5b.
//
//   GET    /api/feedback                          — list (?status= ?recommenderUserId= ?customerId=)
//   POST   /api/feedback/:id/request-sent         — log a WhatsApp/email request send
//   POST   /api/feedback/:id/respond              — team's reply note (recommender/support)
//   POST   /api/feedback/:id/resolve              — close the row out
//   POST   /api/feedback/digest-sent              — log a weekly digest send to a recommender (user-level)
//
//   POST   /api/feedback/:saleId/submit           — PUBLIC, token-gated, NO auth.
//                                                   Customer submits rating+comment via /feedback/:saleId link.
//
// Creation lives inside POST /api/sales — the Sale create call writes the
// 45-day Feedback row server-side at billing time (token + routedToUserId
// decided at create so the customer link is deep-linkable immediately).
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Feedback } from '../models/Feedback.js'
import { AuditLog } from '../models/AuditLog.js'
import { requirePerm } from '../middleware/auth.js'
import { dispatchWhatsApp, dispatchEmail } from '../lib/notifications.js'

const SendBody = z.object({
  channel: z.enum(['whatsapp', 'email']),
  recipient: z.string().min(1),
})

/** Same shape as Sale's SendNotificationBody — params + email body. */
const SendDispatchBody = z.object({
  channel: z.enum(['whatsapp', 'email']),
  recipient: z.string().min(1),
  whatsappTemplateParams: z.array(z.string()).optional(),
  whatsappPreviewBody: z.string().optional(),
  whatsappTemplateName: z.string().optional(),
  emailSubject: z.string().optional(),
  emailText: z.string().optional(),
  emailHtml: z.string().optional(),
  /** Digest-only: recommender being notified (entityId on the audit row). */
  recommenderUserId: z.string().optional(),
  /** Digest-only: how many items the digest summarises (logged in audit meta). */
  itemCount: z.number().int().optional(),
})

const RespondBody = z.object({
  note: z.string().min(1, 'A response note is required.'),
})

const ResolveBody = z.object({
  resolution: z.string().optional(),
})

const DigestBody = z.object({
  recommenderUserId: z.string().min(1),
  channel: z.enum(['whatsapp', 'email']),
  recipient: z.string().min(1),
  itemCount: z.number().int().min(0),
})

const SubmitBody = z.object({
  token: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().optional(),
  channel: z.enum(['email', 'whatsapp']).optional(),
})

const ListQuery = z.object({
  status: z.enum(['pending', 'sent', 'positive', 'negative', 'closed']).optional(),
  recommenderUserId: z.string().optional(),
  customerId: z.string().optional(),
  saleId: z.string().optional(),
  limit: z.string().optional(),
})

export async function feedbackRoutes(app: FastifyInstance) {
  // Public submit — no preHandler, no auth. Token in the body is the only
  // gate. The customer hits this via the /feedback/:saleId link in the
  // WhatsApp/email request message without logging in.
  app.post('/feedback/:saleId/submit', async (req, reply) => {
    const { saleId } = req.params as { saleId: string }
    const parsed = SubmitBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data

    const fb = await Feedback.findOne({ saleId })
    if (!fb) return reply.code(404).send({ error: 'No feedback request exists for this order.' })
    if (!fb.token || fb.token !== input.token) {
      return reply.code(403).send({ error: 'Invalid or expired feedback link.' })
    }
    if (fb.submittedAt) {
      return reply.code(409).send({ error: 'Feedback already submitted for this order.' })
    }

    fb.rating = input.rating
    fb.comment = input.comment?.trim() || undefined
    if (input.channel) fb.channel = input.channel
    fb.submittedAt = new Date()
    fb.respondedAt = new Date()
    const sentiment = input.rating >= 4 ? 'positive' : input.rating <= 2 ? 'negative' : undefined
    if (sentiment) fb.sentiment = sentiment
    fb.status = sentiment ?? 'sent'
    await fb.save()
    // Audit entry — actor is 'customer' (public submission, no user).
    await AuditLog.create({
      actorUserId: 'customer', action: 'feedback.submit',
      entityKind: 'feedback', entityId: fb._id,
      meta: { saleId, rating: input.rating },
    })
    return { feedback: fb.toJSON() }
  })

  // Authed routes below — all need a logged-in team member.
  app.get('/feedback', { preHandler: [requirePerm('feedback.manage')] }, async (req) => {
    const parsed = ListQuery.safeParse(req.query)
    if (!parsed.success) return { feedback: [] }
    const q = parsed.data
    const filter: Record<string, unknown> = {}
    if (q.status) filter.status = q.status
    if (q.recommenderUserId) filter.recommenderUserId = q.recommenderUserId
    if (q.customerId) filter.customerId = q.customerId
    if (q.saleId) filter.saleId = q.saleId
    const limit = Math.min(5000, Number(q.limit ?? 2000))
    const fbs = await Feedback.find(filter).sort({ createdAt: -1 }).limit(limit)
    return { feedback: fbs.map((f) => f.toJSON()) }
  })

  // Mark a request send (mock provider already fired; this writes the audit
  // trail + flips pending→sent on the first send).
  app.post('/feedback/:id/request-sent', { preHandler: [requirePerm('feedback.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SendBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const fb = await Feedback.findById(id)
    if (!fb) return reply.code(404).send({ error: 'Feedback not found.' })
    fb.sentRequests.push({
      channel: parsed.data.channel,
      recipient: parsed.data.recipient,
      sentAt: new Date(),
      byUserId: req.user!._id,
    } as never)
    if (fb.status === 'pending') fb.status = 'sent'
    await fb.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'feedback.request_sent',
      entityKind: 'feedback', entityId: fb._id,
      meta: { channel: parsed.data.channel, recipient: parsed.data.recipient },
    })
    return { feedback: fb.toJSON() }
  })

  app.post('/feedback/:id/respond', { preHandler: [requirePerm('feedback.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = RespondBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const fb = await Feedback.findById(id)
    if (!fb) return reply.code(404).send({ error: 'Feedback not found.' })
    if (!fb.submittedAt) return reply.code(400).send({ error: 'Customer has not submitted feedback yet — nothing to respond to.' })
    fb.responseNote = parsed.data.note.trim()
    fb.respondedByUserId = req.user!._id as string
    fb.respondedAt = new Date()
    await fb.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'feedback.respond',
      entityKind: 'feedback', entityId: fb._id, reason: parsed.data.note.trim(),
    })
    return { feedback: fb.toJSON() }
  })

  app.post('/feedback/:id/resolve', { preHandler: [requirePerm('feedback.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = ResolveBody.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const fb = await Feedback.findById(id)
    if (!fb) return reply.code(404).send({ error: 'Feedback not found.' })
    fb.status = 'closed'
    if (parsed.data.resolution) fb.resolution = parsed.data.resolution.trim()
    fb.followUpUserId = req.user!._id as string
    await fb.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'feedback.resolve',
      entityKind: 'feedback', entityId: fb._id, reason: parsed.data.resolution,
    })
    return { feedback: fb.toJSON() }
  })

  // Weekly digest log — user-level, not feedback-level. AuditLog only; no
  // database state to update beyond the audit trail itself.
  app.post('/feedback/digest-sent', { preHandler: [requirePerm('feedback.manage')] }, async (req, reply) => {
    const parsed = DigestBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'feedback.digest_sent',
      entityKind: 'user', entityId: parsed.data.recommenderUserId,
      meta: { channel: parsed.data.channel, recipient: parsed.data.recipient, itemCount: parsed.data.itemCount },
    })
    return { ok: true }
  })

  // ── Dispatch + record endpoints ───────────────────────────────────────────
  // Same architecture as /sales/:id/send-invoice: pick provider from env,
  // fire, record on success, return result. Two endpoints: per-feedback
  // request send (writes into sentRequests[]) and recommender digest send
  // (user-level audit row only).

  app.post('/feedback/:id/send-request', { preHandler: [requirePerm('feedback.manage')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SendDispatchBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const fb = await Feedback.findById(id)
    if (!fb) return reply.code(404).send({ ok: false, error: 'Feedback not found.' })

    const input = parsed.data
    let result
    if (input.channel === 'whatsapp') {
      if (!input.whatsappPreviewBody) return reply.code(400).send({ ok: false, error: 'whatsappPreviewBody required.' })
      result = await dispatchWhatsApp({
        recipient: input.recipient, templateParams: input.whatsappTemplateParams ?? [],
        previewBody: input.whatsappPreviewBody, templateName: input.whatsappTemplateName,
      })
    } else {
      if (!input.emailSubject || !input.emailText || !input.emailHtml) {
        return reply.code(400).send({ ok: false, error: 'emailSubject / emailText / emailHtml required.' })
      }
      result = await dispatchEmail({ recipient: input.recipient, subject: input.emailSubject, text: input.emailText, html: input.emailHtml })
    }
    if (result.ok) {
      fb.sentRequests.push({
        channel: input.channel, recipient: input.recipient,
        sentAt: new Date(), byUserId: req.user!._id,
      } as never)
      if (fb.status === 'pending') fb.status = 'sent'
      await fb.save()
      await AuditLog.create({
        actorUserId: req.user!._id, action: 'feedback.request_sent',
        entityKind: 'feedback', entityId: fb._id,
        meta: { channel: input.channel, recipient: input.recipient, provider: result.provider, messageId: result.messageId },
      })
    }
    return { ok: result.ok, messageId: result.messageId, provider: result.provider, error: result.error, feedback: fb.toJSON() }
  })

  app.post('/feedback/send-digest', { preHandler: [requirePerm('feedback.manage')] }, async (req, reply) => {
    const parsed = SendDispatchBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    if (!parsed.data.recommenderUserId) return reply.code(400).send({ ok: false, error: 'recommenderUserId is required for digest send.' })

    const input = parsed.data
    let result
    if (input.channel === 'whatsapp') {
      if (!input.whatsappPreviewBody) return reply.code(400).send({ ok: false, error: 'whatsappPreviewBody required.' })
      result = await dispatchWhatsApp({
        recipient: input.recipient, templateParams: input.whatsappTemplateParams ?? [],
        previewBody: input.whatsappPreviewBody, templateName: input.whatsappTemplateName,
      })
    } else {
      if (!input.emailSubject || !input.emailText || !input.emailHtml) {
        return reply.code(400).send({ ok: false, error: 'emailSubject / emailText / emailHtml required.' })
      }
      result = await dispatchEmail({ recipient: input.recipient, subject: input.emailSubject, text: input.emailText, html: input.emailHtml })
    }
    if (result.ok) {
      await AuditLog.create({
        actorUserId: req.user!._id, action: 'feedback.digest_sent',
        entityKind: 'user', entityId: input.recommenderUserId,
        meta: { channel: input.channel, recipient: input.recipient, itemCount: input.itemCount ?? 0, provider: result.provider, messageId: result.messageId },
      })
    }
    return { ok: result.ok, messageId: result.messageId, provider: result.provider, error: result.error }
  })
}
