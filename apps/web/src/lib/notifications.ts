// ============================================================================
// Invoice notification providers — abstraction layer for the WhatsApp + email
// senders. Today this ships a MOCK that always succeeds after a brief delay
// (so the UI flow + notification log can be demoed without a backend). The
// real implementations land later, once the app is hosted on a server:
//
//   • WhatsApp — Rudralife has BOTH AiSensy and DoubleTick.io credentials.
//                Pick one at config time (PROVIDER_WHATSAPP). The shape of
//                `sendWhatsApp` matches what both BSPs accept — template name +
//                language + body params + optional PDF media URL.
//                AiSensy docs:    https://www.aisensy.com/docs/
//                DoubleTick docs: https://docs.doubletick.io/
//
//   • Email   — Google Workspace via Gmail API (OAuth) OR SMTP relay
//                (smtp.gmail.com:587 with a service account + app password).
//                The shape of `sendEmail` matches Gmail's `users.messages.send`
//                payload (recipient, subject, plain + html body, optional PDF
//                attachment as base64).
//
// All four hooks are async + return a normalised `{ ok, messageId?, error? }`
// so the repo + UI layer doesn't care which BSP is wired underneath.
//
// HOW TO PLUG IN THE REAL PROVIDER LATER:
//   1. Implement `aisensyProvider` / `doubletickProvider` / `gmailProvider`
//      below by replacing the `mock()` calls with `fetch(...)` against the
//      relevant API endpoints — secrets read from VITE_* env vars (build-time)
//      or a small server-side proxy if CORS is locked down.
//   2. Change the `getProvider()` export to return the env-selected provider.
//   3. Wire the optional `pdfUrl` — once hosted, a serverless function can
//      generate the invoice PDF on demand and return a signed URL. Until then
//      the template message just carries the clickable invoice URL.
// ============================================================================

import type { Sale, ShipmentEvent, ShipmentStatus, Feedback } from './types'
import { PUBLIC_BASE_URL } from '@/config'
import { inr, formatDate } from './format'

export type NotificationChannel = 'whatsapp' | 'email'

/** Minimum customer fields the template builders need. Loose type so both
 *  `CustomerSnapshot` (frozen on the sale) and `Customer` (live master)
 *  satisfy it without an unsafe cast in the calling component. */
export interface InvoiceCustomer { name: string; phone?: string; email?: string }

export interface InvoiceContext {
  sale: Sale
  customer: InvoiceCustomer
  /** Public invoice URL — the customer-facing /bills/:id link. */
  invoiceUrl: string
  /** Optional pre-generated PDF URL — populated when the server-side PDF
   *  generator exists. Both AiSensy + DoubleTick + Gmail accept a media URL. */
  pdfUrl?: string
}

export interface SendResult {
  ok: boolean
  /** Provider's message id (`SM...` for Twilio-style, `wamid.xxx` for Meta) —
   *  worth storing if you want to query delivery status callbacks later. */
  messageId?: string
  error?: string
}

/** Context for a website-order shipment notification — packed / shipped / delivered. */
export interface ShipmentContext {
  sale: Sale
  customer: InvoiceCustomer
  event: ShipmentEvent
  /** Public invoice URL (same /bills/:id link the invoice notification uses) so
   *  the customer can re-check their full order from any shipment update. */
  invoiceUrl: string
}

/** Context for the 45-day "How was your Rudraksha?" feedback request. */
export interface FeedbackRequestContext {
  sale: Sale
  customer: InvoiceCustomer
  feedback: Feedback
  /** Public feedback-form URL — opens at /feedback/:saleId?t=<token>. */
  feedbackUrl: string
}

/** Context for the weekly recommender digest — a single message summarising
 *  every new feedback row routed to one recommender. */
export interface FeedbackDigestContext {
  recommender: { id: string; name: string; phone?: string; email?: string }
  pendingCount: number
  awaitingReplyCount: number
  /** Last few customer comments (rating + first-name + snippet) — preview only. */
  recentItems: { customerFirstName: string; rating?: number; comment?: string; billNo: string }[]
  /** Deep-link back to the recommender's own inbox at /feedback. */
  inboxUrl: string
}

export interface NotificationProvider {
  /** Display name surfaced in Settings / status logs. */
  name: string
  sendWhatsApp(ctx: InvoiceContext, recipient: string): Promise<SendResult>
  sendEmail(ctx: InvoiceContext, recipient: string): Promise<SendResult>
  /** Shipment-update sends — WhatsApp + Email, fired when the team flips
   *  packed / shipped / delivered from the Bill Detail Shipment card. */
  sendShipmentWhatsApp(ctx: ShipmentContext, recipient: string): Promise<SendResult>
  sendShipmentEmail(ctx: ShipmentContext, recipient: string): Promise<SendResult>
  /** Feedback-request sends — WhatsApp + Email, fired from the admin "Pending
   *  feedback requests" queue (or a daily cron once we're on a server). */
  sendFeedbackRequestWhatsApp(ctx: FeedbackRequestContext, recipient: string): Promise<SendResult>
  sendFeedbackRequestEmail(ctx: FeedbackRequestContext, recipient: string): Promise<SendResult>
  /** Weekly recommender digest — one message summarises every new feedback
   *  row routed to one recommender. Fired manually from the Feedback page
   *  (or weekly cron once we're on a server). */
  sendFeedbackDigestWhatsApp(ctx: FeedbackDigestContext, recipient: string): Promise<SendResult>
  sendFeedbackDigestEmail(ctx: FeedbackDigestContext, recipient: string): Promise<SendResult>
}

// ---------------------------------------------------------------------------
// Pre-fill builders — same templates the real BSP messages will use, exposed
// here so the UI can preview exactly what the customer will receive.
// ---------------------------------------------------------------------------
export function buildInvoiceUrl(saleId: string): string {
  return `${PUBLIC_BASE_URL}/bills/${saleId}`
}

export function buildWhatsAppMessage(ctx: InvoiceContext): string {
  const { sale, customer } = ctx
  const firstName = customer.name?.split(' ').slice(-2).join(' ') ?? 'there'
  return [
    `🙏 Namaste ${firstName},`,
    ``,
    `Your invoice *${sale.billNo}* from Rudralife is ready.`,
    `Amount: *${inr(sale.grandTotal)}*${sale.dueTotal > 0 ? `  (${inr(sale.dueTotal)} pending)` : ''}`,
    ``,
    `View / download your invoice:`,
    ctx.invoiceUrl,
    ``,
    `ॐ Om Namah Shivay`,
    `— Team Rudralife`,
  ].join('\n')
}

export function buildEmailSubject(ctx: InvoiceContext): string {
  return `Invoice ${ctx.sale.billNo} from Rudralife · ${inr(ctx.sale.grandTotal)}`
}

export function buildEmailBody(ctx: InvoiceContext): { text: string; html: string } {
  const { sale, customer } = ctx
  const text = [
    `Namaste ${customer.name},`,
    ``,
    `Thank you for your purchase. Your invoice ${sale.billNo} for ${inr(sale.grandTotal)} is attached and also available online:`,
    ctx.invoiceUrl,
    ``,
    sale.dueTotal > 0 ? `Outstanding balance: ${inr(sale.dueTotal)}. Please settle at your convenience.` : `This invoice is fully paid. Thank you.`,
    ``,
    `Om Namah Shivay`,
    `Team Rudralife`,
  ].join('\n')
  const html = `<div style="font-family:Inter,Arial,sans-serif;line-height:1.55;color:#1f2937;max-width:560px;">
    <p>Namaste <strong>${customer.name}</strong>,</p>
    <p>Thank you for your purchase. Your invoice <strong>${sale.billNo}</strong> for <strong>${inr(sale.grandTotal)}</strong> is attached and also available online:</p>
    <p><a href="${ctx.invoiceUrl}" style="display:inline-block;background:#d96f1e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">View invoice</a></p>
    ${sale.dueTotal > 0
      ? `<p>Outstanding balance: <strong>${inr(sale.dueTotal)}</strong>. Please settle at your convenience.</p>`
      : `<p>This invoice is fully paid. Thank you.</p>`}
    <p style="margin-top:24px;color:#6b7280;font-size:13px;">ॐ Om Namah Shivay<br/>— Team Rudralife</p>
  </div>`
  return { text, html }
}

// ---------------------------------------------------------------------------
// Shipment-update templates — same shape as the invoice ones above, exposed so
// the UI can preview exactly what the customer will receive at each step.
// ---------------------------------------------------------------------------
const SHIPMENT_HEADLINE: Record<ShipmentStatus, string> = {
  packed: 'Your order is packed',
  shipped: 'Your order has been shipped',
  delivered: 'Your order has been delivered',
}

const SHIPMENT_VERB: Record<ShipmentStatus, string> = {
  packed: 'packed and ready for dispatch',
  shipped: 'shipped',
  delivered: 'delivered',
}

export function buildShipmentWhatsApp(ctx: ShipmentContext): string {
  const { sale, customer, event } = ctx
  const firstName = customer.name?.split(' ').slice(0, 1).join(' ') ?? 'there'
  const lines = [
    `🙏 Namaste ${firstName},`,
    ``,
    `${SHIPMENT_HEADLINE[event.status]} — *${sale.billNo}*.`,
  ]
  if (event.status === 'shipped') {
    if (sale.logisticsProvider) lines.push(`Courier: *${sale.logisticsProvider}*`)
    if (sale.trackingNumber) lines.push(`Tracking / AWB: *${sale.trackingNumber}*`)
    if (sale.expectedDeliveryDate) lines.push(`Expected by: *${formatDate(sale.expectedDeliveryDate)}*`)
  }
  if (event.status === 'delivered') {
    lines.push(`Thank you for choosing Rudralife. We hope your Rudraksha brings you peace and good fortune.`)
  }
  if (event.note) lines.push(``, `Note: ${event.note}`)
  lines.push(``, `View your order:`, ctx.invoiceUrl, ``, `ॐ Om Namah Shivay`, `— Team Rudralife`)
  return lines.join('\n')
}

export function buildShipmentEmailSubject(ctx: ShipmentContext): string {
  return `${SHIPMENT_HEADLINE[ctx.event.status]} · ${ctx.sale.billNo} · Rudralife`
}

export function buildShipmentEmailBody(ctx: ShipmentContext): { text: string; html: string } {
  const { sale, customer, event } = ctx
  const details: string[] = []
  if (event.status === 'shipped') {
    if (sale.logisticsProvider) details.push(`Courier: ${sale.logisticsProvider}`)
    if (sale.trackingNumber) details.push(`Tracking / AWB: ${sale.trackingNumber}`)
    if (sale.expectedDeliveryDate) details.push(`Expected delivery: ${formatDate(sale.expectedDeliveryDate)}`)
  }
  const textBody = [
    `Namaste ${customer.name},`,
    ``,
    `Your order ${sale.billNo} has been ${SHIPMENT_VERB[event.status]}.`,
    ...details,
    event.note ? `\nNote: ${event.note}` : '',
    ``,
    `View order: ${ctx.invoiceUrl}`,
    ``,
    event.status === 'delivered' ? `Thank you for choosing Rudralife.` : `We'll keep you updated as your order progresses.`,
    ``,
    `Om Namah Shivay`,
    `Team Rudralife`,
  ].filter(Boolean).join('\n')
  const htmlDetails = details.length
    ? `<ul style="margin:8px 0 0 0;padding-left:20px;color:#1f2937;">${details.map((d) => `<li>${d}</li>`).join('')}</ul>`
    : ''
  const html = `<div style="font-family:Inter,Arial,sans-serif;line-height:1.55;color:#1f2937;max-width:560px;">
    <p>Namaste <strong>${customer.name}</strong>,</p>
    <p>Your order <strong>${sale.billNo}</strong> has been <strong>${SHIPMENT_VERB[event.status]}</strong>.</p>
    ${htmlDetails}
    ${event.note ? `<p style="margin-top:12px;color:#4b5563;"><em>Note: ${event.note}</em></p>` : ''}
    <p style="margin-top:16px;"><a href="${ctx.invoiceUrl}" style="display:inline-block;background:#d96f1e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">View order</a></p>
    <p>${event.status === 'delivered' ? 'Thank you for choosing Rudralife.' : "We'll keep you updated as your order progresses."}</p>
    <p style="margin-top:24px;color:#6b7280;font-size:13px;">ॐ Om Namah Shivay<br/>— Team Rudralife</p>
  </div>`
  return { text: textBody, html }
}

// ---------------------------------------------------------------------------
// Feedback-request templates — fired 45 days after the bill date. Same shape
// as the invoice / shipment templates above. The feedbackUrl carries the
// per-feedback token so the customer's form opens with their order pre-filled.
// ---------------------------------------------------------------------------
export function buildFeedbackUrl(saleId: string, token: string): string {
  return `${PUBLIC_BASE_URL}/feedback/${saleId}?t=${encodeURIComponent(token)}`
}

export function buildFeedbackRequestWhatsApp(ctx: FeedbackRequestContext): string {
  const { sale, customer } = ctx
  const firstName = customer.name?.split(/\s+/)[0] ?? 'there'
  return [
    `🙏 Namaste ${firstName},`,
    ``,
    `45 days ago you brought home a Rudraksha from Rudralife (*${sale.billNo}*). We'd love to hear how it's been for you — has it brought you peace, focus, calm?`,
    ``,
    `Share your feedback in 2 minutes:`,
    ctx.feedbackUrl,
    ``,
    `Your words help other seekers find the right bead.`,
    ``,
    `ॐ Om Namah Shivay`,
    `— Team Rudralife`,
  ].join('\n')
}

export function buildFeedbackRequestEmailSubject(ctx: FeedbackRequestContext): string {
  return `How has your Rudraksha been? · ${ctx.sale.billNo} · Rudralife`
}

export function buildFeedbackRequestEmailBody(ctx: FeedbackRequestContext): { text: string; html: string } {
  const { sale, customer } = ctx
  const text = [
    `Namaste ${customer.name},`,
    ``,
    `It's been 45 days since your purchase from Rudralife (${sale.billNo}).`,
    `We'd love to hear how the Rudraksha has worked for you. Has it brought peace, focus, calm? Anything we should know?`,
    ``,
    `Share your feedback in 2 minutes:`,
    ctx.feedbackUrl,
    ``,
    `Your words help other seekers find the right bead.`,
    ``,
    `Om Namah Shivay`,
    `Team Rudralife`,
  ].join('\n')
  const html = `<div style="font-family:Inter,Arial,sans-serif;line-height:1.55;color:#1f2937;max-width:560px;">
    <p>Namaste <strong>${customer.name}</strong>,</p>
    <p>It's been 45 days since your purchase from Rudralife (<strong>${sale.billNo}</strong>). We'd love to hear how the Rudraksha has worked for you — has it brought you peace, focus, calm? Anything we should know?</p>
    <p style="margin-top:16px;"><a href="${ctx.feedbackUrl}" style="display:inline-block;background:#d96f1e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Share feedback in 2 minutes</a></p>
    <p style="color:#6b7280;">Your words help other seekers find the right bead.</p>
    <p style="margin-top:24px;color:#6b7280;font-size:13px;">ॐ Om Namah Shivay<br/>— Team Rudralife</p>
  </div>`
  return { text, html }
}

// ---------------------------------------------------------------------------
// Weekly recommender digest — fires once a week (or whenever the admin clicks
// "Send digests" on /feedback). Single message per recommender summarising
// new feedback activity so they don't have to remember to log in.
// ---------------------------------------------------------------------------
export function buildInboxUrl(): string {
  return `${PUBLIC_BASE_URL}/feedback`
}

export function buildFeedbackDigestWhatsApp(ctx: FeedbackDigestContext): string {
  const firstName = ctx.recommender.name.split(/\s+/)[0]
  const lines: string[] = [
    `🙏 Namaste ${firstName},`,
    ``,
    `Your customer feedback summary this week:`,
  ]
  if (ctx.pendingCount > 0) lines.push(`• *${ctx.pendingCount}* customer${ctx.pendingCount === 1 ? '' : 's'} ready to receive their 45-day request`)
  if (ctx.awaitingReplyCount > 0) lines.push(`• *${ctx.awaitingReplyCount}* customer${ctx.awaitingReplyCount === 1 ? '' : 's'} have submitted feedback — please reply`)
  if (ctx.recentItems.length > 0) {
    lines.push(``, `_Recent comments:_`)
    ctx.recentItems.slice(0, 3).forEach((it) => {
      const star = it.rating ? `${it.rating}★ ` : ''
      const snippet = it.comment ? `"${it.comment.slice(0, 80)}${it.comment.length > 80 ? '…' : ''}"` : ''
      lines.push(`• ${star}${it.customerFirstName} (${it.billNo}) ${snippet}`)
    })
  }
  if (ctx.pendingCount === 0 && ctx.awaitingReplyCount === 0 && ctx.recentItems.length === 0) {
    lines.push(`• No new feedback this week — well done.`)
  }
  lines.push(``, `Open your inbox:`, ctx.inboxUrl, ``, `ॐ Om Namah Shivay`, `— Team Rudralife`)
  return lines.join('\n')
}

export function buildFeedbackDigestEmailSubject(ctx: FeedbackDigestContext): string {
  const parts: string[] = []
  if (ctx.awaitingReplyCount > 0) parts.push(`${ctx.awaitingReplyCount} reply needed`)
  if (ctx.pendingCount > 0) parts.push(`${ctx.pendingCount} ready to send`)
  const lead = parts.length > 0 ? parts.join(' · ') : 'Weekly summary'
  return `Your customer feedback digest — ${lead} · Rudralife`
}

export function buildFeedbackDigestEmailBody(ctx: FeedbackDigestContext): { text: string; html: string } {
  const firstName = ctx.recommender.name.split(/\s+/)[0]
  const textLines: string[] = [
    `Namaste ${firstName},`,
    ``,
    `Your customer feedback summary this week:`,
    ctx.pendingCount > 0 ? `- ${ctx.pendingCount} customer(s) ready to receive their 45-day feedback request` : '',
    ctx.awaitingReplyCount > 0 ? `- ${ctx.awaitingReplyCount} customer(s) have submitted feedback awaiting your reply` : '',
  ].filter(Boolean)
  if (ctx.recentItems.length > 0) {
    textLines.push('', 'Recent comments:')
    ctx.recentItems.slice(0, 5).forEach((it) => {
      const star = it.rating ? `${it.rating}★ ` : ''
      const snippet = it.comment ? `"${it.comment}"` : ''
      textLines.push(`- ${star}${it.customerFirstName} (${it.billNo}) ${snippet}`)
    })
  }
  if (ctx.pendingCount === 0 && ctx.awaitingReplyCount === 0 && ctx.recentItems.length === 0) {
    textLines.push('No new feedback this week — well done.')
  }
  textLines.push('', `Open inbox: ${ctx.inboxUrl}`, '', 'Om Namah Shivay', 'Team Rudralife')

  const itemsHtml = ctx.recentItems.slice(0, 5).map((it) => `
    <li style="margin-bottom:6px;">
      ${it.rating ? `<strong>${it.rating}★</strong> ` : ''}
      <strong>${it.customerFirstName}</strong>
      <span style="color:#6b7280;">(${it.billNo})</span>
      ${it.comment ? `<div style="color:#4b5563;margin-top:2px;font-style:italic;">"${it.comment}"</div>` : ''}
    </li>`).join('')

  const html = `<div style="font-family:Inter,Arial,sans-serif;line-height:1.55;color:#1f2937;max-width:560px;">
    <p>Namaste <strong>${ctx.recommender.name}</strong>,</p>
    <p>Your customer feedback summary this week:</p>
    <ul style="padding-left:18px;margin:8px 0;">
      ${ctx.pendingCount > 0 ? `<li><strong>${ctx.pendingCount}</strong> customer(s) ready to receive their 45-day feedback request</li>` : ''}
      ${ctx.awaitingReplyCount > 0 ? `<li><strong>${ctx.awaitingReplyCount}</strong> customer(s) submitted feedback — please reply</li>` : ''}
      ${ctx.pendingCount === 0 && ctx.awaitingReplyCount === 0 && ctx.recentItems.length === 0 ? '<li>No new feedback this week — well done.</li>' : ''}
    </ul>
    ${ctx.recentItems.length > 0 ? `<p style="margin-top:14px;"><strong>Recent comments</strong></p><ul style="padding-left:18px;margin:6px 0;">${itemsHtml}</ul>` : ''}
    <p style="margin-top:16px;"><a href="${ctx.inboxUrl}" style="display:inline-block;background:#d96f1e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Open inbox</a></p>
    <p style="margin-top:24px;color:#6b7280;font-size:13px;">ॐ Om Namah Shivay<br/>— Team Rudralife</p>
  </div>`
  return { text: textLines.join('\n'), html }
}

// ---------------------------------------------------------------------------
// Mock provider — logs intent + returns success after a small delay. Drop-in
// for the demo. The real impl just replaces this body with `fetch(...)`.
// ---------------------------------------------------------------------------
function delay(ms: number) { return new Promise<void>((r) => setTimeout(r, ms)) }

export const mockProvider: NotificationProvider = {
  name: 'Mock (no backend yet)',
  async sendWhatsApp(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] WhatsApp →', recipient, '\n', buildWhatsAppMessage(ctx))
    return { ok: true, messageId: `mock_wa_${Date.now()}` }
  },
  async sendEmail(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] Email →', recipient, buildEmailSubject(ctx), '\n', buildEmailBody(ctx).text)
    return { ok: true, messageId: `mock_em_${Date.now()}` }
  },
  async sendShipmentWhatsApp(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] Shipment WhatsApp →', recipient, '\n', buildShipmentWhatsApp(ctx))
    return { ok: true, messageId: `mock_sh_wa_${Date.now()}` }
  },
  async sendShipmentEmail(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] Shipment Email →', recipient, buildShipmentEmailSubject(ctx), '\n', buildShipmentEmailBody(ctx).text)
    return { ok: true, messageId: `mock_sh_em_${Date.now()}` }
  },
  async sendFeedbackRequestWhatsApp(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] Feedback WhatsApp →', recipient, '\n', buildFeedbackRequestWhatsApp(ctx))
    return { ok: true, messageId: `mock_fb_wa_${Date.now()}` }
  },
  async sendFeedbackRequestEmail(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] Feedback Email →', recipient, buildFeedbackRequestEmailSubject(ctx), '\n', buildFeedbackRequestEmailBody(ctx).text)
    return { ok: true, messageId: `mock_fb_em_${Date.now()}` }
  },
  async sendFeedbackDigestWhatsApp(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] Digest WhatsApp →', recipient, '\n', buildFeedbackDigestWhatsApp(ctx))
    return { ok: true, messageId: `mock_dg_wa_${Date.now()}` }
  },
  async sendFeedbackDigestEmail(ctx, recipient) {
    await delay(500)
    // eslint-disable-next-line no-console
    console.info('[notifications.mock] Digest Email →', recipient, buildFeedbackDigestEmailSubject(ctx), '\n', buildFeedbackDigestEmailBody(ctx).text)
    return { ok: true, messageId: `mock_dg_em_${Date.now()}` }
  },
}

// ---------------------------------------------------------------------------
// AiSensy WhatsApp provider — STUB. Replace the fetch shape below with the
// real call once secrets are available. Endpoint: POST
// https://backend.aisensy.com/campaign/t1/api/v2 with { apiKey, campaignName,
// destination, userName, source, templateParams[] }.
// ---------------------------------------------------------------------------
// export const aisensyProvider: NotificationProvider = { ... }

// ---------------------------------------------------------------------------
// DoubleTick.io WhatsApp provider — STUB. POST https://public.doubletick.io/
// whatsapp/message/template with { messages: [{ to, content: { templateName,
// language, templateData: { body, header? } } }] }.
// ---------------------------------------------------------------------------
// export const doubletickProvider: NotificationProvider = { ... }

// ---------------------------------------------------------------------------
// Gmail provider — STUB. POST https://gmail.googleapis.com/gmail/v1/users/me/
// messages/send with base64-URL-encoded RFC-2822 mime payload. Requires
// OAuth2 access token from a Google Workspace service account.
// ---------------------------------------------------------------------------
// export const gmailProvider: NotificationProvider = { ... }

/**
 * Active provider. Swap this single line when the real integration lands —
 *   return env.VITE_PROVIDER === 'aisensy' ? aisensyProvider : doubletickProvider
 * Today it's the mock so the UI and notification log demo works without a
 * backend.
 */
export function getProvider(): NotificationProvider {
  return mockProvider
}
