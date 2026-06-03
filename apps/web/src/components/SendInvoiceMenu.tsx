// ============================================================================
// SendInvoiceMenu — header button on Bill Detail that opens a modal letting
// the operator dispatch the invoice over WhatsApp or email. Phase 1 uses a
// MOCK provider (lib/notifications.ts) that always succeeds after a brief
// delay; Phase 2 will swap that single function for the real AiSensy +
// DoubleTick + Gmail integrations without changing this component.
//
// What the operator sees:
//   • Two recipient rows — WhatsApp (customer.phone), Email (customer.email).
//     Rows missing the contact field are disabled with a hint.
//   • Preview of the exact template message that will go out (read-only).
//   • Send button per row — async, shows spinner + result.
//   • Already-sent badges with timestamp + sender.
// Everything is auditable: `Sale.notifications[]` carries every send + the
// audit log gets a `notification.send` row per attempt.
// ============================================================================

import { useState } from 'react'
import { MessageCircle, Mail, Send, Check, AlertTriangle, X } from 'lucide-react'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { Modal, Chip } from '@/components/ui'
import { formatDateTime } from '@/lib/format'
import { saleCustomer, userName } from '@/lib/selectors'
import { useDb } from '@/data/store'
import { buildInvoiceUrl, buildWhatsAppMessage, buildEmailBody, buildEmailSubject } from '@/lib/notifications'
import { inr } from '@/lib/format'
import type { Sale } from '@/lib/types'

export function SendInvoiceButton({ sale, className }: { sale: Sale; className?: string }) {
  const [open, setOpen] = useState(false)
  // Don't surface for credit notes — refunds don't get auto-broadcast.
  if (sale.kind === 'credit_note') return null
  return (
    <>
      <button className={className ?? 'btn-ghost'} onClick={() => setOpen(true)}>
        <Send size={14} /> Send invoice
      </button>
      {open && <SendInvoiceModal sale={sale} onClose={() => setOpen(false)} />}
    </>
  )
}

function SendInvoiceModal({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const db = useDb()
  const { user } = useAuth()
  const customer = saleCustomer(db, sale)
  const ctx = {
    sale,
    customer: customer ?? { name: '—', phone: '' },
    invoiceUrl: buildInvoiceUrl(sale.id),
  }
  const phone = customer?.phone ? digitsOnly(customer.phone) : ''
  const email = customer?.email ?? ''

  const [waBusy, setWaBusy] = useState(false)
  const [waOk, setWaOk] = useState<string | null>(null)
  const [waErr, setWaErr] = useState<string | null>(null)
  const [emBusy, setEmBusy] = useState(false)
  const [emOk, setEmOk] = useState<string | null>(null)
  const [emErr, setEmErr] = useState<string | null>(null)

  // Single round-trip: server dispatches via the env-selected BSP (mock by
  // default, AiSensy / DoubleTick / SMTP when wired) AND records the
  // notification atomically. Web no longer carries the send logic.
  const fireWhatsApp = async () => {
    if (!phone) return
    setWaBusy(true); setWaErr(null); setWaOk(null)
    // Template params fill {{1}}…{{4}} in whatever WhatsApp template the BSP
    // has approved for invoices. Order is fixed across providers — keep this
    // mapping aligned with the AiSensy / DoubleTick template definitions.
    const params = [
      ctx.customer.name,           // {{1}} customer name
      sale.billNo,                  // {{2}} bill no
      inr(sale.grandTotal),         // {{3}} amount
      ctx.invoiceUrl,               // {{4}} invoice URL
    ]
    const r = await repo.recordInvoiceSend(sale.id, {
      channel: 'whatsapp', recipient: phone,
      whatsappTemplateParams: params,
      whatsappPreviewBody: buildWhatsAppMessage(ctx),
    }, user!.id)
    setWaBusy(false)
    if (r.ok) setWaOk(r.messageId ?? 'sent')
    else setWaErr(r.error ?? 'Failed')
  }
  const fireEmail = async () => {
    if (!email) return
    setEmBusy(true); setEmErr(null); setEmOk(null)
    const body = buildEmailBody(ctx)
    const r = await repo.recordInvoiceSend(sale.id, {
      channel: 'email', recipient: email,
      emailSubject: buildEmailSubject(ctx),
      emailText: body.text,
      emailHtml: body.html,
    }, user!.id)
    setEmBusy(false)
    if (r.ok) setEmOk(r.messageId ?? 'sent')
    else setEmErr(r.error ?? 'Failed')
  }

  const previousWa = (sale.notifications ?? []).filter((n) => n.channel === 'whatsapp')
  const previousEm = (sale.notifications ?? []).filter((n) => n.channel === 'email')

  return (
    <Modal open onClose={onClose} wide title={`Send invoice · ${sale.billNo}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Close</button>
    </>}>
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
        <span>
          Sends fire server-side via the env-configured provider (mock by default; AiSensy / DoubleTick / SMTP when wired). Configure in <code>apps/api/.env</code>.
        </span>
      </div>

      {/* WhatsApp row */}
      <ChannelRow
        title="WhatsApp"
        icon={<MessageCircle size={16} className="text-emerald-600" />}
        recipientLabel="Phone"
        recipient={customer?.phone}
        missingHint="No phone on the customer record — add one in /customers to enable WhatsApp."
        previewLabel="Template preview"
        preview={buildWhatsAppMessage(ctx)}
        busy={waBusy}
        ok={waOk}
        err={waErr}
        onSend={fireWhatsApp}
        previousSends={previousWa.map((n) => ({ at: n.sentAt, by: userName(db, n.byUserId), recipient: n.recipient }))}
      />

      {/* Email row */}
      <ChannelRow
        title="Email"
        icon={<Mail size={16} className="text-sky-600" />}
        recipientLabel="Email"
        recipient={customer?.email}
        missingHint="No email on the customer record — add one in /customers to enable email."
        previewLabel="Template preview"
        preview={`Subject: ${buildEmailSubject(ctx)}\n\n${buildEmailBody(ctx).text}`}
        busy={emBusy}
        ok={emOk}
        err={emErr}
        onSend={fireEmail}
        previousSends={previousEm.map((n) => ({ at: n.sentAt, by: userName(db, n.byUserId), recipient: n.recipient }))}
      />
    </Modal>
  )
}

function ChannelRow({
  title, icon, recipientLabel, recipient, missingHint, previewLabel, preview,
  busy, ok, err, onSend, previousSends,
}: {
  title: string
  icon: React.ReactNode
  recipientLabel: string
  recipient: string | undefined
  missingHint: string
  previewLabel: string
  preview: string
  busy: boolean
  ok: string | null
  err: string | null
  onSend: () => void
  previousSends: { at: string; by: string; recipient: string }[]
}) {
  const has = !!recipient
  return (
    <div className="rounded-xl border border-ink-100 p-3 mb-3">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        {icon}
        <span className="font-semibold text-ink-900">{title}</span>
        {has ? (
          <span className="text-xs text-ink-500">{recipientLabel}: <strong className="text-ink-700">{recipient}</strong></span>
        ) : (
          <span className="text-xs text-rose-600 flex items-center gap-1"><X size={11} /> {missingHint}</span>
        )}
        <button
          className="btn-primary text-sm ml-auto"
          disabled={!has || busy}
          onClick={onSend}
        >
          {busy ? 'Sending…' : ok ? <><Check size={14} /> Sent</> : 'Send now'}
        </button>
      </div>

      {ok && (
        <div className="text-xs text-emerald-700 mb-2 flex items-center gap-1"><Check size={12} /> Delivered to {recipient} <span className="text-ink-400">· id: {ok}</span></div>
      )}
      {err && (
        <div className="text-xs text-rose-600 mb-2 flex items-center gap-1"><AlertTriangle size={12} /> {err}</div>
      )}

      {has && (
        <details className="text-xs">
          <summary className="cursor-pointer text-ink-500 hover:text-ink-700">{previewLabel}</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-ink-50 p-2 text-[11px] text-ink-700">{preview}</pre>
        </details>
      )}

      {previousSends.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {previousSends.map((s, i) => (
            <Chip key={i} className="bg-emerald-50 text-emerald-700">Sent · {formatDateTime(s.at)} by {s.by}</Chip>
          ))}
        </div>
      )}
    </div>
  )
}

function digitsOnly(s: string): string {
  // Strip every non-digit so wa.me / API receivers get a clean international number.
  return s.replace(/\D/g, '')
}
