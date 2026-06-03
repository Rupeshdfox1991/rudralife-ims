// ============================================================================
// /api/sales — Phase 4b. Bills, payments, and the payment-lifecycle actions.
//
//   GET    /api/sales                          — list with filters (+ ?kind, ?channel, ?customerId)
//   GET    /api/sales/:id                      — single
//   POST   /api/sales                          — atomic create:
//                                                  • allocates BILL-<channel>-NNNN
//                                                  • freezes customerSnapshot
//                                                  • flips bead/combination state to 'sold'
//                                                  • writes Movement('sale') per item
//                                                  • writes AuditLog 'sale.create'
//                                                  • spawns Feedback row (Day-45)
//   POST   /api/sales/:id/payments             — addPayment
//   PATCH  /api/sales/:id/payments/:pid/clear  — clearChequePayment (depositDate opt.)
//   PATCH  /api/sales/:id/payments/:pid/bounce — bouncePayment
//
// State-machine actions like editSale, returnSaleLines (credit note), and
// recordShipmentStatus come in the next push — they're heavier flows that
// need additional schema coordination.
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { Sale } from '../models/Sale.js'
import { Bead } from '../models/Bead.js'
import { Combination } from '../models/Combination.js'
import { Customer } from '../models/Customer.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { User } from '../models/User.js'
import { Exhibition } from '../models/Exhibition.js'
import { Feedback, feedbackToken, resolveFeedbackRoute } from '../models/Feedback.js'
import { requirePerm } from '../middleware/auth.js'
import { dispatchWhatsApp, dispatchEmail, activeProviderNames } from '../lib/notifications.js'

const ENTITY_KIND = z.enum(['lot', 'bead', 'combination', 'sku'])
const PAYMENT_MODE = z.enum(['cash', 'upi', 'cheque', 'card', 'credit', 'razorpay', 'paypal', 'bank_transfer'])

const SaleLineBody = z.object({
  refKind: ENTITY_KIND,
  refId: z.string().min(1),
  title: z.string().min(1),
  mukhi: z.number().int().min(1).optional(),
  qty: z.number().int().min(1),
  unitPrice: z.number().min(0),
  discount: z.number().min(0).default(0),
  lineTotal: z.number().min(0),
})

const PaymentInputBody = z.object({
  mode: PAYMENT_MODE,
  amount: z.number().min(0),
  chequeNo: z.string().optional(),
  chequeDate: z.string().optional(),
  depositDate: z.string().optional(),
  gatewayRef: z.string().optional(),
  status: z.enum(['pending', 'cleared', 'bounced']).optional(),
})

const CreateSaleBody = z.object({
  channel: z.enum(['walk_in', 'website', 'exhibition']).default('walk_in'),
  exhibitionId: z.string().optional(),
  websiteOrderId: z.string().optional(),
  logisticsProvider: z.string().optional(),
  shippingCost: z.number().min(0).optional(),
  shippingScope: z.enum(['domestic', 'international']).optional(),
  customerId: z.string().min(1),
  recommenderUserId: z.string().optional(),
  accountantUserId: z.string().optional(),
  lines: z.array(SaleLineBody).min(1, 'A bill must have at least one line.'),
  payments: z.array(PaymentInputBody).default([]),
})

const AddPaymentBody = PaymentInputBody.extend({
  amount: z.number().min(0.01, 'Payment amount must be positive.'),
})

const ClearChequeBody = z.object({
  depositDate: z.string().optional(),
}).optional()

const BouncePaymentBody = z.object({
  reason: z.string().optional(),
})

const NotificationBody = z.object({
  channel: z.enum(['whatsapp', 'email']),
  recipient: z.string().min(1),
})

/** Send-notification — combines real-provider dispatch with the existing
 *  record step. Web posts pre-built template params (for WhatsApp) + a
 *  pre-rendered subject/text/html (for email); server picks the provider
 *  from env, fires, and records on success. */
const SendNotificationBody = z.object({
  channel: z.enum(['whatsapp', 'email']),
  recipient: z.string().min(1),
  /** WhatsApp template params (fill {{1}}, {{2}}, …). */
  whatsappTemplateParams: z.array(z.string()).optional(),
  /** Plain-text preview the mock provider prints, also useful for audit. */
  whatsappPreviewBody: z.string().optional(),
  /** Optional template-name override (defaults to env). */
  whatsappTemplateName: z.string().optional(),
  /** Email fields. */
  emailSubject: z.string().optional(),
  emailText: z.string().optional(),
  emailHtml: z.string().optional(),
})

const ShipmentStatusBody = z.object({
  status: z.enum(['packed', 'shipped', 'delivered']),
  note: z.string().optional(),
  logisticsProvider: z.string().optional(),
  trackingNumber: z.string().optional(),
  expectedDeliveryDate: z.string().optional(),
})

const EditSaleBody = z.object({
  lines: z.array(SaleLineBody.extend({ id: z.string().optional() })).optional(),
  recommenderUserId: z.string().optional(),
  reason: z.string().min(1, 'Reason is required.'),
  approverUserId: z.string().min(1),
  approverCode: z.string().min(1),
})

const ReturnSaleBody = z.object({
  lines: z.array(z.object({ saleLineId: z.string().min(1), qty: z.number().int().min(1) })).min(1, 'Select at least one line to return.'),
  reason: z.string().min(1, 'Reason is required.'),
  approverUserId: z.string().min(1),
  approverCode: z.string().min(1),
  refundMode: PAYMENT_MODE,
  refundAmount: z.number().min(0).optional(),
})

const ListQuery = z.object({
  kind: z.enum(['invoice', 'credit_note']).optional(),
  channel: z.enum(['walk_in', 'website', 'exhibition']).optional(),
  customerId: z.string().optional(),
  recommenderUserId: z.string().optional(),
  exhibitionId: z.string().optional(),
  status: z.enum(['draft', 'finalized', 'edited', 'void']).optional(),
  limit: z.string().optional(),
})

/** Bill-number allocator — find-max on the prefix to dodge non-contiguous IDs. */
async function nextBillNo(prefix: string): Promise<string> {
  const docs = await Sale.find({ billNo: { $regex: `^${prefix}-` } }, { billNo: 1 }).lean()
  const max = docs.reduce((m, d) => {
    const tail = (d.billNo || '').slice(prefix.length + 1)
    const n = parseInt(tail.replace(/\D/g, ''), 10)
    return isNaN(n) ? m : Math.max(m, n)
  }, 0)
  return `${prefix}-${String(max + 1).padStart(4, '0')}`
}

/** Centralised paid/due recompute — pending cheques don't count toward paidTotal. */
function recomputeSaleTotals(sale: { grandTotal: number; payments: Array<{ mode: string; status: string; amount: number }>; paidTotal: number; dueTotal: number; kind: string }) {
  if (sale.kind === 'credit_note') return
  const paid = sale.payments
    .filter((p) => p.mode !== 'credit' && p.status === 'cleared')
    .reduce((s, p) => s + (p.amount || 0), 0)
  sale.paidTotal = paid
  sale.dueTotal = Math.max(0, sale.grandTotal - paid)
}

export async function salesRoutes(app: FastifyInstance) {
  // List ------------------------------------------------------------------
  app.get('/sales', { preHandler: [requirePerm('reports.view')] }, async (req) => {
    const parsed = ListQuery.safeParse(req.query)
    if (!parsed.success) return { sales: [] }
    const q = parsed.data
    const filter: Record<string, unknown> = {}
    if (q.kind) filter.kind = q.kind
    if (q.channel) filter.channel = q.channel
    if (q.customerId) filter.customerId = q.customerId
    if (q.recommenderUserId) filter.recommenderUserId = q.recommenderUserId
    if (q.exhibitionId) filter.exhibitionId = q.exhibitionId
    if (q.status) filter.status = q.status
    const limit = Math.min(5000, Number(q.limit ?? 2000))
    const sales = await Sale.find(filter).sort({ createdAt: -1 }).limit(limit)
    return { sales: sales.map((s) => s.toJSON()) }
  })

  app.get('/sales/:id', { preHandler: [requirePerm('reports.view')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    return { sale: sale.toJSON() }
  })

  // Create ----------------------------------------------------------------
  app.post('/sales', { preHandler: [requirePerm('pos.sell')] }, async (req, reply) => {
    const parsed = CreateSaleBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const input = parsed.data
    const actorId = req.user!._id

    // Exhibition lifecycle lock — POS is open only while the exhibition is
    // active. Planned (not yet started) and closed (wound down) both block
    // billing, with status-specific copy so the operator knows what the
    // super admin needs to do.
    if (input.exhibitionId) {
      const ex = await Exhibition.findById(input.exhibitionId)
      if (ex && ex.status !== 'active') {
        const msg = ex.status === 'planned'
          ? `${ex.name} is still planned — ask the super admin to activate it before billing.`
          : ex.status === 'closed'
            ? `${ex.name} is closed — ask the super admin to re-open it before billing.`
            : `${ex.name} is ${ex.status} — billing is locked.`
        return reply.code(409).send({ error: msg })
      }
    }

    // Bill-number prefix by channel.
    let prefix = 'BILL-MUM'
    if (input.channel === 'website') prefix = 'BILL-WEB'
    else if (input.channel === 'exhibition' && input.exhibitionId) prefix = `BILL-${input.exhibitionId.split('_').pop()?.toUpperCase() || 'EXH'}`
    const billNo = await nextBillNo(prefix)

    const subtotal = input.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0)
    const discountTotal = input.lines.reduce((s, l) => s + l.discount, 0)
    // Shipping is only ever billed on website orders the office dispatches —
    // walk-in / exhibition customers walk away with the goods. Strip the value
    // server-side so a stray client field can't sneak it onto an in-person bill.
    const shippingCost = input.channel === 'website' ? Math.max(0, input.shippingCost ?? 0) : 0
    const shippingScope = input.channel === 'website' && shippingCost > 0 ? input.shippingScope : undefined
    const grandTotal = subtotal - discountTotal + shippingCost

    const now = new Date()
    const payments = input.payments.map((p) => ({
      saleId: 'pending', // filled below
      mode: p.mode,
      amount: p.amount,
      chequeNo: p.chequeNo,
      chequeDate: p.chequeDate ? new Date(p.chequeDate) : undefined,
      depositDate: p.depositDate ? new Date(p.depositDate) : undefined,
      gatewayRef: p.gatewayRef,
      status: p.status ?? (p.mode === 'cheque' ? 'pending' : 'cleared'),
      receivedAt: now,
    }))
    // Paid / due — credit + pending cheques don't count as paid.
    const paidTotal = payments.filter((p) => p.mode !== 'credit' && p.status === 'cleared').reduce((s, p) => s + p.amount, 0)
    const dueTotal = Math.max(0, grandTotal - paidTotal)

    // Freeze customer snapshot.
    const customer = await Customer.findById(input.customerId)
    if (!customer) return reply.code(400).send({ error: 'Customer not found.' })
    const customerSnapshot = {
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      gotra: customer.gotra,
      billingAddress: customer.billingAddress,
      shippingAddress: customer.shippingAddress,
    }

    // Create the sale first, then wire saleId into payments + reflect bead flips.
    const sale = await Sale.create({
      billNo,
      kind: 'invoice',
      channel: input.channel,
      exhibitionId: input.exhibitionId,
      websiteOrderId: input.websiteOrderId,
      logisticsProvider: input.logisticsProvider,
      customerId: input.customerId,
      customerSnapshot,
      recommenderUserId: input.recommenderUserId,
      accountantUserId: input.accountantUserId ?? actorId,
      lines: input.lines.map((l) => ({ ...l })),
      subtotal, discountTotal, shippingCost, shippingScope, grandTotal, paidTotal, dueTotal,
      status: 'finalized',
      payments,
      editLog: [],
      notifications: [],
      finalizedAt: now,
    })
    // Patch saleId back into each payment subdoc (Mongoose requires this after the fact).
    sale.payments.forEach((p) => { p.saleId = sale._id })
    await sale.save()

    // Flip bead / combination state to 'sold' for every applicable line.
    for (const line of input.lines) {
      if (line.refKind === 'bead') {
        const bead = await Bead.findById(line.refId)
        if (bead) {
          bead.state = 'sold'
          bead.soldSaleId = sale._id
          await bead.save()
          await Movement.create({
            entityKind: 'bead', entityId: bead._id, type: 'sale',
            toState: 'sold', byUserId: actorId, note: billNo,
          })
        }
      } else if (line.refKind === 'combination') {
        const combo = await Combination.findById(line.refId)
        if (combo) {
          combo.state = 'sold'
          await combo.save()
          await Movement.create({
            entityKind: 'combination', entityId: combo._id, type: 'sale',
            toState: 'sold', byUserId: actorId, note: billNo,
          })
        }
      }
      // refKind === 'sku' lines are pure catalog (no per-unit inventory).
    }

    await AuditLog.create({
      actorUserId: actorId, action: 'sale.create',
      entityKind: 'sale', entityId: sale._id,
      meta: { billNo, grandTotal, lines: input.lines.length },
    })

    // 45-day feedback automation — token + routing decided at billing time so
    // the customer's link is deep-linkable + the inbox owner is fixed from
    // day one. Skipped silently if creation fails (sale still succeeds).
    try {
      const route = await resolveFeedbackRoute(input.recommenderUserId, User as never)
      const dueDate = new Date(now)
      dueDate.setDate(dueDate.getDate() + 45)
      await Feedback.create({
        saleId: sale._id,
        customerId: input.customerId,
        recommenderUserId: input.recommenderUserId,
        dueDate,
        status: 'pending',
        channel: 'whatsapp',
        token: feedbackToken(),
        routedToUserId: route.userId,
        routedKind: route.kind,
        sentRequests: [],
      })
    } catch (err) {
      // Log but don't fail the sale — feedback row can be backfilled later.
      // eslint-disable-next-line no-console
      console.warn('[sales] feedback row create failed', err)
    }

    return reply.code(201).send({ sale: sale.toJSON() })
  })

  // Payments --------------------------------------------------------------
  app.post('/sales/:id/payments', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = AddPaymentBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    if (sale.kind !== 'invoice') return reply.code(400).send({ error: 'Credit notes do not accept additional payments.' })

    const p = parsed.data
    const payment = {
      saleId: sale._id,
      mode: p.mode,
      amount: p.amount,
      chequeNo: p.chequeNo,
      chequeDate: p.chequeDate ? new Date(p.chequeDate) : undefined,
      depositDate: p.depositDate ? new Date(p.depositDate) : undefined,
      gatewayRef: p.gatewayRef,
      status: p.status ?? (p.mode === 'cheque' ? 'pending' : 'cleared'),
      receivedAt: new Date(),
    }
    sale.payments.push(payment as never)
    recomputeSaleTotals(sale as never)
    await sale.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'payment.receive',
      entityKind: 'sale', entityId: sale._id,
      meta: { mode: p.mode, amount: p.amount, status: payment.status },
    })
    return { sale: sale.toJSON() }
  })

  // Clear cheque ----------------------------------------------------------
  app.patch('/sales/:id/payments/:pid/clear', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id, pid } = req.params as { id: string; pid: string }
    const parsed = (ClearChequeBody.safeParse(req.body ?? {}))
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    const payment = sale.payments.find((p) => p.id === pid)
    if (!payment) return reply.code(404).send({ error: 'Payment not found.' })
    if (payment.mode !== 'cheque') return reply.code(400).send({ error: 'Only cheque payments need to be cleared.' })
    if (payment.status === 'cleared') return reply.code(400).send({ error: 'Cheque is already cleared.' })

    payment.status = 'cleared'
    if (parsed.success && parsed.data?.depositDate) payment.depositDate = new Date(parsed.data.depositDate)
    else if (!payment.depositDate) payment.depositDate = new Date()

    recomputeSaleTotals(sale as never)
    await sale.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'payment.clear',
      entityKind: 'sale', entityId: sale._id,
      meta: { paymentId: pid, depositDate: payment.depositDate },
    })
    return { sale: sale.toJSON() }
  })

  // Bounce ----------------------------------------------------------------
  app.patch('/sales/:id/payments/:pid/bounce', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id, pid } = req.params as { id: string; pid: string }
    const parsed = BouncePaymentBody.safeParse(req.body ?? {})
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    const payment = sale.payments.find((p) => p.id === pid)
    if (!payment) return reply.code(404).send({ error: 'Payment not found.' })
    if (payment.status === 'bounced') return reply.code(400).send({ error: 'Payment is already marked bounced.' })

    payment.status = 'bounced'
    recomputeSaleTotals(sale as never)
    await sale.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'payment.bounce',
      entityKind: 'sale', entityId: sale._id,
      reason: parsed.success ? parsed.data.reason : undefined,
      meta: { paymentId: pid },
    })
    return { sale: sale.toJSON() }
  })

  // Invoice notification log (WhatsApp / email) — record-only. Kept for legacy
  // callers that have already sent via some other path and just want to log
  // the outcome. The new dispatch endpoint below (`/send-invoice`) is what
  // most clients should use today: it sends AND records atomically.
  app.post('/sales/:id/notifications', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = NotificationBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    sale.notifications.push({
      channel: parsed.data.channel,
      recipient: parsed.data.recipient,
      sentAt: new Date(),
      byUserId: req.user!._id,
    } as never)
    await sale.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'notification.send',
      entityKind: 'sale', entityId: sale._id,
      meta: { channel: parsed.data.channel, recipient: parsed.data.recipient },
    })
    return { sale: sale.toJSON() }
  })

  // Dispatch + record — fires the actual WhatsApp / email send via the
  // env-selected provider (mock by default, AiSensy / DoubleTick / SMTP when
  // env vars are configured), then on success appends the notification row.
  // Returns { ok, messageId?, provider?, error? } either way so the caller can
  // surface a friendly inline message.
  app.post('/sales/:id/send-invoice', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = SendNotificationBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ ok: false, error: 'Sale not found.' })

    const input = parsed.data
    let result
    if (input.channel === 'whatsapp') {
      if (!input.whatsappPreviewBody) return reply.code(400).send({ ok: false, error: 'whatsappPreviewBody required for WhatsApp send.' })
      result = await dispatchWhatsApp({
        recipient: input.recipient,
        templateParams: input.whatsappTemplateParams ?? [],
        previewBody: input.whatsappPreviewBody,
        templateName: input.whatsappTemplateName,
      })
    } else {
      if (!input.emailSubject || !input.emailText || !input.emailHtml) {
        return reply.code(400).send({ ok: false, error: 'emailSubject / emailText / emailHtml required for Email send.' })
      }
      result = await dispatchEmail({
        recipient: input.recipient,
        subject: input.emailSubject,
        text: input.emailText,
        html: input.emailHtml,
      })
    }

    // Only record + audit when the send actually succeeded — failed sends
    // shouldn't pollute the bill's "Sent" history (operator retries cleanly).
    if (result.ok) {
      sale.notifications.push({
        channel: input.channel,
        recipient: input.recipient,
        sentAt: new Date(),
        byUserId: req.user!._id,
      } as never)
      await sale.save()
      await AuditLog.create({
        actorUserId: req.user!._id, action: 'notification.send',
        entityKind: 'sale', entityId: sale._id,
        meta: {
          channel: input.channel,
          recipient: input.recipient,
          provider: result.provider,
          messageId: result.messageId,
        },
      })
    }
    return { ok: result.ok, messageId: result.messageId, provider: result.provider, error: result.error, sale: sale.toJSON() }
  })

  // Tiny health surface for the admin UI — "Notifications: aisensy + smtp"
  // type status display. No data, just the active provider names.
  app.get('/notifications/health', { preHandler: [requirePerm('users.manage')] }, async () => {
    return { ok: true, providers: activeProviderNames() }
  })

  // Shipment status — website orders only. Linear packed → shipped → delivered.
  // Returns `eventIndex` so the caller can record notifications against the
  // specific event it just created.
  app.post('/sales/:id/shipments', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = ShipmentStatusBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    if (sale.channel !== 'website') return reply.code(400).send({ error: 'Shipment tracking is only available for website orders.' })
    if (sale.kind === 'credit_note') return reply.code(400).send({ error: 'Credit notes do not have shipment status.' })

    const events = sale.shipmentEvents ?? []
    const last = events[events.length - 1]?.status
    const ALLOWED = { packed: undefined, shipped: 'packed', delivered: 'shipped' } as const
    if (ALLOWED[input.status] !== last) {
      return reply.code(400).send({ error: last
        ? `Cannot mark "${input.status}" after "${last}". Progression is packed → shipped → delivered.`
        : `Start with "packed" — the order must be marked packed before shipping.` })
    }
    if (input.status === 'shipped') {
      const providerNow = (input.logisticsProvider?.trim() || sale.logisticsProvider || '').trim()
      const trackingNow = (input.trackingNumber?.trim() || sale.trackingNumber || '').trim()
      if (!providerNow) return reply.code(400).send({ error: 'Pick a logistics provider before marking shipped.' })
      if (!trackingNow) return reply.code(400).send({ error: 'Enter the courier tracking / AWB number before marking shipped.' })
    }

    if (input.logisticsProvider?.trim()) sale.logisticsProvider = input.logisticsProvider.trim()
    if (input.trackingNumber?.trim()) sale.trackingNumber = input.trackingNumber.trim()
    if (input.expectedDeliveryDate) sale.expectedDeliveryDate = new Date(input.expectedDeliveryDate)

    sale.shipmentEvents.push({
      status: input.status,
      at: new Date(),
      byUserId: req.user!._id,
      note: input.note?.trim() || undefined,
      notifications: [],
    } as never)
    await sale.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'shipment.update',
      entityKind: 'sale', entityId: sale._id,
      meta: { status: input.status, provider: sale.logisticsProvider, tracking: sale.trackingNumber },
    })
    return { sale: sale.toJSON(), eventIndex: sale.shipmentEvents.length - 1 }
  })

  // Edit a finalized bill — recommender-code gated. Supports line changes +
  // recommender swap. Every edit appends a SaleEdit entry with before/after
  // diff and stamps status='edited'. Closed-exhibition lock stays client-side
  // until Exhibitions migrate (the UI pre-flight blocks the request anyway).
  app.patch('/sales/:id/edit', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = EditSaleBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    if (sale.kind === 'credit_note') return reply.code(400).send({ error: 'Credit notes are immutable.' })

    // Exhibition lifecycle lock — bill edits require an active exhibition.
    let exhibition: { name: string; recommenderUserIds: string[] } | null = null
    if (sale.exhibitionId) {
      const ex = await Exhibition.findById(sale.exhibitionId)
      if (ex && ex.status !== 'active') {
        const msg = ex.status === 'planned'
          ? `${ex.name} is still planned — ask the super admin to activate it before editing bills.`
          : ex.status === 'closed'
            ? `${ex.name} is closed — ask the super admin to re-open it before editing.`
            : `${ex.name} is ${ex.status} — bill edits are locked.`
        return reply.code(409).send({ error: msg })
      }
      if (ex) exhibition = { name: ex.name, recommenderUserIds: ex.recommenderUserIds ?? [] }
    }

    // Recommender approval gate — same rule as the local-first flow.
    const approver = (await User.findById(input.approverUserId)) as unknown as { role: string; secretCode?: string; additionalRoles?: string[] } | null
    if (!approver || approver.role !== 'recommender' || approver.secretCode !== input.approverCode) {
      return reply.code(403).send({ error: 'Invalid recommender approval code' })
    }

    // Recommender swap — validate the candidate is a real recommender AND,
    // for exhibition sales, the candidate is on the event's roster.
    if (input.recommenderUserId && input.recommenderUserId !== sale.recommenderUserId) {
      if (exhibition && !exhibition.recommenderUserIds.includes(input.recommenderUserId)) {
        return reply.code(400).send({ error: `That recommender isn't rostered on ${exhibition.name}.` })
      }
      const candidate = (await User.findById(input.recommenderUserId)) as unknown as { role: string; additionalRoles?: string[] } | null
      const isRec = candidate?.role === 'recommender' || candidate?.additionalRoles?.includes('recommender')
      if (!isRec) return reply.code(400).send({ error: 'Selected user is not a recommender.' })
    }

    const before = { lines: sale.lines.toObject?.() ?? JSON.parse(JSON.stringify(sale.lines)), grandTotal: sale.grandTotal, recommenderUserId: sale.recommenderUserId }
    if (input.lines) {
      sale.lines = input.lines as never
      sale.subtotal = input.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0)
      sale.discountTotal = input.lines.reduce((s, l) => s + l.discount, 0)
      sale.grandTotal = sale.subtotal - sale.discountTotal + (sale.shippingCost ?? 0)
      recomputeSaleTotals(sale as never)
    }
    if (input.recommenderUserId && input.recommenderUserId !== sale.recommenderUserId) {
      sale.recommenderUserId = input.recommenderUserId
    }
    sale.status = 'edited'
    sale.editLog.push({
      at: new Date(),
      byUserId: req.user!._id,
      approvedByUserId: input.approverUserId,
      reason: input.reason,
      before,
      after: { lines: sale.lines.toObject?.() ?? JSON.parse(JSON.stringify(sale.lines)), grandTotal: sale.grandTotal, recommenderUserId: sale.recommenderUserId },
    } as never)
    await sale.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'sale.edit',
      entityKind: 'sale', entityId: sale._id,
      reason: input.reason, approvalUsed: true,
      meta: { grandTotal: sale.grandTotal, recommenderUserId: sale.recommenderUserId },
    })
    return { sale: sale.toJSON() }
  })

  // Return one or more lines — creates a linked Credit Note (Sale kind=credit_note,
  // billNo CN-...). Original stays immutable; per-line returned qty is derived on
  // read by scanning prior CNs. Inventory flips back: bead → sellable at Mumbai
  // (walk-in/website) or at the exhibition's locationId (exhibition sales).
  // Combinations stay local-first until the Combinations collection migrates.
  app.post('/sales/:id/returns', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const parsed = ReturnSaleBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const input = parsed.data
    const orig = await Sale.findById(id)
    if (!orig) return reply.code(404).send({ error: 'Original bill not found.' })
    if (orig.kind === 'credit_note') return reply.code(400).send({ error: 'Cannot return a credit note.' })

    // Exhibition lifecycle lock — returns require an active exhibition.
    if (orig.exhibitionId) {
      const ex = await Exhibition.findById(orig.exhibitionId)
      if (ex && ex.status !== 'active') {
        const msg = ex.status === 'planned'
          ? `${ex.name} is still planned — ask the super admin to activate it before processing returns.`
          : ex.status === 'closed'
            ? `${ex.name} is closed — ask super admin to re-open before processing returns.`
            : `${ex.name} is ${ex.status} — returns are locked.`
        return reply.code(409).send({ error: msg })
      }
    }

    // Recommender approval gate.
    const approver = (await User.findById(input.approverUserId)) as unknown as { role: string; secretCode?: string } | null
    if (!approver || approver.role !== 'recommender' || approver.secretCode !== input.approverCode) {
      return reply.code(403).send({ error: 'Invalid recommender approval code.' })
    }

    // Sum prior returns per refId so partial-return state is always derived
    // (no denormalisation on the original).
    const priorCNs = await Sale.find({ kind: 'credit_note', relatedSaleId: orig._id })
    const alreadyReturned: Record<string, number> = {}
    for (const cn of priorCNs) {
      for (const l of cn.lines) alreadyReturned[l.refId] = (alreadyReturned[l.refId] ?? 0) + l.qty
    }

    // Build CN lines + bead-flip plan. Validate each ask against remaining qty.
    type Plan = { line: { id: string; refKind: string; refId: string; title: string; mukhi?: number; qty: number; unitPrice: number; discount: number; lineTotal: number }; refKind: string; refId: string }
    const plans: Plan[] = []
    let refundSubtotal = 0
    let refundDiscount = 0
    for (const ask of input.lines) {
      const ol = orig.lines.find((l) => l.id === ask.saleLineId)
      if (!ol) return reply.code(400).send({ error: `Line ${ask.saleLineId} not on this bill.` })
      const remaining = ol.qty - (alreadyReturned[ol.refId] ?? 0)
      if (ask.qty > remaining) return reply.code(400).send({ error: `Only ${remaining} of "${ol.title}" can still be returned.` })
      const portion = ask.qty / ol.qty
      const lineDiscount = Math.round(ol.discount * portion)
      const lineTotal = Math.round((ol.unitPrice * ask.qty) - lineDiscount)
      refundSubtotal += ol.unitPrice * ask.qty
      refundDiscount += lineDiscount
      plans.push({
        line: { id: `sl_${Math.random().toString(36).slice(2, 12)}`, refKind: ol.refKind, refId: ol.refId, title: ol.title, mukhi: ol.mukhi ?? undefined, qty: ask.qty, unitPrice: ol.unitPrice, discount: lineDiscount, lineTotal },
        refKind: ol.refKind, refId: ol.refId,
      })
    }

    // Destination for inventory return: Mumbai for walk-in/website, the
    // exhibition's locationId for exhibition sales.
    let destLocationId = 'loc_mum'
    if (orig.channel === 'exhibition' && orig.exhibitionId) {
      const ex = await Exhibition.findById(orig.exhibitionId)
      if (ex) destLocationId = ex.locationId
    }

    // Flip bead / combination state back to sellable at the destination location.
    for (const plan of plans) {
      if (plan.refKind === 'bead') {
        const bead = await Bead.findById(plan.refId)
        if (bead) {
          bead.state = 'sellable'
          bead.locationId = destLocationId
          bead.soldSaleId = undefined
          await bead.save()
          await Movement.create({
            entityKind: 'bead', entityId: bead._id, type: 'state_change',
            toState: 'sellable', toLocationId: destLocationId, byUserId: req.user!._id,
            note: `Returned via credit note · ${input.reason}`,
          })
        }
      } else if (plan.refKind === 'combination') {
        const combo = await Combination.findById(plan.refId)
        if (combo) {
          combo.state = 'sellable'
          combo.locationId = destLocationId
          await combo.save()
          await Movement.create({
            entityKind: 'combination', entityId: combo._id, type: 'state_change',
            toState: 'sellable', toLocationId: destLocationId, byUserId: req.user!._id,
            note: `Returned via credit note · ${input.reason}`,
          })
        }
      }
    }

    // Allocate CN billNo with the right channel prefix.
    const cnTail = orig.channel === 'exhibition' && orig.exhibitionId
      ? (orig.exhibitionId.split('_').pop()?.toUpperCase() || 'EXH')
      : (orig.channel === 'website' ? 'WEB' : 'MUM')
    const cnBillNo = await nextBillNo(`CN-${cnTail}`)

    const refundGrand = Math.max(0, Math.round(refundSubtotal - refundDiscount))
    const refundAmt = Math.round(input.refundAmount ?? refundGrand)

    // Fresh customer snapshot on the CN (vs. original's frozen snapshot — by design).
    const customer = await Customer.findById(orig.customerId)
    const customerSnapshot = customer ? {
      name: customer.name, phone: customer.phone, email: customer.email, gotra: customer.gotra,
      billingAddress: customer.billingAddress, shippingAddress: customer.shippingAddress,
    } : undefined

    const now = new Date()
    const cn = await Sale.create({
      billNo: cnBillNo,
      kind: 'credit_note',
      relatedSaleId: orig._id,
      channel: orig.channel,
      exhibitionId: orig.exhibitionId,
      customerId: orig.customerId,
      customerSnapshot,
      recommenderUserId: input.approverUserId,
      accountantUserId: req.user!._id,
      lines: plans.map((p) => p.line),
      subtotal: refundSubtotal,
      discountTotal: refundDiscount,
      grandTotal: refundGrand,
      paidTotal: refundAmt,
      dueTotal: Math.max(0, refundGrand - refundAmt),
      status: 'finalized',
      payments: [{
        saleId: 'pending',
        mode: input.refundMode,
        amount: refundAmt,
        status: input.refundMode === 'cheque' ? 'pending' : 'cleared',
        receivedAt: now,
      }],
      editLog: [],
      notifications: [],
      finalizedAt: now,
    })
    // Patch refund payment saleId back-reference.
    cn.payments.forEach((p) => { p.saleId = cn._id })
    await cn.save()

    await AuditLog.create({
      actorUserId: req.user!._id, action: 'sale.return',
      entityKind: 'sale', entityId: cn._id,
      reason: input.reason, approvalUsed: true,
      meta: { originalSaleId: orig._id, refundAmount: refundAmt, mode: input.refundMode, lines: plans.length },
    })
    return reply.code(201).send({ sale: cn.toJSON() })
  })

  // Per-shipment-event notification log. Mock provider already sent; the
  // notification row + audit go onto the specific shipmentEvents[idx] so the
  // timeline shows what was dispatched and when.
  app.post('/sales/:id/shipments/:idx/notifications', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id, idx } = req.params as { id: string; idx: string }
    const parsed = NotificationBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const eventIndex = Number(idx)
    if (!Number.isInteger(eventIndex) || eventIndex < 0) return reply.code(400).send({ error: 'Invalid event index.' })
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ error: 'Sale not found.' })
    const event = sale.shipmentEvents?.[eventIndex]
    if (!event) return reply.code(404).send({ error: 'Shipment event not found.' })

    event.notifications.push({
      channel: parsed.data.channel,
      recipient: parsed.data.recipient,
      sentAt: new Date(),
      byUserId: req.user!._id,
    } as never)
    await sale.save()
    await AuditLog.create({
      actorUserId: req.user!._id, action: 'shipment.notification',
      entityKind: 'sale', entityId: sale._id,
      meta: { eventIndex, status: event.status, channel: parsed.data.channel, recipient: parsed.data.recipient },
    })
    return { sale: sale.toJSON() }
  })

  // Shipment send-and-record — same pattern as /send-invoice but writes onto
  // the event timeline instead of the bill-level notifications array.
  app.post('/sales/:id/shipments/:idx/send', { preHandler: [requirePerm('pos.edit')] }, async (req, reply) => {
    const { id, idx } = req.params as { id: string; idx: string }
    const parsed = SendNotificationBody.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    const eventIndex = Number(idx)
    if (!Number.isInteger(eventIndex) || eventIndex < 0) return reply.code(400).send({ ok: false, error: 'Invalid event index.' })
    const sale = await Sale.findById(id)
    if (!sale) return reply.code(404).send({ ok: false, error: 'Sale not found.' })
    const event = sale.shipmentEvents?.[eventIndex]
    if (!event) return reply.code(404).send({ ok: false, error: 'Shipment event not found.' })

    const input = parsed.data
    let result
    if (input.channel === 'whatsapp') {
      if (!input.whatsappPreviewBody) return reply.code(400).send({ ok: false, error: 'whatsappPreviewBody required.' })
      result = await dispatchWhatsApp({
        recipient: input.recipient,
        templateParams: input.whatsappTemplateParams ?? [],
        previewBody: input.whatsappPreviewBody,
        templateName: input.whatsappTemplateName,
      })
    } else {
      if (!input.emailSubject || !input.emailText || !input.emailHtml) {
        return reply.code(400).send({ ok: false, error: 'emailSubject / emailText / emailHtml required.' })
      }
      result = await dispatchEmail({
        recipient: input.recipient,
        subject: input.emailSubject,
        text: input.emailText,
        html: input.emailHtml,
      })
    }
    if (result.ok) {
      event.notifications.push({
        channel: input.channel,
        recipient: input.recipient,
        sentAt: new Date(),
        byUserId: req.user!._id,
      } as never)
      await sale.save()
      await AuditLog.create({
        actorUserId: req.user!._id, action: 'shipment.notification',
        entityKind: 'sale', entityId: sale._id,
        meta: { eventIndex, status: event.status, channel: input.channel, recipient: input.recipient, provider: result.provider, messageId: result.messageId },
      })
    }
    return { ok: result.ok, messageId: result.messageId, provider: result.provider, error: result.error, sale: sale.toJSON() }
  })
}
