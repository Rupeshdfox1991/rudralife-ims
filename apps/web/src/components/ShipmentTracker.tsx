// ============================================================================
// ShipmentTracker — visible on Bill Detail for every website-channel invoice.
// Drives the linear shipment lifecycle (packed → shipped → delivered) and
// fires WhatsApp + Email notifications to the customer on every transition
// via the existing mock provider in lib/notifications.ts. The real BSP +
// Gmail integration plugs in there without touching this component.
// ============================================================================

import { useMemo, useState } from 'react'
import { Package, Truck, CheckCircle2, MessageCircle, Mail, AlertTriangle, Calendar } from 'lucide-react'
import { useDb, getState } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { Card, Chip, Modal, Field } from '@/components/ui'
import { formatDate, formatDateTime } from '@/lib/format'
import { saleCustomer, userName } from '@/lib/selectors'
import { LOGISTICS_PROVIDERS, OTHER_PROVIDER, isKnownProvider } from '@/lib/logistics'
import {
  buildInvoiceUrl,
  buildShipmentWhatsApp,
  buildShipmentEmailSubject,
  buildShipmentEmailBody,
} from '@/lib/notifications'
import { formatDate as formatDateFn } from '@/lib/format'
import type { Sale, ShipmentStatus } from '@/lib/types'

const NEXT_STATUS: Record<ShipmentStatus | 'none', ShipmentStatus | null> = {
  none: 'packed',
  packed: 'shipped',
  shipped: 'delivered',
  delivered: null,
}

const STATUS_META: Record<ShipmentStatus, { label: string; chip: string; icon: React.ReactNode }> = {
  packed:    { label: 'Packed',    chip: 'bg-amber-100 text-amber-700',     icon: <Package size={12} /> },
  shipped:   { label: 'Shipped',   chip: 'bg-sky-100 text-sky-700',         icon: <Truck size={12} /> },
  delivered: { label: 'Delivered', chip: 'bg-emerald-100 text-emerald-700', icon: <CheckCircle2 size={12} /> },
}

export function ShipmentCard({ sale }: { sale: Sale }) {
  const db = useDb()
  const { can } = useAuth()
  const [openStatus, setOpenStatus] = useState<ShipmentStatus | null>(null)

  // Render gate — website channel, not a credit note. (Caller already filters,
  // but stay defensive in case the component gets reused elsewhere.)
  if (sale.channel !== 'website' || sale.kind === 'credit_note') return null

  const events = sale.shipmentEvents ?? []
  const current = events[events.length - 1]?.status
  const next = NEXT_STATUS[current ?? 'none']
  const canAct = can('pos.edit')

  return (
    <>
      <Card className="p-4 mt-5 print:hidden border-sky-100">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <Truck size={16} className="text-sky-700" />
          <span className="font-semibold text-ink-900">Shipment</span>
          {current
            ? <Chip className={STATUS_META[current].chip + ' flex items-center gap-1'}>{STATUS_META[current].icon} {STATUS_META[current].label}</Chip>
            : <Chip className="bg-ink-100 text-ink-600">Awaiting packing</Chip>}
          <div className="ml-auto">
            {canAct && next && (
              <button className="btn-primary text-sm" onClick={() => setOpenStatus(next)}>
                {next === 'packed' && <><Package size={13} /> Mark Packed</>}
                {next === 'shipped' && <><Truck size={13} /> Mark Shipped</>}
                {next === 'delivered' && <><CheckCircle2 size={13} /> Mark Delivered</>}
              </button>
            )}
            {!next && <span className="text-xs text-ink-500">Lifecycle complete</span>}
          </div>
        </div>

        {/* Provider / tracking / expected date summary */}
        <div className="grid sm:grid-cols-3 gap-3 text-sm">
          <Summary label="Logistics provider" value={sale.logisticsProvider ?? '—'} />
          <Summary label="Tracking / AWB" value={sale.trackingNumber ?? '—'} mono />
          <Summary label="Expected delivery" value={sale.expectedDeliveryDate ? formatDate(sale.expectedDeliveryDate) : '—'} />
        </div>

        {/* Timeline of every transition with sent-notification chips */}
        {events.length > 0 && (
          <div className="mt-4">
            <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-2">Timeline</div>
            <div className="space-y-2">
              {events.map((ev, idx) => (
                <div key={idx} className="rounded-xl border border-ink-100 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Chip className={STATUS_META[ev.status].chip + ' flex items-center gap-1'}>{STATUS_META[ev.status].icon} {STATUS_META[ev.status].label}</Chip>
                    <span className="text-xs text-ink-500">{formatDateTime(ev.at)} · by {userName(db, ev.byUserId)}</span>
                  </div>
                  {ev.note && <div className="text-xs text-ink-600 italic mt-1.5">"{ev.note}"</div>}
                  {(ev.notifications?.length ?? 0) > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {ev.notifications!.map((n, i) => (
                        <Chip key={i} className={n.channel === 'whatsapp' ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'}>
                          {n.channel === 'whatsapp' ? <MessageCircle size={11} /> : <Mail size={11} />} {n.recipient} · {formatDateTime(n.sentAt)}
                        </Chip>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {openStatus && <MarkShipmentStatusModal sale={sale} target={openStatus} onClose={() => setOpenStatus(null)} />}
    </>
  )
}

function Summary({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-lg bg-ink-50 px-3 py-2">
      <div className="text-[10px] uppercase tracking-widest text-ink-400">{label}</div>
      <div className={`text-sm text-ink-800 ${mono ? 'font-mono' : ''}`}>{value}</div>
    </div>
  )
}

function MarkShipmentStatusModal({ sale, target, onClose }: { sale: Sale; target: ShipmentStatus; onClose: () => void }) {
  const db = useDb()
  const { user } = useAuth()
  const customer = saleCustomer(db, sale)

  // Pre-fill provider state from the sale (set at POS) so the Shipped step shows
  // it as already-chosen; otherwise default to the sale.logisticsProvider being
  // a known provider OR the OTHER_PROVIDER bucket.
  const initialProviderKey = sale.logisticsProvider
    ? (isKnownProvider(sale.logisticsProvider) ? sale.logisticsProvider : OTHER_PROVIDER)
    : ''
  const initialProviderCustom = sale.logisticsProvider && !isKnownProvider(sale.logisticsProvider) ? sale.logisticsProvider : ''

  const [note, setNote] = useState('')
  const [providerKey, setProviderKey] = useState(initialProviderKey)
  const [providerCustom, setProviderCustom] = useState(initialProviderCustom)
  const [tracking, setTracking] = useState(sale.trackingNumber ?? '')
  const [expectedDate, setExpectedDate] = useState(sale.expectedDeliveryDate ? sale.expectedDeliveryDate.slice(0, 10) : '')
  const [sendWa, setSendWa] = useState(true)
  const [sendEm, setSendEm] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<{ wa?: string; em?: string; waErr?: string; emErr?: string } | null>(null)

  const resolvedProvider = providerKey === OTHER_PROVIDER ? providerCustom.trim() : providerKey
  const shippedGate = target === 'shipped' && (!resolvedProvider || !tracking.trim())

  const phone = customer?.phone ? customer.phone.replace(/\D/g, '') : ''
  const email = customer?.email ?? ''

  const submit = async () => {
    setErr(null); setBusy(true)
    const r = await repo.recordShipmentStatus(sale.id, {
      status: target,
      note: note.trim() || undefined,
      logisticsProvider: resolvedProvider || undefined,
      trackingNumber: tracking.trim() || undefined,
      expectedDeliveryDate: expectedDate ? new Date(expectedDate).toISOString() : undefined,
    }, user!.id)
    if (!r.ok || r.eventIndex == null) { setBusy(false); setErr(r.error ?? 'Failed to update status.'); return }

    // Server dispatches via env-selected provider AND records the notification
    // atomically — single round-trip per channel. Pull the freshest sale (with
    // the new event + provider/tracking fields persisted) so the template sees
    // the right data.
    const fresh = getState().sales.find((s) => s.id === sale.id)!
    const event = fresh.shipmentEvents![r.eventIndex]
    const ctx = { sale: fresh, customer: customer ?? { name: '—' }, event, invoiceUrl: buildInvoiceUrl(sale.id) }
    const result: { wa?: string; em?: string; waErr?: string; emErr?: string } = {}
    if (sendWa && phone) {
      // Template params: customer name, billNo, status label, courier/AWB (or
      // empty), invoiceUrl. Order matches the BSP-approved shipment template.
      const courier = fresh.logisticsProvider ? `${fresh.logisticsProvider}${fresh.trackingNumber ? ` · ${fresh.trackingNumber}` : ''}` : ''
      const eta = fresh.expectedDeliveryDate ? formatDateFn(fresh.expectedDeliveryDate) : ''
      const wa = await repo.recordShipmentNotification(sale.id, r.eventIndex, {
        channel: 'whatsapp', recipient: phone,
        whatsappTemplateParams: [ctx.customer.name, sale.billNo, event.status, courier, eta, ctx.invoiceUrl],
        whatsappPreviewBody: buildShipmentWhatsApp(ctx),
      }, user!.id)
      if (wa.ok) result.wa = wa.messageId ?? 'sent'
      else result.waErr = wa.error ?? 'WhatsApp failed'
    }
    if (sendEm && email) {
      const body = buildShipmentEmailBody(ctx)
      const em = await repo.recordShipmentNotification(sale.id, r.eventIndex, {
        channel: 'email', recipient: email,
        emailSubject: buildShipmentEmailSubject(ctx),
        emailText: body.text,
        emailHtml: body.html,
      }, user!.id)
      if (em.ok) result.em = em.messageId ?? 'sent'
      else result.emErr = em.error ?? 'Email failed'
    }
    setBusy(false); setDone(result)
  }

  const previewCtx = useMemo(() => ({
    sale: { ...sale,
      logisticsProvider: resolvedProvider || sale.logisticsProvider,
      trackingNumber: tracking.trim() || sale.trackingNumber,
      expectedDeliveryDate: expectedDate ? new Date(expectedDate).toISOString() : sale.expectedDeliveryDate,
    },
    customer: customer ?? { name: '—' },
    event: { status: target, at: new Date(0).toISOString(), byUserId: user!.id, note: note.trim() || undefined },
    invoiceUrl: buildInvoiceUrl(sale.id),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [resolvedProvider, tracking, expectedDate, note, target, sale.id])

  const title = `Mark ${STATUS_META[target].label} · ${sale.billNo}`

  return (
    <Modal open onClose={onClose} wide title={title} footer={done
      ? <button className="btn-primary" onClick={onClose}>Done</button>
      : <>
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" disabled={busy || shippedGate} onClick={submit}>
            {busy ? 'Updating…' : `Confirm ${STATUS_META[target].label}`}
          </button>
        </>
    }>
      {done ? (
        <div className="text-center py-4">
          <div className="text-emerald-500 text-3xl mb-1">✓</div>
          <div className="text-lg font-semibold text-ink-900">Marked {STATUS_META[target].label}</div>
          <div className="text-sm text-ink-500 mt-1 space-y-0.5">
            {done.wa && <div>WhatsApp sent to {phone}</div>}
            {done.em && <div>Email sent to {email}</div>}
            {done.waErr && <div className="text-rose-600">WhatsApp: {done.waErr}</div>}
            {done.emErr && <div className="text-rose-600">Email: {done.emErr}</div>}
            {!done.wa && !done.em && !done.waErr && !done.emErr && <div>Status updated. No notifications sent.</div>}
          </div>
        </div>
      ) : (
        <>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>Notifications fire server-side via the configured provider (mock by default; AiSensy / DoubleTick / SMTP when env vars are set). Configure providers in <code>apps/api/.env</code>.</span>
          </div>

          {target === 'shipped' && (
            <div className="grid sm:grid-cols-2 gap-3 mb-3">
              <Field label={<span>Logistics provider <span className="text-rose-600">*</span></span>}>
                <select className="input" value={providerKey} onChange={(e) => setProviderKey(e.target.value)}>
                  <option value="">— Pick a provider —</option>
                  {LOGISTICS_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
                  <option value={OTHER_PROVIDER}>Other (custom)</option>
                </select>
                {providerKey === OTHER_PROVIDER && (
                  <input className="input mt-2" placeholder="Courier name" value={providerCustom} onChange={(e) => setProviderCustom(e.target.value)} />
                )}
              </Field>
              <Field label={<span>Tracking / AWB number <span className="text-rose-600">*</span></span>}>
                <input className="input" placeholder="e.g. 1Z999AA10123456784" value={tracking} onChange={(e) => setTracking(e.target.value)} />
              </Field>
              <Field label={<span><Calendar size={11} className="inline mr-1" />Expected delivery date</span>} hint="Optional — flows into the customer notification template ('expected by 5 Jun').">
                <input type="date" className="input" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
              </Field>
            </div>
          )}

          <Field label="Note (optional)" hint="Free-text note included in the customer message, e.g. 'Fragile — please handle with care.'">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Internal note → shown to the customer in the message" />
          </Field>

          <div className="mt-4 rounded-xl border border-ink-100 p-3">
            <div className="text-xs font-semibold text-ink-700 mb-2">Notify customer</div>
            <label className="flex items-center gap-2 text-sm mb-1.5">
              <input type="checkbox" checked={sendWa} disabled={!phone} onChange={(e) => setSendWa(e.target.checked)} />
              <MessageCircle size={14} className="text-emerald-600" />
              WhatsApp — {phone ? <strong>{customer?.phone}</strong> : <span className="text-rose-600">no phone on file</span>}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sendEm} disabled={!email} onChange={(e) => setSendEm(e.target.checked)} />
              <Mail size={14} className="text-sky-600" />
              Email — {email ? <strong>{email}</strong> : <span className="text-rose-600">no email on file</span>}
            </label>

            <details className="mt-3 text-xs">
              <summary className="cursor-pointer text-ink-500 hover:text-ink-700">Preview template</summary>
              <div className="mt-2 grid sm:grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">WhatsApp</div>
                  <pre className="whitespace-pre-wrap rounded-lg bg-ink-50 p-2 text-[11px] text-ink-700">{buildShipmentWhatsApp(previewCtx)}</pre>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">Email</div>
                  <pre className="whitespace-pre-wrap rounded-lg bg-ink-50 p-2 text-[11px] text-ink-700">{`Subject: ${buildShipmentEmailSubject(previewCtx)}\n\n${buildShipmentEmailBody(previewCtx).text}`}</pre>
                </div>
              </div>
            </details>
          </div>

          {shippedGate && (
            <div className="mt-3 text-xs text-rose-600 flex items-center gap-1"><AlertTriangle size={12} /> Pick a provider and enter the tracking number to mark Shipped.</div>
          )}
          {err && <div className="mt-3 text-xs text-rose-600 flex items-center gap-1"><AlertTriangle size={12} /> {err}</div>}
        </>
      )}
    </Modal>
  )
}

