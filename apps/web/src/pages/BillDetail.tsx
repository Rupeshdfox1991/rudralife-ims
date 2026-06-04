import { useEffect, useState, useMemo } from 'react'
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Printer, Download, Pencil, History, ShieldCheck, Undo2, FileText, Wallet, Check, AlertTriangle } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field } from '@/components/ui'
import { inr, formatDate, formatDateRange, formatDateTime, amountInWordsIndian } from '@/lib/format'
import { userName, saleCustomer, returnedQuantities, billPaymentStatus, exhibitionLabel, BILL_PAYMENT_STATUS_META } from '@/lib/selectors'
import { formatAddressMultiLine } from '@/components/CustomerLookup'
import { EditBillModal, ChannelTag } from '@/pages/POS'
import { SendInvoiceButton } from '@/components/SendInvoiceMenu'
import { ShipmentCard } from '@/components/ShipmentTracker'
import type { Sale, Payment, PaymentMode, ID } from '@/lib/types'

// ============================================================================
// Bill detail / invoice view.
//
// Renders a Tally-style invoice from the Sale's customerSnapshot (NOT the live
// master record — past bills must stay immutable). Tab-strip on the page lets
// the operator switch between the printable Invoice view and the Version
// history view; print + edit actions live in the header.
//
// Print + Download both call window.print() with a print-optimised layout —
// the user picks "Save as PDF" in the print dialog to get a file. The page
// uses Tailwind's `print:` variants to hide nav/sidebar/buttons when printing.
// ============================================================================
export default function BillDetail() {
  const { saleId = '' } = useParams<{ saleId: string }>()
  const navigate = useNavigate()
  const db = useDb()
  const { user, can } = useAuth()
  const [tab, setTab] = useState<'invoice' | 'history'>('invoice')
  const [editOpen, setEditOpen] = useState(false)
  const [returnOpen, setReturnOpen] = useState(false)
  // Receive Payment modal can be auto-opened via /bills/:id?receivePayment=1 — used
  // by the Find Bill widget on the POS surfaces so the customer can settle their
  // open balance from wherever they show up.
  const [searchParams, setSearchParams] = useSearchParams()
  const [receivePayOpen, setReceivePayOpen] = useState(false)
  useEffect(() => {
    if (searchParams.get('receivePayment') === '1') {
      setReceivePayOpen(true)
      searchParams.delete('receivePayment')
      setSearchParams(searchParams, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const sale = db.sales.find((s) => s.id === saleId)
  if (!sale) {
    return (
      <div>
        <PageHeader title="Bill not found" actions={<button className="btn-ghost" onClick={() => navigate(-1)}><ArrowLeft size={15} /> Back</button>} />
      </div>
    )
  }

  // Locked-by-closed-exhibition check matches what repo.editSale enforces — we
  // surface it in the UI so the Edit button can show why it's disabled.
  const ex = sale.exhibitionId ? db.exhibitions.find((e) => e.id === sale.exhibitionId) : undefined
  const exhibitionClosed = ex?.status === 'closed'
  const canEdit = can('pos.edit') && !exhibitionClosed
  const editDisabledReason = exhibitionClosed ? `${ex?.name} is closed — re-open before editing.` : undefined
  // Returns are gated identically to edits — recommender approval inside the modal.
  // Credit notes can't themselves be returned.
  const isInvoice = sale.kind !== 'credit_note'
  const linkedCreditNotes = useMemo(() => db.sales.filter((s) => s.kind === 'credit_note' && s.relatedSaleId === sale.id), [db.sales, sale.id])
  const returnedQty = useMemo(() => returnedQuantities(db, sale.id), [db, sale.id])
  const hasReturnableLines = isInvoice && sale.lines.some((l) => (l.qty - (returnedQty[l.refId] ?? 0)) > 0)
  const canReturn = isInvoice && can('pos.edit') && !exhibitionClosed && hasReturnableLines
  // Payment lifecycle — chip in the header + Receive payment shortcut. Visible only
  // for invoices; credit notes get the existing "Credit Note" chip instead.
  const paymentStatus = isInvoice ? billPaymentStatus(sale) : undefined
  const paymentStatusMeta = paymentStatus ? BILL_PAYMENT_STATUS_META[paymentStatus] : undefined
  const canReceivePayment = isInvoice && can('pos.edit') && !exhibitionClosed && sale.dueTotal > 0

  return (
    <div>
      {/* Header with actions — hidden in the print output via print:hidden. */}
      <div className="print:hidden">
        <PageHeader
          title={<span className="flex items-center gap-2">{sale.billNo}<ChannelTag channel={sale.channel} />{paymentStatusMeta && <Chip className={paymentStatusMeta.chip}>{paymentStatusMeta.label}{paymentStatus === 'partial' || paymentStatus === 'bounced' ? ` · ${inr(sale.dueTotal)} due` : ''}</Chip>}</span>}
          subtitle={`${ex ? `${exhibitionLabel(ex)} · ` : sale.channel === 'website' ? 'Website order · ' : 'Walk-in / Retail · '}${formatDateTime(sale.createdAt)}`}
          actions={
            <div className="flex items-center gap-2 flex-wrap">
              <button className="btn-ghost" onClick={() => navigate(-1)}><ArrowLeft size={15} /> Back</button>
              <button className="btn-ghost" onClick={() => window.print()}><Printer size={15} /> Print</button>
              <button className="btn-ghost" onClick={() => window.print()} title="Choose 'Save as PDF' in the print dialog"><Download size={15} /> Download</button>
              {isInvoice && <SendInvoiceButton sale={sale} className="btn-ghost" />}
              {canReceivePayment && (
                <button className="btn-primary" onClick={() => setReceivePayOpen(true)}><Wallet size={15} /> Receive payment</button>
              )}
              {canReturn && (
                <button className="btn-ghost" onClick={() => setReturnOpen(true)}><Undo2 size={15} /> Return / Refund</button>
              )}
              {canEdit && (
                <button className="btn-primary" onClick={() => setEditOpen(true)}><Pencil size={15} /> Edit bill</button>
              )}
              {!canEdit && editDisabledReason && (
                <span className="text-xs text-ink-500" title={editDisabledReason}>Editing locked</span>
              )}
            </div>
          }
        />

        <div className="mb-3 flex items-center gap-2">
          <TabBtn active={tab === 'invoice'} onClick={() => setTab('invoice')}>Invoice</TabBtn>
          <TabBtn active={tab === 'history'} onClick={() => setTab('history')}>
            Version history{sale.editLog.length > 0 ? ` · ${sale.editLog.length}` : ''}
          </TabBtn>
        </div>
      </div>

      {tab === 'invoice' && <InvoiceView sale={sale} />}
      {tab === 'history' && <HistoryView sale={sale} />}

      {editOpen && <EditBillModal sale={sale} onClose={() => setEditOpen(false)} />}
      {returnOpen && <ReturnBillModal sale={sale} actor={user!.id} onClose={() => setReturnOpen(false)} />}
      {receivePayOpen && <ReceivePaymentModal sale={sale} actor={user!.id} onClose={() => setReceivePayOpen(false)} />}
    </div>
  )
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`px-3 py-1.5 rounded-lg text-sm transition ${active ? 'bg-ink-900 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'}`}>
      {children}
    </button>
  )
}

// Tally-style invoice — seller header, Bill-To / Ship-To panels, line items
// table, totals block, amount in words, payments, signatures. Rendered from
// the FROZEN snapshot on the sale, so admin edits to the customer master never
// change historical invoices.
function InvoiceView({ sale }: { sale: Sale }) {
  const db = useDb()
  const { user, can } = useAuth()
  const canActOnPayments = can('pos.edit')
  const cust = saleCustomer(db, sale)
  const ex = sale.exhibitionId ? db.exhibitions.find((e) => e.id === sale.exhibitionId) : undefined
  const isCN = sale.kind === 'credit_note'
  const originalSale = isCN && sale.relatedSaleId ? db.sales.find((s) => s.id === sale.relatedSaleId) : undefined
  const linkedCreditNotes = !isCN ? db.sales.filter((s) => s.kind === 'credit_note' && s.relatedSaleId === sale.id) : []
  const billing = cust?.billingAddress as { line1?: string; line2?: string; city?: string; state?: string; pincode?: string; country?: string } | undefined
  const shipping = (cust?.shippingAddress as typeof billing) || billing
  const billingLines = formatAddressMultiLine(billing)
  const shippingLines = formatAddressMultiLine(shipping)
  const usesBillingForShipping = !cust?.shippingAddress

  return (
    <div className="card p-8 print:shadow-none print:border-0 print:p-0 print:max-w-none print:rounded-none">
      {/* Seller header */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b-2 border-ink-900">
        <div>
          <div className="text-2xl font-bold text-ink-900">Rudralife</div>
          <div className="text-xs text-ink-500 mt-0.5">Premium Rudraksha Beads &amp; Combinations</div>
          <div className="text-[11px] text-ink-500">Mumbai, Maharashtra · India</div>
          {/* Future: seller GSTIN goes here once Slice 3's GST path is live. */}
        </div>
        <div className="text-right">
          <div className="text-[11px] uppercase tracking-widest text-ink-500">{isCN ? 'Credit Note' : 'Tax Invoice'}</div>
          <div className="font-mono text-base font-semibold text-ink-900 mt-1">{sale.billNo}</div>
          <div className="text-xs text-ink-600 mt-1">Date: <strong>{formatDate(sale.createdAt)}</strong></div>
          <div className="text-xs text-ink-600 mt-0.5">Channel: <strong className="capitalize">{sale.channel === 'walk_in' ? 'Walk-in (Office)' : sale.channel === 'website' ? 'Website Order' : 'Exhibition'}</strong></div>
          {isCN && originalSale && (
            <div className="text-xs text-ink-600 mt-0.5">Against: <Link to={`/bills/${originalSale.id}`} className="font-semibold text-brand-700 hover:underline">{originalSale.billNo}</Link></div>
          )}
          {sale.status === 'edited' && <Chip className="mt-2 bg-amber-100 text-amber-700">Revised</Chip>}
        </div>
      </div>

      {/* Bill-To / Ship-To */}
      <div className="grid sm:grid-cols-2 gap-6 mt-5">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">Bill to</div>
          <div className="font-semibold text-ink-900">{cust?.name ?? '—'}</div>
          {cust?.gotra && <div className="text-xs text-ink-600">Gotra: {cust.gotra}</div>}
          {billingLines.length === 0 ? (
            <div className="text-sm text-ink-400 italic">No billing address on file</div>
          ) : (
            <div className="text-sm text-ink-700 mt-1">{billingLines.map((l, i) => <div key={i}>{l}</div>)}</div>
          )}
          {billing?.country && <div className="text-sm text-ink-700">{billing.country}</div>}
          {cust?.phone && <div className="text-xs text-ink-500 mt-1">{cust.phone}{cust.email ? ` · ${cust.email}` : ''}</div>}
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">
            Ship to{usesBillingForShipping && <span className="ml-1 text-ink-400 normal-case">(same as billing)</span>}
          </div>
          {shippingLines.length === 0 ? (
            <div className="text-sm text-ink-400 italic">—</div>
          ) : (
            <div className="text-sm text-ink-700 mt-1">{shippingLines.map((l, i) => <div key={i}>{l}</div>)}</div>
          )}
          {shipping?.country && <div className="text-sm text-ink-700">{shipping.country}</div>}
        </div>
      </div>

      {/* Line items */}
      <table className="w-full mt-6 border-t border-ink-200">
        <thead>
          <tr className="text-[11px] uppercase tracking-widest text-ink-500 border-b border-ink-200">
            <th className="py-2 px-2 text-left w-10">#</th>
            <th className="py-2 px-2 text-left">Description</th>
            <th className="py-2 px-2 text-right w-16">Qty</th>
            <th className="py-2 px-2 text-right w-24">Rate</th>
            <th className="py-2 px-2 text-right w-20">Discount</th>
            <th className="py-2 px-2 text-right w-28">Amount</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l, i) => (
            <tr key={l.id} className="border-b border-ink-100">
              <td className="py-2 px-2 text-sm text-ink-600">{i + 1}</td>
              <td className="py-2 px-2 text-sm text-ink-900">{l.title}{l.mukhi ? <span className="text-ink-500"> · {l.mukhi} Mukhi</span> : ''}</td>
              <td className="py-2 px-2 text-sm text-right tabular-nums">{l.qty}</td>
              <td className="py-2 px-2 text-sm text-right tabular-nums">{inr(l.unitPrice)}</td>
              <td className="py-2 px-2 text-sm text-right tabular-nums">{l.discount > 0 ? `– ${inr(l.discount)}` : '—'}</td>
              <td className="py-2 px-2 text-sm text-right tabular-nums font-semibold">{inr(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="mt-4 flex justify-end">
        <div className="w-full sm:w-72 text-sm">
          <TotalRow label="Subtotal" value={inr(sale.subtotal)} />
          {sale.discountTotal > 0 && <TotalRow label="Discount" value={`– ${inr(sale.discountTotal)}`} />}
          {sale.shippingCost ? <TotalRow label={`Shipping${sale.shippingScope ? ` (${sale.shippingScope})` : ''}`} value={`+ ${inr(sale.shippingCost)}`} /> : null}
          <div className="border-t border-ink-300 my-1" />
          <TotalRow label="Grand total" value={inr(sale.grandTotal)} bold />
          <TotalRow label="Paid" value={inr(sale.paidTotal)} />
          {sale.dueTotal > 0 && <TotalRow label="Due" value={inr(sale.dueTotal)} warn />}
        </div>
      </div>

      <div className="mt-4 px-4 py-3 rounded-xl bg-ink-50 border border-ink-100 text-sm">
        <span className="text-ink-500">Amount in words:</span> <strong className="text-ink-900">{amountInWordsIndian(sale.grandTotal)}</strong>
      </div>

      {/* Payments */}
      {sale.payments.length > 0 && (
        <div className="mt-5 print:break-inside-avoid">
          <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-2">Payments</div>
          <div className="rounded-xl border border-ink-100 divide-y divide-ink-100">
            {sale.payments.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <div className="uppercase text-[11px] font-semibold tracking-wide text-ink-700 w-14">{p.mode}</div>
                <div className="tabular-nums font-semibold text-ink-900">{inr(p.amount)}</div>
                <div className="text-xs text-ink-500">{formatDate(p.receivedAt)}</div>
                {p.chequeNo && <div className="text-xs text-ink-500">Cheque #{p.chequeNo}</div>}
                {p.gatewayRef && <div className="text-xs text-ink-500">Txn ref: <code className="text-[11px] font-semibold text-ink-700">{p.gatewayRef}</code></div>}
                {p.depositDate && p.status === 'cleared' && <div className="text-[11px] text-ink-400">deposited {formatDate(p.depositDate)}</div>}
                <Chip className={`ml-auto text-[11px] ${p.status === 'cleared' ? 'bg-emerald-100 text-emerald-700' : p.status === 'pending' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>{p.status}</Chip>
                {/* Per-row clearance / bounce actions — gated by pos.edit. Hidden in
                    print output. Pending → can clear or bounce; cleared cheques can
                    still bounce (returned unpaid post-deposit); bounced is terminal. */}
                {canActOnPayments && sale.kind !== 'credit_note' && (p.status === 'pending' || (p.status === 'cleared' && p.mode === 'cheque')) && (
                  <div className="flex items-center gap-1 print:hidden">
                    {p.status === 'pending' && (
                      <button
                        className="chip border border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                        onClick={async () => {
                          if (!confirm(`Mark ${p.mode} of ${inr(p.amount)} as cleared?`)) return
                          const r = await repo.clearChequePayment(sale.id, p.id, user!.id)
                          if (!r.ok) alert(r.error ?? 'Failed to clear payment.')
                        }}
                      >
                        <Check size={11} /> Mark cleared
                      </button>
                    )}
                    <button
                      className="chip border border-rose-200 text-rose-700 hover:bg-rose-50"
                      onClick={async () => {
                        const reason = prompt(`Reason for bounce on ${p.mode} ${inr(p.amount)}?`)
                        if (reason === null) return
                        const r = await repo.bouncePayment(sale.id, p.id, user!.id, reason)
                        if (!r.ok) alert(r.error ?? 'Failed to bounce payment.')
                      }}
                    >
                      <AlertTriangle size={11} /> Mark bounced
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Shipment tracker — website orders only. Drives the packed → shipped →
          delivered lifecycle and fires customer notifications via the same
          mock provider the invoice send uses. */}
      <ShipmentCard sale={sale} />

      {/* Notifications log — every WhatsApp / email send on this invoice. Hidden
          in print output. Provider integrations land in lib/notifications.ts. */}
      {(sale.notifications?.length ?? 0) > 0 && (
        <div className="mt-5 print:hidden">
          <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-2">Notifications sent</div>
          <div className="rounded-xl border border-ink-100 divide-y divide-ink-100">
            {sale.notifications!.map((n, idx) => (
              <div key={idx} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Chip className={n.channel === 'whatsapp' ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700'}>
                  {n.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}
                </Chip>
                <div className="text-xs text-ink-700">{n.recipient}</div>
                <div className="text-xs text-ink-500 ml-auto">{formatDateTime(n.sentAt)} · by {userName(db, n.byUserId)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Footer attribution + signature */}
      <div className="mt-6 grid sm:grid-cols-2 gap-6 pt-4 border-t border-ink-200 text-xs text-ink-600">
        <div>
          {ex && <div>Issued at: <strong>{ex.name}</strong>, {ex.city} · {formatDateRange(ex.startDate, ex.endDate)}</div>}
          {sale.websiteOrderId && <div>Website order: <strong><code className="text-[11px]">{sale.websiteOrderId}</code></strong></div>}
          {sale.recommenderUserId && <div>Recommender: <strong>{userName(db, sale.recommenderUserId)}</strong></div>}
          {sale.accountantUserId && <div>Billed by: <strong>{userName(db, sale.accountantUserId)}</strong></div>}
          {sale.status === 'edited' && (
            <div className="mt-2 text-amber-700"><ShieldCheck size={11} className="inline mr-1" />This bill was revised {sale.editLog.length} time{sale.editLog.length !== 1 ? 's' : ''}. See version history.</div>
          )}
        </div>
        <div className="text-right">
          <div className="border-t border-ink-300 inline-block w-48 pt-1 mt-10">Authorised signatory</div>
        </div>
      </div>

      {linkedCreditNotes.length > 0 && (
        <div className="mt-5 print:hidden">
          <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-2">Linked credit notes</div>
          <div className="rounded-xl border border-rose-200 divide-y divide-rose-100 bg-rose-50/40">
            {linkedCreditNotes.map((cn) => (
              <Link key={cn.id} to={`/bills/${cn.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-rose-50 transition">
                <div className="grid place-items-center bg-rose-100 text-rose-700 rounded-lg h-9 w-9 shrink-0"><Undo2 size={16} /></div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-ink-900">{cn.billNo}</div>
                  <div className="text-[11px] text-ink-500">{formatDate(cn.createdAt)} · {cn.lines.length} line{cn.lines.length !== 1 ? 's' : ''} returned · {cn.payments[0]?.mode?.toUpperCase()} refund</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold tabular-nums text-rose-700">– {inr(cn.grandTotal)}</div>
                  <div className="text-[10px] text-ink-400">Refund</div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 text-center text-[10px] text-ink-400 print:mt-12">
        Goods once sold cannot be returned without prior approval. Subject to Mumbai jurisdiction. · Generated {formatDateTime(new Date().toISOString())}
      </div>
    </div>
  )
}

function TotalRow({ label, value, bold, warn }: { label: string; value: React.ReactNode; bold?: boolean; warn?: boolean }) {
  return (
    <div className={`flex items-center justify-between py-0.5 ${bold ? 'text-base font-bold text-ink-900' : 'text-ink-700'} ${warn ? 'text-red-600' : ''}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}

// Version history — every edit captured by repo.editSale(), with before/after
// diff so the auditor can see exactly what changed and which recommender
// approved it. The data has always been captured; this is just the viewer.
function HistoryView({ sale }: { sale: Sale }) {
  const db = useDb()
  if (sale.editLog.length === 0) {
    return (
      <Card className="p-8 text-center">
        <History size={28} className="mx-auto text-ink-300" />
        <div className="font-semibold text-ink-700 mt-2">No edits yet</div>
        <div className="text-sm text-ink-500 mt-1">When this bill is edited, every change appears here with who, when, why, and the before/after diff.</div>
      </Card>
    )
  }
  return (
    <div className="space-y-3">
      <Card className="px-4 py-3 bg-ink-50 text-sm flex items-center gap-2">
        <History size={14} className="text-ink-500" />
        <span className="text-ink-700">{sale.editLog.length} edit{sale.editLog.length !== 1 ? 's' : ''} recorded — immutable audit trail, retained for compliance.</span>
      </Card>
      {/* Show the most recent edit first — most relevant for an auditor scanning. */}
      {[...sale.editLog].reverse().map((edit, idx) => {
        const before = (edit.before as { lines?: { id: string; title: string; unitPrice: number; discount: number; lineTotal: number }[]; grandTotal?: number; recommenderUserId?: string })
        const after = (edit.after as { lines?: { id: string; title: string; unitPrice: number; discount: number; lineTotal: number }[]; grandTotal?: number; recommenderUserId?: string })
        const recSwapped = before.recommenderUserId !== after.recommenderUserId && (before.recommenderUserId || after.recommenderUserId)
        return (
          <Card key={idx} className="p-4">
            <div className="flex items-start gap-2 mb-2 flex-wrap">
              <Chip className="bg-amber-100 text-amber-700">Edit #{sale.editLog.length - idx}</Chip>
              <div className="text-xs text-ink-600">{formatDateTime(edit.at)}</div>
              <div className="text-xs text-ink-600">by <strong>{userName(db, edit.byUserId)}</strong></div>
              <div className="text-xs text-ink-600">approved by <strong>{userName(db, edit.approvedByUserId)}</strong></div>
              {before.grandTotal !== after.grandTotal && (
                <div className="ml-auto text-xs"><span className="text-ink-500">Total: </span><span className="line-through text-ink-400">{inr(before.grandTotal ?? 0)}</span> → <strong className="text-ink-900">{inr(after.grandTotal ?? 0)}</strong></div>
              )}
            </div>
            <div className="rounded-xl bg-ink-50 px-3 py-2 text-sm mb-2"><strong className="text-ink-700">Reason:</strong> {edit.reason || <span className="italic text-ink-400">none recorded</span>}</div>
            {recSwapped && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-sm mb-2">
                <strong className="text-amber-800">Recommender swap:</strong>{' '}
                <span className="line-through text-ink-400">{userName(db, before.recommenderUserId)}</span> → <strong className="text-ink-900">{userName(db, after.recommenderUserId)}</strong>
              </div>
            )}
            <LineDiff before={before.lines ?? []} after={after.lines ?? []} />
          </Card>
        )
      })}
    </div>
  )
}

interface DiffLine { id: string; title: string; unitPrice: number; discount: number; lineTotal: number }
function LineDiff({ before, after }: { before: DiffLine[]; after: DiffLine[] }) {
  // Pair by line id so we show "what was line X before / after". Lines added
  // or removed (Slice extension when full editing lands) would show with one
  // side blank — defensive for the future.
  const ids = [...new Set([...before.map((l) => l.id), ...after.map((l) => l.id)])]
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-[10px] uppercase tracking-widest text-ink-400">
          <th className="py-1 px-2 text-left">Item</th>
          <th className="py-1 px-2 text-right">Rate (before → after)</th>
          <th className="py-1 px-2 text-right">Discount (before → after)</th>
          <th className="py-1 px-2 text-right">Line total (before → after)</th>
        </tr>
      </thead>
      <tbody>
        {ids.map((id) => {
          const b = before.find((l) => l.id === id)
          const a = after.find((l) => l.id === id)
          const same = b && a && b.unitPrice === a.unitPrice && b.discount === a.discount && b.lineTotal === a.lineTotal
          return (
            <tr key={id} className={`border-t border-ink-100 ${same ? '' : 'bg-amber-50/40'}`}>
              <td className="py-1 px-2">{(a ?? b)?.title ?? id}</td>
              <td className="py-1 px-2 text-right tabular-nums">
                {b ? inr(b.unitPrice) : '—'} → {a ? inr(a.unitPrice) : '—'}
              </td>
              <td className="py-1 px-2 text-right tabular-nums">
                {b ? inr(b.discount) : '—'} → {a ? inr(a.discount) : '—'}
              </td>
              <td className="py-1 px-2 text-right tabular-nums font-semibold">
                {b ? inr(b.lineTotal) : '—'} → {a ? inr(a.lineTotal) : '—'}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// Used by Bills tabs to link a row to its detail page.
export function billDetailPath(saleId: string) { return `/bills/${saleId}` }
// Re-export so importers can build links without circular routing imports.
export { Link as RouterLink }

// ============================================================================
// Return / Refund modal.
//
// Per-line returns: each line shows the originally-billed qty + how many have
// already been refunded (sum of linked credit notes). The operator picks
// returnable qty per line (defaults to fully-remaining for unique items, 0
// for SKU lines so the operator decides). Total refund computes live.
// Recommender approval code is mandatory — same gate as bill edits.
// ============================================================================
function ReturnBillModal({ sale, actor, onClose }: { sale: Sale; actor: ID; onClose: () => void }) {
  const db = useDb()
  const recs = db.users.filter((u) => u.role === 'recommender')
  // The acting user — looked up from the store so we can surface their own
  // approval code (and only theirs) when they pick themselves as approver.
  const actingUser = db.users.find((u) => u.id === actor)
  const alreadyReturned = useMemo(() => returnedQuantities(db, sale.id), [db, sale.id])
  // Default pick: full remaining for unique items (qty=1, all-or-nothing), 0 for SKU multi-qty
  // so the operator explicitly chooses how many to return.
  const [pickedQty, setPickedQty] = useState<Record<ID, number>>(() => {
    const m: Record<ID, number> = {}
    sale.lines.forEach((l) => {
      const remaining = l.qty - (alreadyReturned[l.refId] ?? 0)
      m[l.id] = (l.refKind !== 'sku' && remaining > 0) ? remaining : 0
    })
    return m
  })
  const [reason, setReason] = useState('')
  const [refundMode, setRefundMode] = useState<PaymentMode>(sale.payments[0]?.mode ?? 'cash')
  const [approverUserId, setApproverUserId] = useState(sale.recommenderUserId ?? recs[0]?.id ?? '')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')

  // Live refund preview — proportional per-line total like the repo would compute.
  const refundLines = useMemo(() => sale.lines
    .map((l) => ({ l, q: pickedQty[l.id] ?? 0 }))
    .filter(({ q }) => q > 0)
    .map(({ l, q }) => {
      const portion = q / l.qty
      const lineDiscount = Math.round(l.discount * portion)
      const lineTotal = Math.round((l.unitPrice * q) - lineDiscount)
      return { lineId: l.id, q, lineTotal, title: l.title }
    }), [sale.lines, pickedQty])
  const refundTotal = refundLines.reduce((s, x) => s + x.lineTotal, 0)
  const canSubmit = refundLines.length > 0 && reason.trim().length > 0 && code.length > 0 && approverUserId.length > 0

  const setQty = (lineId: ID, n: number) => setPickedQty((m) => ({ ...m, [lineId]: Math.max(0, n) }))

  const submit = async () => {
    const r = await repo.returnSaleLines({
      originalSaleId: sale.id,
      lines: refundLines.map((rl) => ({ saleLineId: rl.lineId, qty: rl.q })),
      reason: reason.trim(),
      approverUserId,
      approverCode: code,
      refundMode,
    }, actor)
    if (!r.ok) { setErr(r.error ?? 'Could not process return.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} wide title={`Return / Refund · ${sale.billNo}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-danger" disabled={!canSubmit} onClick={submit}><Undo2 size={14} /> Refund {refundTotal > 0 ? inr(refundTotal) : ''}</button>
    </>}>
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
        <ShieldCheck size={16} className="shrink-0" /> Returns require recommender approval. A linked Credit Note is created; the original invoice stays untouched. Inventory comes back to {sale.exhibitionId ? "this exhibition's" : 'Mumbai Main Store'} sellable stock.
      </div>

      <div className="space-y-2 mb-3">
        {sale.lines.map((l) => {
          const remaining = l.qty - (alreadyReturned[l.refId] ?? 0)
          const isUnique = l.refKind !== 'sku'
          const disabled = remaining === 0
          return (
            <div key={l.id} className={`rounded-xl border px-3 py-2 ${disabled ? 'border-ink-100 bg-ink-50 text-ink-400' : 'border-ink-200'}`}>
              <div className="flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-ink-900 truncate">{l.title}</div>
                  <div className="text-[11px] text-ink-500">{l.qty} × {inr(l.unitPrice)} = {inr(l.lineTotal)} · {alreadyReturned[l.refId] ? `${alreadyReturned[l.refId]} already returned · ` : ''}{remaining} remaining</div>
                </div>
                {isUnique ? (
                  <label className="flex items-center gap-2 shrink-0 text-xs">
                    <input type="checkbox" disabled={disabled} checked={(pickedQty[l.id] ?? 0) > 0} onChange={(e) => setQty(l.id, e.target.checked ? remaining : 0)} />
                    Return this item
                  </label>
                ) : (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[11px] text-ink-500">Return qty:</span>
                    <input
                      type="number" min={0} max={remaining}
                      disabled={disabled}
                      className="input w-20"
                      value={pickedQty[l.id] ?? 0}
                      onChange={(e) => setQty(l.id, Math.min(remaining, Number(e.target.value) || 0))}
                    />
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Refund mode">
          <select className="input" value={refundMode} onChange={(e) => setRefundMode(e.target.value as PaymentMode)}>
            {(['cash', 'upi', 'cheque', 'card', 'credit'] as PaymentMode[]).map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
          </select>
        </Field>
        <Field label="Refund amount" hint="Computed from selected lines. Edit only for manual adjustments.">
          <div className="input bg-ink-50 font-semibold text-ink-900 tabular-nums">{inr(refundTotal)}</div>
        </Field>
      </div>

      <Field label="Reason for return (required)">
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer felt the bead was too small" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Approving recommender">
          <select className="input" value={approverUserId} onChange={(e) => setApproverUserId(e.target.value)}>
            {recs.map((u) => <option key={u.id} value={u.id}>{userName(db, u.id)}</option>)}
          </select>
        </Field>
        <Field label="Secret approval code"><input type="password" className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="••••" /></Field>
      </div>
      {err && <div className="text-sm text-red-600 mt-2">{err}</div>}
      {/* Scoped secret-code hint — same rule as the bill-edit modal: surfaces
       *  the LOGGED-IN user's own code only when they're also the picked
       *  Approving Recommender. Other people's codes are never displayed. */}
      {approverUserId === actor && actingUser?.secretCode && (
        <p className="text-[11px] text-ink-400 mt-1">Your code: <code className="font-semibold text-ink-600">{actingUser.secretCode}</code></p>
      )}
    </Modal>
  )
}

// ============================================================================
// Receive payment — customer walks back in (could be at ANY POS surface) to
// settle a partial bill. Records a new payment on the existing invoice; cheques
// default to pending, everything else clears immediately. repo.recordPayment
// recomputes paidTotal + dueTotal, and the bill auto-closes ("Paid in full")
// when due hits zero. No recommender approval needed — this is collection,
// not amendment.
// ============================================================================
function ReceivePaymentModal({ sale, actor, onClose }: { sale: Sale; actor: ID; onClose: () => void }) {
  const [mode, setMode] = useState<PaymentMode>('cash')
  const [amount, setAmount] = useState<number>(sale.dueTotal)
  const [chequeNo, setChequeNo] = useState('')
  const [chequeDate, setChequeDate] = useState('')
  const [err, setErr] = useState('')

  const submit = async () => {
    setErr('')
    if (amount <= 0) { setErr('Amount must be greater than zero.'); return }
    if (amount > sale.dueTotal) { setErr(`Amount can't exceed the outstanding due (${inr(sale.dueTotal)}).`); return }
    const r = await repo.recordPayment(sale.id, {
      mode, amount,
      chequeNo: mode === 'cheque' ? (chequeNo || undefined) : undefined,
      chequeDate: mode === 'cheque' && chequeDate ? new Date(chequeDate).toISOString() : undefined,
    }, actor)
    if (!r.ok) { setErr(r.error ?? 'Could not record payment.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={`Receive payment · ${sale.billNo}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={amount <= 0} onClick={submit}><Wallet size={14} /> Record {amount > 0 ? inr(amount) : ''}</button>
    </>}>
      <div className="rounded-xl bg-ink-50 px-3 py-2 text-sm mb-3 flex items-center gap-3 flex-wrap">
        <div><span className="text-ink-500">Grand:</span> <strong className="text-ink-900">{inr(sale.grandTotal)}</strong></div>
        <div><span className="text-ink-500">Paid:</span> <strong className="text-emerald-700">{inr(sale.paidTotal)}</strong></div>
        <div><span className="text-ink-500">Due:</span> <strong className="text-rose-600">{inr(sale.dueTotal)}</strong></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Mode">
          <select className="input" value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
            {(['cash', 'upi', 'cheque', 'card'] as PaymentMode[]).map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
          </select>
        </Field>
        <Field label="Amount">
          <input type="number" className="input" value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} max={sale.dueTotal} />
        </Field>
      </div>
      {mode === 'cheque' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cheque no."><input className="input" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} placeholder="e.g. 004521" /></Field>
          <Field label="Cheque date"><input type="date" className="input" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} /></Field>
        </div>
      )}
      {mode === 'cheque' && (
        <div className="text-[11px] text-ink-400">Cheque enters as <strong>pending</strong>. Mark it cleared from the payment row above once it deposits.</div>
      )}
      {err && <div className="text-sm text-red-600 mt-2">{err}</div>}
    </Modal>
  )
}
