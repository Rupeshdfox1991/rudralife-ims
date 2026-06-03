import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Scale, AlertTriangle, ShieldCheck, Receipt, ArrowRight, Banknote, Loader2, Info, Pencil } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState, Tabs } from '@/components/ui'
import { inr, compactInr, formatDate, formatDateTime } from '@/lib/format'
import { userName, locationName, creditNotesReport, returnReason, saleCustomer, exhibitionLabel, locationDisplayName } from '@/lib/selectors'
import { ChannelTag } from '@/pages/POS'
import type { Database, Discrepancy, DiscrepancyType, ID, SaleChannel } from '@/lib/types'

const TYPE_META: Record<DiscrepancyType, string> = {
  missing: 'bg-red-100 text-red-700',
  broken: 'bg-rose-100 text-rose-700',
  damaged: 'bg-orange-100 text-orange-700',
}

export default function Reconciliation() {
  const db = useDb()
  const { user, can } = useAuth()
  const [tab, setTab] = useState<'open' | 'resolved' | 'refunds'>('open')
  const [approveTarget, setApproveTarget] = useState<Discrepancy | null>(null)
  const [editTarget, setEditTarget] = useState<Discrepancy | null>(null)

  // Founder / admin see EVERYTHING. Anyone else (exhibition recommender,
  // mala maker, store team) sees reports they're attached to — either as
  // reporter OR as the tagged responsible person. The responsible person
  // needs visibility to add context before founder review.
  const canManageAll = can('reconciliation.manage')
  const visibleDiscs = canManageAll
    ? db.discrepancies
    : db.discrepancies.filter((d) => d.reportedByUserId === user!.id || d.responsibleUserId === user!.id)
  const open = visibleDiscs.filter((d) => d.status === 'open')
  const resolved = visibleDiscs.filter((d) => d.status !== 'open')
  const refundCount = canManageAll ? db.sales.filter((s) => s.kind === 'credit_note').length : 0
  const list = tab === 'open' ? open : tab === 'resolved' ? resolved : []
  const lossValue = open.reduce((s, d) => { const b = db.beads.find((x) => x.id === d.beadId); return s + (b?.price ?? b?.costValue ?? 0) }, 0)

  return (
    <div>
      <PageHeader
        title="Reconciliation"
        subtitle={canManageAll
          ? "Missing, broken & damaged tracking with mandatory accountability and founder approval."
          : "Reports you raised — fix wording, update accountability, or expand the reason. Every edit is captured on the audit log alongside the original report."}
      />

      {/* Where issues originate — Reconciliation is the view + approve surface,
          not a reporting entry-point. Teams report from the contextual page
          where the bead actually lives (auto-scoped + photo gate). */}
      <Card className="p-3 mb-4 bg-sky-50 border-sky-100">
        <div className="flex items-start gap-2.5 text-sm">
          <Info size={16} className="text-sky-600 mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold text-sky-900">{canManageAll ? 'How issues land here' : 'About your reports'}</div>
            <div className="text-sky-800 mt-0.5">
              {canManageAll
                ? 'Every discrepancy below was reported from the field — at the exhibition (Exhibition → Reconciliation tab), at Mumbai (Mumbai Main Store → View Stock → "Report broken / missing"), or while receiving stock back (Transfer In → "Flag missing"). Approve the write-off from here once you\'ve reviewed the evidence.'
                : 'These are the reports you filed (at your exhibition, at Mumbai Main Store, or via Transfer In). You can clarify the reason or change the responsible person while the report is still open. Once the founder approves the write-off, the wording is locked.'}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-3 gap-3 mb-4">
        <Card className="p-3"><div className="text-xs text-ink-500">Open discrepancies</div><div className="text-2xl font-bold text-red-600">{open.length}</div></Card>
        <Card className="p-3"><div className="text-xs text-ink-500">Value at risk</div><div className="text-2xl font-bold text-ink-900">{inr(lossValue)}</div></Card>
        <Card className="p-3"><div className="text-xs text-ink-500">Resolved</div><div className="text-2xl font-bold text-emerald-600">{resolved.length}</div></Card>
      </div>

      <Tabs
        tabs={[
          { id: 'open', label: 'Open', count: open.length },
          { id: 'resolved', label: 'Resolved', count: resolved.length },
          ...(canManageAll ? [{ id: 'refunds' as const, label: 'Refunds', count: refundCount }] : []),
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'refunds' ? (
        <RefundsPanel db={db} />
      ) : list.length === 0 ? (
        <Card><EmptyState icon={<Scale size={22} />} title={tab === 'open' ? 'All reconciled' : 'Nothing resolved yet'} /></Card>
      ) : (
        <div className="space-y-2">
          {list.map((d) => {
            const b = db.beads.find((x) => x.id === d.beadId)
            return (
              <Card key={d.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={16} className="text-amber-500" />
                    <code className="font-semibold">{b?.barcode ?? d.beadId}</code>
                    <Chip className={TYPE_META[d.type]}>{d.type}</Chip>
                    {d.status !== 'open' && <Chip className="bg-emerald-100 text-emerald-700">{d.status}</Chip>}
                  </div>
                  <div className="flex items-center gap-2">
                    {d.status === 'open' && (can('reconciliation.manage') || d.reportedByUserId === user!.id || d.responsibleUserId === user!.id) && (
                      <button className="btn-ghost text-sm" onClick={() => setEditTarget(d)} title="Edit reason or responsible person — every edit is captured on the audit log."><Pencil size={14} /> Edit</button>
                    )}
                    {d.status === 'open' && can('reconciliation.approve') && (
                      <button className="btn-ghost text-sm" onClick={() => setApproveTarget(d)}><ShieldCheck size={14} /> Founder approve write-off</button>
                    )}
                  </div>
                </div>
                <div className="text-sm text-ink-600 mt-1.5">{d.reason}</div>
                <div className="text-xs text-ink-400 mt-1">
                  Reported by {userName(db, d.reportedByUserId)} · responsible {userName(db, d.responsibleUserId)} · {formatDateTime(d.createdAt)}
                </div>
                {d.status !== 'open' && d.resolutionNote && (
                  <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                    <div className="font-semibold mb-0.5 flex items-center gap-1"><ShieldCheck size={12} /> Founder write-off note</div>
                    <div className="text-emerald-800">{d.resolutionNote}</div>
                    {d.approvedByUserId && d.resolvedAt && (
                      <div className="text-emerald-600 mt-1 text-[11px]">— {userName(db, d.approvedByUserId)} · {formatDateTime(d.resolvedAt)}</div>
                    )}
                  </div>
                )}
                {/* Location chip — disambiguates "Pune Spiritual Expo · 22 May – 5 Jun 2026"
                    from "Mumbai Main Store" from "Delhi Retail Store" so the founder
                    knows where to follow up at a glance. */}
                <div className="mt-1.5">
                  <Chip className="bg-ink-100 text-ink-700">
                    📍 {locationDisplayName(db, d.locationId ?? b?.locationId)}
                  </Chip>
                </div>
                {d.imageUrls && d.imageUrls.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {d.imageUrls.map((src, i) => (
                      <a key={i} href={src} target="_blank" rel="noreferrer" className="block">
                        <img src={src} alt={`evidence ${i + 1}`} className="h-20 w-20 object-cover rounded-lg border border-ink-200 hover:ring-2 hover:ring-ink-900 transition" />
                      </a>
                    ))}
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {approveTarget && (
        <ApproveWriteOffModal
          discrepancy={approveTarget}
          actor={user!.id}
          onClose={() => setApproveTarget(null)}
        />
      )}
      {editTarget && (
        <EditDiscrepancyModal
          discrepancy={editTarget}
          actor={user!.id}
          onClose={() => setEditTarget(null)}
        />
      )}
    </div>
  )
}

// ============================================================================
// Edit an OPEN discrepancy — clerical fixes (typo, wrong responsible person,
// expand the reason). Gated by reconciliation.manage. Original text + every
// edit captured on the audit log; the on-card text just shows the latest.
// Approval locks the reason — closed discrepancies are not editable.
// ============================================================================
function EditDiscrepancyModal({ discrepancy, actor, onClose }: { discrepancy: Discrepancy; actor: ID; onClose: () => void }) {
  const db = useDb()
  const bead = db.beads.find((b) => b.id === discrepancy.beadId)
  const [reason, setReason] = useState(discrepancy.reason)
  const [responsibleUserId, setResponsibleUserId] = useState<ID | ''>(discrepancy.responsibleUserId ?? '')
  const [editReason, setEditReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const changedReason = reason !== discrepancy.reason
  const changedResponsible = (responsibleUserId || null) !== (discrepancy.responsibleUserId ?? null)
  const dirty = changedReason || changedResponsible

  const submit = async () => {
    if (!dirty) { setErr('Nothing changed.'); return }
    if (!editReason.trim()) { setErr('Edit reason is required.'); return }
    setBusy(true); setErr('')
    const patch: { reason?: string; responsibleUserId?: ID | null } = {}
    if (changedReason) patch.reason = reason.trim()
    if (changedResponsible) patch.responsibleUserId = responsibleUserId || null
    const r = await repo.updateDiscrepancy(discrepancy.id, patch, editReason.trim(), actor)
    setBusy(false)
    if (!r.ok) { setErr(r.error ?? 'Failed to update.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} title="Edit discrepancy">
      <div className="rounded-xl border border-ink-100 bg-ink-50 p-3 text-sm">
        <div className="flex items-center gap-2"><AlertTriangle size={14} className="text-amber-500" /><code className="font-semibold">{bead?.barcode ?? discrepancy.beadId}</code><Chip className={TYPE_META[discrepancy.type]}>{discrepancy.type}</Chip></div>
        <div className="text-xs text-ink-500 mt-1">Reported by {userName(db, discrepancy.reportedByUserId)} · {formatDateTime(discrepancy.createdAt)}</div>
      </div>
      <Field label="Reason">
        <textarea className="input min-h-[80px]" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Field label="Responsible person">
        <select className="input" value={responsibleUserId} onChange={(e) => setResponsibleUserId(e.target.value as ID)}>
          <option value="">—</option>
          {db.users.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </Field>
      <Field label="Why are you editing? *">
        <input className="input" value={editReason} onChange={(e) => { setEditReason(e.target.value); setErr('') }} placeholder="e.g. typo in original, clarified after speaking to Saumil, corrected accountable person" />
      </Field>
      <p className="text-[11px] text-ink-500 -mt-2">Every edit (with this reason + a before / after diff) is recorded on the audit log. The original report is preserved there too.</p>
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm px-3 py-2">{err}</div>}
      <div className="flex justify-end gap-2 mt-2">
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary" onClick={submit} disabled={busy || !dirty || !editReason.trim()}>
          {busy ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : <><Pencil size={14} /> Save changes</>}
        </button>
      </div>
    </Modal>
  )
}

// ============================================================================
// Founder approve write-off — mandatory note captured at the moment of
// approval explains why this loss is being absorbed. Same compliance tier as
// bill edits (reason + recommender code). The note rides through to the
// AuditLog `discrepancy.approve` row and onto the resolved card so the trail
// stays visible without digging into Audit.
// ============================================================================
function ApproveWriteOffModal({ discrepancy, actor, onClose }: { discrepancy: Discrepancy; actor: ID; onClose: () => void }) {
  const db = useDb()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const bead = db.beads.find((b) => b.id === discrepancy.beadId)
  const value = bead?.price ?? bead?.costValue ?? 0

  const submit = async () => {
    if (!note.trim()) { setErr('Write-off note is required.'); return }
    setBusy(true); setErr('')
    const r = await repo.approveDiscrepancy(discrepancy.id, actor, note.trim())
    setBusy(false)
    if (!r.ok) { setErr(r.error ?? 'Failed to approve.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} title="Approve write-off">
      <div className="rounded-xl border border-ink-100 bg-ink-50 p-3 text-sm space-y-1">
        <div className="flex items-center gap-2"><AlertTriangle size={14} className="text-amber-500" /><code className="font-semibold">{bead?.barcode ?? discrepancy.beadId}</code><Chip className={TYPE_META[discrepancy.type]}>{discrepancy.type}</Chip></div>
        <div className="text-xs text-ink-600"><strong>Reported reason:</strong> {discrepancy.reason}</div>
        <div className="text-xs text-ink-500">Reported by {userName(db, discrepancy.reportedByUserId)} · {formatDateTime(discrepancy.createdAt)}</div>
        {value > 0 && <div className="text-xs text-rose-700">Loss value: {inr(value)}</div>}
      </div>
      <Field label="Founder write-off note *">
        <textarea
          className="input min-h-[88px]"
          rows={3}
          placeholder="Why is this loss being written off? (e.g. confirmed by Sneha during packing, insurance claim filed, Q3 inventory adjustment, etc.)"
          value={note}
          onChange={(e) => { setNote(e.target.value); setErr('') }}
          autoFocus
        />
      </Field>
      <p className="text-[11px] text-ink-500 -mt-2">This note is recorded on the discrepancy and the audit log. It can't be edited after approval.</p>
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm px-3 py-2">{err}</div>}
      <div className="flex justify-end gap-2 mt-2">
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary" onClick={submit} disabled={busy || !note.trim()}>
          {busy ? <><Loader2 size={14} className="animate-spin" /> Approving…</> : <><ShieldCheck size={14} /> Approve write-off</>}
        </button>
      </div>
    </Modal>
  )
}

// ============================================================================
// Refunds — every Credit Note (kind === 'credit_note') across the business,
// filterable by date range, exhibition, and channel. Builds founder visibility
// over refund pressure that was previously only inspectable per-bill or via
// the Audit log. Each row links back to its original invoice.
// ============================================================================
function RefundsPanel({ db }: { db: Database }) {
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exhibitionId, setExhibitionId] = useState<string>('')
  const [channel, setChannel] = useState<SaleChannel | ''>('')

  const report = useMemo(() => creditNotesReport(db, {
    from: from || undefined,
    to: to || undefined,
    exhibitionId: exhibitionId || undefined,
    channel: channel || undefined,
  }), [db, from, to, exhibitionId, channel])

  const preset = (days: number) => {
    const d = new Date()
    d.setDate(d.getDate() - days)
    setFrom(d.toISOString().slice(0, 10))
    setTo(today)
  }
  const rangeLabel = from || to ? `${from ? formatDate(from) : 'start'} → ${to ? formatDate(to) : 'today'}` : 'All time'
  const hasFilters = !!(from || to || exhibitionId || channel)

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">From</span>
            <input type="date" className="input" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">To</span>
            <input type="date" className="input" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Exhibition</span>
            <select className="input" value={exhibitionId} onChange={(e) => setExhibitionId(e.target.value)}>
              <option value="">All exhibitions</option>
              {db.exhibitions.map((e) => <option key={e.id} value={e.id}>{exhibitionLabel(e)}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Channel</span>
            <select className="input" value={channel} onChange={(e) => setChannel(e.target.value as SaleChannel | '')}>
              <option value="">All channels</option>
              <option value="walk_in">Walk-in</option>
              <option value="website">Website</option>
              <option value="exhibition">Exhibition</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(7)}>Last 7 days</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(30)}>Last 30 days</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(90)}>Last 90 days</button>
            {hasFilters && (
              <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(''); setTo(''); setExhibitionId(''); setChannel('') }}>
                Clear filters
              </button>
            )}
          </div>
        </div>
        <div className="text-xs text-ink-400">Showing refunds for <strong className="text-ink-600">{rangeLabel}</strong>.</div>
      </Card>

      {/* Summary */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <SummaryTile label="Credit notes" value={report.count} icon={<Receipt size={14} />} />
        <SummaryTile label="Total refunded" value={inr(report.totalRefunded)} icon={<Banknote size={14} />} tone="rose" />
        <SummaryTile label="Top source" value={report.byExhibition[0]?.name ?? '—'} sub={report.byExhibition[0] ? `${compactInr(report.byExhibition[0].total)} · ${report.byExhibition[0].count} CN` : undefined} />
        <SummaryTile label="Top channel" value={report.byChannel[0] ? channelLabel(report.byChannel[0].channel) : '—'} sub={report.byChannel[0] ? `${compactInr(report.byChannel[0].total)} · ${report.byChannel[0].count} CN` : undefined} />
      </Card>

      {/* By-exhibition breakdown */}
      {report.byExhibition.length > 1 && (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm">By source</div>
          <div className="divide-y divide-ink-100">
            {report.byExhibition.map((row, idx) => (
              <div key={idx} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="font-medium text-ink-800">{row.name}</span>
                <span className="ml-auto flex items-center gap-2 tabular-nums">
                  <Chip className="bg-ink-100 text-ink-600">{row.count} CN</Chip>
                  <span className="font-semibold text-rose-600">{inr(row.total)}</span>
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* List */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm">
          Credit notes ({report.notes.length})
        </div>
        {report.notes.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-ink-400">
            No credit notes in this range — refunds will show here as soon as the POS team issues one.
          </div>
        ) : (
          <div className="divide-y divide-ink-100">
            {report.notes.map((cn) => <RefundRow key={cn.id} db={db} cn={cn} />)}
          </div>
        )}
      </Card>
    </div>
  )
}

function RefundRow({ db, cn }: { db: Database; cn: ReturnType<typeof creditNotesReport>['notes'][number] }) {
  const original = cn.relatedSaleId ? db.sales.find((s) => s.id === cn.relatedSaleId) : undefined
  const customer = saleCustomer(db, cn)
  const exhibition = cn.exhibitionId ? db.exhibitions.find((e) => e.id === cn.exhibitionId) : undefined
  const refund = cn.payments[0]
  const reason = returnReason(db, cn.id)

  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Link to={`/bills/${cn.id}`} className="font-semibold text-rose-700 hover:underline">
            <code className="text-sm">{cn.billNo}</code>
          </Link>
          <Chip className="bg-rose-100 text-rose-700">Credit Note</Chip>
          <ChannelTag channel={cn.channel} />
          {exhibition && <Chip className="bg-emerald-50 text-emerald-700">{exhibition.name}</Chip>}
        </div>
        <div className="text-right">
          <div className="text-base font-bold text-rose-600 tabular-nums">– {inr(cn.grandTotal)}</div>
          <div className="text-[11px] text-ink-400 tabular-nums">{formatDateTime(cn.createdAt)}</div>
        </div>
      </div>
      <div className="mt-1.5 text-sm text-ink-600 flex items-center gap-1.5 flex-wrap">
        {original && (
          <>
            <span className="text-ink-400">Against</span>
            <Link to={`/bills/${original.id}`} className="font-medium text-brand-700 hover:underline">
              <code className="text-xs">{original.billNo}</code>
            </Link>
            <ArrowRight size={12} className="text-ink-300" />
          </>
        )}
        <span>{customer?.name ?? '—'}</span>
        {refund && (
          <Chip className="bg-ink-100 text-ink-600 capitalize">{refund.mode}</Chip>
        )}
        <span className="text-ink-400 ml-auto">By {userName(db, cn.accountantUserId)}{cn.recommenderUserId ? ` · approved by ${userName(db, cn.recommenderUserId)}` : ''}</span>
      </div>
      {reason && <div className="mt-1.5 text-xs text-ink-500 italic">"{reason}"</div>}
    </div>
  )
}

function SummaryTile({ label, value, sub, icon, tone }: { label: string; value: React.ReactNode; sub?: string; icon?: React.ReactNode; tone?: 'rose' }) {
  return (
    <div className="rounded-xl bg-ink-50 p-3">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-ink-500">
        {icon}<span>{label}</span>
      </div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${tone === 'rose' ? 'text-rose-600' : 'text-ink-900'}`}>{value}</div>
      {sub && <div className="text-[10px] text-ink-400 mt-0.5">{sub}</div>}
    </div>
  )
}

function channelLabel(c: SaleChannel): string {
  return c === 'walk_in' ? 'Walk-in' : c === 'website' ? 'Website' : 'Exhibition'
}

