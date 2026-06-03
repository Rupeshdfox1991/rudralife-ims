// ============================================================================
// Server-side notification dispatch — picks a WhatsApp / Email provider based
// on env vars and fires the actual message. The web client never touches the
// BSP APIs directly (browser CORS + secret leakage); it POSTs to
// /api/sales/:id/send-invoice (and the other 3 send endpoints) which call
// `dispatchWhatsApp` / `dispatchEmail` here.
//
// To plug in real providers in production:
//   1. Set NOTIF_WHATSAPP_PROVIDER=aisensy (or doubletick) in .env
//   2. Set AISENSY_API_KEY + AISENSY_CAMPAIGN_NAME (or the DT equivalents)
//   3. Set NOTIF_EMAIL_PROVIDER=smtp
//   4. Set SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM_* etc.
//   5. Restart the API. Mock is the fallback when env vars are unset, so dev
//      and staging continue to log + succeed without a real BSP.
// ============================================================================

import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'

export type NotificationChannel = 'whatsapp' | 'email'

/** Result every provider returns — caller only checks `ok` + reads
 *  `messageId` for the audit row and `error` to surface to the operator. */
export interface SendResult {
  ok: boolean
  messageId?: string
  error?: string
  /** Which provider actually fired (mock vs aisensy vs doubletick / smtp).
   *  Stored on the notification record so future delivery-status webhooks
   *  can be correlated by id. */
  provider?: string
}

/** Loose typing of an outbound WhatsApp send — the web layer formats the
 *  template params; the server just dispatches via the configured BSP using
 *  the templateName from env (so changing templates doesn't need a code
 *  change, just an env update). `previewBody` is what the mock prints. */
export interface WhatsAppPayload {
  recipient: string
  /** Ordered params filling {{1}}, {{2}}, … in the BSP template. */
  templateParams: string[]
  /** Plain-text body the mock provider prints to the log — also useful for
   *  surfacing the about-to-send text in admin UI before the real send. */
  previewBody: string
  /** Optional override of which template to use — defaults to the env var
   *  configured for this provider. */
  templateName?: string
}

export interface EmailPayload {
  recipient: string
  subject: string
  text: string
  html: string
}

// ─── WhatsApp providers ────────────────────────────────────────────────────

interface WhatsAppProvider {
  name: string
  send(p: WhatsAppPayload): Promise<SendResult>
}

const mockWhatsAppProvider: WhatsAppProvider = {
  name: 'mock-whatsapp',
  async send(p) {
    // eslint-disable-next-line no-console
    console.info('[notifications] WhatsApp (MOCK) →', p.recipient, '\n' + p.previewBody)
    return { ok: true, messageId: `mock_wa_${Date.now()}`, provider: 'mock-whatsapp' }
  },
}

/** AiSensy v2 — POST https://backend.aisensy.com/campaign/t1/api/v2
 *  Body: { apiKey, campaignName, destination, userName, source,
 *          templateParams: string[] } */
const aisensyProvider: WhatsAppProvider = {
  name: 'aisensy',
  async send(p) {
    const apiKey = process.env.AISENSY_API_KEY
    const campaignName = p.templateName ?? process.env.AISENSY_CAMPAIGN_NAME
    const userName = process.env.AISENSY_USER_NAME ?? 'Rudralife'
    const source = process.env.AISENSY_SOURCE ?? 'rudralife-ims'
    if (!apiKey || !campaignName) {
      return { ok: false, error: 'AiSensy missing AISENSY_API_KEY or AISENSY_CAMPAIGN_NAME env var.', provider: 'aisensy' }
    }
    try {
      const res = await fetch('https://backend.aisensy.com/campaign/t1/api/v2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey, campaignName, destination: p.recipient, userName, source,
          templateParams: p.templateParams,
        }),
      })
      const body = await res.json().catch(() => ({})) as Record<string, unknown>
      if (!res.ok) return { ok: false, error: (body.message as string) || (body.error as string) || `AiSensy ${res.status}`, provider: 'aisensy' }
      return { ok: true, messageId: (body.submitted_message_id as string) || (body.messageId as string) || `aisensy_${Date.now()}`, provider: 'aisensy' }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), provider: 'aisensy' }
    }
  },
}

/** DoubleTick.io — POST https://public.doubletick.io/whatsapp/message/template
 *  Header: Authorization: <DOUBLETICK_API_KEY>
 *  Body: { messages: [{ to, content: { templateName, language: { code },
 *                       templateData: { body: { placeholders: string[] } } } }] } */
const doubletickProvider: WhatsAppProvider = {
  name: 'doubletick',
  async send(p) {
    const apiKey = process.env.DOUBLETICK_API_KEY
    const templateName = p.templateName ?? process.env.DOUBLETICK_TEMPLATE_NAME
    const language = process.env.DOUBLETICK_TEMPLATE_LANGUAGE ?? 'en'
    if (!apiKey || !templateName) {
      return { ok: false, error: 'DoubleTick missing DOUBLETICK_API_KEY or DOUBLETICK_TEMPLATE_NAME env var.', provider: 'doubletick' }
    }
    try {
      const res = await fetch('https://public.doubletick.io/whatsapp/message/template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': apiKey },
        body: JSON.stringify({
          messages: [{
            to: p.recipient,
            content: {
              templateName,
              language: { code: language },
              templateData: { body: { placeholders: p.templateParams } },
            },
          }],
        }),
      })
      const body = await res.json().catch(() => ({})) as { message?: string; id?: string; messages?: { id?: string }[] }
      if (!res.ok) return { ok: false, error: body.message || `DoubleTick ${res.status}`, provider: 'doubletick' }
      const messageId = body.messages?.[0]?.id || body.id || `doubletick_${Date.now()}`
      return { ok: true, messageId, provider: 'doubletick' }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), provider: 'doubletick' }
    }
  },
}

// ─── Email providers ───────────────────────────────────────────────────────

interface EmailProvider {
  name: string
  send(p: EmailPayload): Promise<SendResult>
}

const mockEmailProvider: EmailProvider = {
  name: 'mock-email',
  async send(p) {
    // eslint-disable-next-line no-console
    console.info('[notifications] Email (MOCK) →', p.recipient, '·', p.subject, '\n' + p.text)
    return { ok: true, messageId: `mock_em_${Date.now()}`, provider: 'mock-email' }
  },
}

/** SMTP via nodemailer — works for Gmail Workspace with an App Password
 *  (smtp.gmail.com:465 ssl) or any other SMTP relay. The transport is built
 *  on first send + cached so re-sends don't re-open a connection. */
let smtpTransporter: Transporter | null = null
function getSmtpTransporter(): Transporter | null {
  if (smtpTransporter) return smtpTransporter
  const host = process.env.SMTP_HOST
  const port = Number(process.env.SMTP_PORT ?? '465')
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  if (!host || !user || !pass) return null
  smtpTransporter = nodemailer.createTransport({
    host, port,
    secure: port === 465, // 465 = SSL, 587 = STARTTLS
    auth: { user, pass },
  })
  return smtpTransporter
}

const smtpProvider: EmailProvider = {
  name: 'smtp',
  async send(p) {
    const t = getSmtpTransporter()
    if (!t) {
      return { ok: false, error: 'SMTP missing SMTP_HOST / SMTP_USER / SMTP_PASS env var.', provider: 'smtp' }
    }
    const fromName = process.env.SMTP_FROM_NAME ?? 'Rudralife'
    const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER!
    try {
      const info = await t.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to: p.recipient,
        subject: p.subject,
        text: p.text,
        html: p.html,
      })
      return { ok: true, messageId: info.messageId, provider: 'smtp' }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), provider: 'smtp' }
    }
  },
}

// ─── Public dispatch surface ───────────────────────────────────────────────
// Each request reads env at call time so a hot-reload doesn't require process
// restart for picking up a config change. `dispatchWhatsApp` / `dispatchEmail`
// are what route handlers call.

function getWhatsAppProvider(): WhatsAppProvider {
  const id = (process.env.NOTIF_WHATSAPP_PROVIDER || '').trim().toLowerCase()
  if (id === 'aisensy') return aisensyProvider
  if (id === 'doubletick') return doubletickProvider
  return mockWhatsAppProvider
}

function getEmailProvider(): EmailProvider {
  const id = (process.env.NOTIF_EMAIL_PROVIDER || '').trim().toLowerCase()
  if (id === 'smtp' || id === 'gmail' || id === 'smtp_gmail') return smtpProvider
  return mockEmailProvider
}

export async function dispatchWhatsApp(p: WhatsAppPayload): Promise<SendResult> {
  return getWhatsAppProvider().send(p)
}

export async function dispatchEmail(p: EmailPayload): Promise<SendResult> {
  return getEmailProvider().send(p)
}

/** Surfaces which providers are currently configured — useful for the
 *  admin UI ("Notifications: AiSensy + SMTP wired") and the health-check
 *  endpoint we'll add later under /api/admin/health. */
export function activeProviderNames(): { whatsapp: string; email: string } {
  return { whatsapp: getWhatsAppProvider().name, email: getEmailProvider().name }
}
