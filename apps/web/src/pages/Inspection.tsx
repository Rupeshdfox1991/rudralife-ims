import { useMemo, useState } from 'react'
import { ClipboardCheck, CheckCircle2, Undo2, Building2, UserCheck, ChevronRight, FlaskConical, BadgeCheck, Send, Package, MapPin, FileText } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState, Tabs } from '@/components/ui'
import { locationName, userName, inspectionRequestSummary, vendorLabelOf, type InspectionRequestSummary } from '@/lib/selectors'
import { formatDate, formatDateTime } from '@/lib/format'
import type { Lot, InspectionRequest, Database } from '@/lib/types'

const CHECKLIST = ['Surface intact (no cracks)', 'Mukhi lines clear & countable', 'No insect damage', 'Size consistent with grade', 'Colour & texture natural']

export default function Inspection() {
  const db = useDb()
  const { user, can } = useAuth()
  const [tab, setTab] = useState<'queue' | 'done'>('queue')
  const [active, setActive] = useState<Lot | null>(null)
  const [detailRequest, setDetailRequest] = useState<InspectionRequest | null>(null)
  const canViewDetail = can('inspection.manage') || can('reports.executive')

  // Compute the per-request summary using the shared selector so the chip math
  // matches the report tile + the detail view (single source of truth).
  const summaries = useMemo(
    () => db.inspectionRequests
      .map((req) => inspectionRequestSummary(db, req))
      .sort((a, b) => b.request.createdAt.localeCompare(a.request.createdAt)),
    [db.inspectionRequests, db.lots, db.beads, db.users, db.locations],
  )

  const queueGroups = summaries.filter((g) => !g.done)
  const doneGroups = summaries.filter((g) => g.done)
  const list = tab === 'queue' ? queueGroups : doneGroups

  return (
    <div>
      <PageHeader
        title="Visual Inspection"
        subtitle="Inspected beads will go to RRTL and rejected beads will be returned to respective vendor."
        actions={<Chip className="bg-ink-100 text-ink-600"><UserCheck size={13} /> Signed in as {user?.name}</Chip>}
      />
      <Tabs tabs={[{ id: 'queue', label: 'To inspect', count: queueGroups.length }, { id: 'done', label: 'Completed', count: doneGroups.length }]} active={tab} onChange={(t) => setTab(t as 'queue' | 'done')} />

      {list.length === 0 ? (
        <Card><EmptyState icon={<ClipboardCheck size={22} />} title={tab === 'queue' ? 'Nothing to inspect' : 'No completed requests'} hint={tab === 'queue' ? 'Store T / Store S send beads for inspection from the Inventory → NT view.' : undefined} /></Card>
      ) : (
        <div className="space-y-4">
          {list.map((s) => {
            const { request: req, bayLots, awaitingTransferLots, pending, awaitingTransferCount, acceptedCount, vendorReturnedCount, certifiedCount, done } = s
            return (
              <Card key={req.id} className="p-4">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <code className="font-semibold text-ink-900">{req.code}</code>
                  <Chip className="bg-ink-100 text-ink-600 flex items-center gap-1"><Building2 size={12} /> {locationName(db, req.sourceLocationId)}</Chip>
                  <div className="ml-auto flex items-center gap-2 text-xs">
                    <Chip className="bg-emerald-100 text-emerald-700">{acceptedCount} accepted → RRTL</Chip>
                    <Chip className="bg-orange-100 text-orange-700">{vendorReturnedCount} vendor return</Chip>
                    {certifiedCount > 0 && <Chip className="bg-violet-100 text-violet-700">{certifiedCount} certified</Chip>}
                    {awaitingTransferCount > 0 && <Chip className="bg-sky-100 text-sky-700">{awaitingTransferCount} awaiting transfer</Chip>}
                    <Chip className={done ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}>{done ? 'Done ✓' : `${pending} pending`}</Chip>
                    {canViewDetail && (
                      <button onClick={() => setDetailRequest(req)} className="inline-flex items-center gap-1 text-brand-700 hover:underline font-medium">
                        Details <ChevronRight size={12} />
                      </button>
                    )}
                  </div>
                </div>

                {bayLots.length === 0 && awaitingTransferLots.length === 0 ? (
                  <p className="text-sm text-ink-400 italic">All beads in this request have been inspected.{canViewDetail && ' Open Details for the full timeline.'}</p>
                ) : (
                  <div className="space-y-3">
                    {bayLots.length > 0 && (
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {bayLots.map((lot) => {
                          const vendor = db.vendors.find((v) => v.id === lot.vendorId)
                          return (
                            <div key={lot.id} className="rounded-xl border border-ink-100 p-3">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-ink-800">{lot.mukhi} Mukhi</span>
                                <Chip className="bg-amber-100 text-amber-700 font-mono">NT</Chip>
                              </div>
                              <div className="text-[11px] text-ink-400 mt-0.5">{vendorLabelOf(vendor, can('costs.view'))} · <code>{lot.lotCode}</code></div>
                              <div className="text-sm text-ink-600 mt-1">{lot.quantity} pcs available to inspect</div>
                              {lot.inspectedByUserId && <div className="text-[11px] text-ink-400 mt-0.5">Last by {userName(db, lot.inspectedByUserId)}</div>}
                              <button className="btn-primary w-full mt-2 text-sm" onClick={() => setActive(lot)}><ClipboardCheck size={14} /> Inspect</button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                    {awaitingTransferLots.length > 0 && (
                      <div>
                        <div className="text-[11px] uppercase tracking-wide text-ink-500 mb-1.5">Awaiting transfer to inspection bay</div>
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {awaitingTransferLots.map((lot) => {
                            const vendor = db.vendors.find((v) => v.id === lot.vendorId)
                            return (
                              <div key={lot.id} className="rounded-xl border border-sky-200 bg-sky-50/40 p-3">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-ink-800">{lot.mukhi} Mukhi</span>
                                  <Chip className="bg-sky-100 text-sky-700 font-mono">NT · at {locationName(db, lot.locationId)}</Chip>
                                </div>
                                <div className="text-[11px] text-ink-400 mt-0.5">{vendorLabelOf(vendor, can('costs.view'))} · <code>{lot.lotCode}</code></div>
                                <div className="text-sm text-ink-600 mt-1">{lot.quantity} pcs — dispatch to the bay before inspection can start.</div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {req.notes && <p className="text-xs text-ink-400 italic mt-2">{req.notes}</p>}
              </Card>
            )
          })}
        </div>
      )}

      {active && <InspectModal lot={active} actor={user!.id} onClose={() => setActive(null)} />}
      {detailRequest && <InspectionDetailModal request={detailRequest} onClose={() => setDetailRequest(null)} />}
    </div>
  )
}

// ============================================================================
// Detail modal — full per-request reconciliation. Available to founder, admin,
// and any inspection.manage role so the team that runs the bay can audit
// historic activity end-to-end.
// ============================================================================
function InspectionDetailModal({ request, onClose }: { request: InspectionRequest; onClose: () => void }) {
  const db = useDb()
  const s = useMemo(() => inspectionRequestSummary(db, request), [db, request])

  // Build the session timeline from audit log entries. The session route emits
  // `lot.inspect_session` with `{accepted, rejected}` meta per session, so this
  // gives the per-event history without any extra writes.
  const sessions = useMemo(() => {
    return db.audit
      .filter((a) => a.action === 'lot.inspect_session' && a.entityKind === 'lot')
      .map((a) => {
        const lot = db.lots.find((l) => l.id === a.entityId)
        // Match sessions to this request via the bay lot's id OR the bay lot's
        // sourceLotId (since the bay lot's parent is the same as the splits'
        // sourceLotId — they share lineage).
        if (!lot) return null
        if (lot.inspectionRequestId !== request.id) return null
        return { audit: a, lot }
      })
      .filter(Boolean) as { audit: typeof db.audit[number]; lot: Lot }[]
  }, [db.audit, db.lots, request.id])

  return (
    <Modal open wide title={`${request.code} · inspection detail`} onClose={onClose}
      footer={<button className="btn-ghost" onClick={onClose}>Close</button>}
    >
      <div className="space-y-4 text-sm">
        {/* Header — request meta */}
        <Card className="p-3 bg-ink-50">
          <div className="grid sm:grid-cols-2 gap-2 text-xs">
            <KV k="Source store" v={<span className="inline-flex items-center gap-1"><Building2 size={12} className="text-ink-400" /> {locationName(db, request.sourceLocationId)}</span>} />
            <KV k="Requested" v={<>{formatDateTime(request.createdAt)} <span className="text-ink-400">· by {userName(db, request.requestedByUserId)}</span></>} />
            <KV k="Inspectors" v={s.inspectors.length ? s.inspectors.map((u) => u.name).join(', ') : <span className="text-ink-400">Not yet inspected</span>} />
            <KV k="Status" v={s.done ? <Chip className="bg-emerald-100 text-emerald-700">Done · {s.totalIntake} pcs processed</Chip> : <Chip className="bg-amber-100 text-amber-700">{s.pending} of {s.totalIntake} pending</Chip>} />
          </div>
          {request.notes && <div className="mt-2 text-xs text-ink-500 italic">"{request.notes}"</div>}
        </Card>

        {/* Outcome stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <StatTile label="Intake" value={s.totalIntake} hint="Total pieces brought into the bay" />
          <StatTile label="Accepted → RRTL" value={s.acceptedCount} tone="emerald" />
          <StatTile label="Vendor return" value={s.vendorReturnedCount} tone="orange" />
          <StatTile label="Certified by RRTL" value={s.certifiedCount} tone="violet" hint={s.rrtlRejectedCount > 0 ? `${s.rrtlRejectedCount} rejected at RRTL` : undefined} />
        </div>

        {/* Per-lot lineage */}
        <Card className="p-3">
          <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-500 mb-2">Lineage</div>
          {s.bayLots.length === 0 && s.acceptedLots.length === 0 && s.vendorReturnLots.length === 0 ? (
            <div className="text-xs text-ink-400 italic">No lots linked to this request.</div>
          ) : (
            <div className="space-y-2">
              {s.bayLots.map((lot) => <LineageRow key={lot.id} db={db} lot={lot} kind="bay" />)}
              {s.acceptedLots.map((lot) => <LineageRow key={lot.id} db={db} lot={lot} kind="accepted" summary={s} />)}
              {s.vendorReturnLots.map((lot) => <LineageRow key={lot.id} db={db} lot={lot} kind="rejected" />)}
            </div>
          )}
        </Card>

        {/* Session timeline */}
        <Card className="p-3">
          <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-500 mb-2">Session timeline</div>
          {sessions.length === 0 ? (
            <div className="text-xs text-ink-400 italic">No sessions yet — log entries appear here as each inspection session is recorded.</div>
          ) : (
            <ol className="space-y-2">
              {sessions
                .sort((a, b) => a.audit.createdAt.localeCompare(b.audit.createdAt))
                .map(({ audit, lot }, idx) => {
                  const meta = audit.meta as { accepted?: number; rejected?: number } | undefined
                  return (
                    <li key={audit.id} className="flex items-start gap-2 text-xs">
                      <span className="grid place-items-center h-6 w-6 rounded-full bg-brand-100 text-brand-700 font-semibold text-[11px] shrink-0">{idx + 1}</span>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-ink-800">
                          {meta?.accepted ?? 0} accepted, {meta?.rejected ?? 0} rejected
                          <span className="text-ink-500 font-normal"> · {lot.mukhi} Mukhi · <code className="text-[10px]">{lot.lotCode}</code></span>
                        </div>
                        <div className="text-[11px] text-ink-400 mt-0.5">{formatDateTime(audit.createdAt)} · {userName(db, audit.actorUserId)}</div>
                      </div>
                    </li>
                  )
                })}
            </ol>
          )}
        </Card>
      </div>
    </Modal>
  )
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-ink-400">{k}</div>
      <div className="text-ink-800">{v}</div>
    </div>
  )
}

function StatTile({ label, value, tone, hint }: { label: string; value: React.ReactNode; tone?: 'emerald' | 'orange' | 'violet'; hint?: string }) {
  const TONE = tone === 'emerald' ? 'text-emerald-700' : tone === 'orange' ? 'text-orange-700' : tone === 'violet' ? 'text-violet-700' : 'text-ink-900'
  return (
    <div className="rounded-xl bg-ink-50 p-3">
      <div className={`text-xl font-bold tabular-nums ${TONE}`}>{value}</div>
      <div className="text-[11px] text-ink-500">{label}</div>
      {hint && <div className="text-[10px] text-ink-400 mt-0.5">{hint}</div>}
    </div>
  )
}

function LineageRow({ db, lot, kind, summary }: { db: Database; lot: Lot; kind: 'bay' | 'accepted' | 'rejected'; summary?: InspectionRequestSummary }) {
  const { can } = useAuth()
  const canSeeVendor = can('costs.view')
  const vendor = db.vendors.find((v) => v.id === lot.vendorId)
  const inspector = lot.inspectedByUserId ? db.users.find((u) => u.id === lot.inspectedByUserId) : null
  // For accepted lots, surface the children (RRTL outputs).
  const children = kind === 'accepted'
    ? db.lots.filter((l) => l.sourceLotId === lot.id)
    : []
  const minted = kind === 'accepted'
    ? db.beads.filter((b) => b.lotId === lot.id || children.some((c) => c.id === b.lotId))
    : []
  const tint = kind === 'bay' ? 'bg-amber-50 border-amber-100' : kind === 'accepted' ? 'bg-emerald-50 border-emerald-100' : 'bg-orange-50 border-orange-100'
  const icon = kind === 'bay' ? <ClipboardCheck size={13} className="text-amber-600" /> : kind === 'accepted' ? <FlaskConical size={13} className="text-emerald-600" /> : <Undo2 size={13} className="text-orange-600" />
  const label = kind === 'bay' ? `${lot.quantity} pcs pending` : kind === 'accepted' ? `${lot.initialQuantity || 0} pcs → RRTL` : `${lot.initialQuantity || 0} pcs vendor return`
  return (
    <div className={`rounded-lg border ${tint} p-2.5`}>
      <div className="flex items-center gap-2 flex-wrap text-xs">
        {icon}
        <code className="font-semibold text-ink-900">{lot.lotCode}</code>
        <span className="text-ink-700">{lot.mukhi} Mukhi · {label}</span>
        {vendor && <Chip className="bg-white text-ink-600">{vendorLabelOf(vendor, canSeeVendor)}</Chip>}
        {inspector && <span className="text-ink-500">by {inspector.name}</span>}
      </div>
      {kind === 'accepted' && (children.length > 0 || minted.length > 0) && (
        <div className="mt-2 pl-5 border-l-2 border-emerald-200 space-y-1 text-[11px] text-ink-600">
          {summary?.certifiedCount && minted.length > 0 ? (
            <div className="flex items-center gap-1.5"><BadgeCheck size={11} className="text-violet-600" /> <strong>{minted.length}</strong> bead{minted.length === 1 ? '' : 's'} certified — <code>{minted.slice(0, 3).map((b) => b.barcode).join(', ')}{minted.length > 3 ? ', …' : ''}</code></div>
          ) : null}
          {children.filter((c) => c.state === 'rejected' && c.rejectStage === 'rrtl').map((c) => (
            <div key={c.id} className="flex items-center gap-1.5"><Undo2 size={11} className="text-rose-600" /> <code>{c.lotCode}</code> · {c.initialQuantity} pcs rejected by RRTL</div>
          ))}
          {children.filter((c) => c.state === 'consumed' && c.rejectStage !== 'rrtl').map((c) => (
            <div key={c.id} className="flex items-center gap-1.5"><Package size={11} className="text-ink-400" /> <code>{c.lotCode}</code> · consumed</div>
          ))}
        </div>
      )}
    </div>
  )
}

function InspectModal({ lot, actor, onClose }: { lot: Lot; actor: string; onClose: () => void }) {
  const [accepted, setAccepted] = useState(lot.quantity)
  const [rejected, setRejected] = useState(0)
  const [notes, setNotes] = useState('')
  const [checks, setChecks] = useState<string[]>([])
  const [err, setErr] = useState('')
  const processed = accepted + rejected
  const remaining = lot.quantity - processed
  const valid = processed > 0 && processed <= lot.quantity

  const submit = async () => {
    const r = await repo.inspectSession(lot.id, { accepted, rejected, checklist: checks, notes: notes || undefined }, actor)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Could not record inspection.')
  }

  return (
    <Modal
      open onClose={onClose} title={`Inspect ${lot.mukhi} Mukhi · ${lot.lotCode}`}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!valid} onClick={submit}>Record inspection</button>
      </>}
    >
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 mb-3">{err}</div>}
      <div className="text-sm text-ink-500 mb-3">{lot.quantity} pcs available. Inspect any amount now — the rest stays pending for later.</div>

      <div className="label">Inspection checklist</div>
      <div className="space-y-1.5 mb-4">
        {CHECKLIST.map((c) => (
          <label key={c} className="flex items-center gap-2 text-sm text-ink-700">
            <input type="checkbox" checked={checks.includes(c)} onChange={(e) => setChecks((arr) => e.target.checked ? [...arr, c] : arr.filter((x) => x !== c))} />
            {c}
          </label>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Accepted → RRTL"><div className="flex items-center gap-1.5"><CheckCircle2 size={16} className="text-emerald-500" /><input type="number" min={0} max={lot.quantity} className="input" value={accepted} onChange={(e) => setAccepted(Number(e.target.value))} /></div></Field>
        <Field label="Rejected → vendor return"><div className="flex items-center gap-1.5"><Undo2 size={16} className="text-orange-500" /><input type="number" min={0} max={lot.quantity} className="input" value={rejected} onChange={(e) => setRejected(Number(e.target.value))} /></div></Field>
      </div>
      <div className={`text-xs mb-3 ${valid ? 'text-ink-500' : 'text-red-600'}`}>
        {processed > lot.quantity
          ? `Accepted + rejected (${processed}) exceeds the ${lot.quantity} available.`
          : processed === 0
            ? 'Enter an accepted and/or rejected quantity.'
            : `This session: ${accepted} accepted, ${rejected} vendor return · ${remaining} will stay pending.`}
      </div>
      <Field label="Notes"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Rejection reasons, observations…" /></Field>
      <p className="text-xs text-ink-400">Accepted beads move to the RRTL queue; rejected beads are marked as a vendor return. This session is tagged to you.</p>
    </Modal>
  )
}
