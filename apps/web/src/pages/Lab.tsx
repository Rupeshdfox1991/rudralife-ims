import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FlaskConical, ScanLine, Building2, AlertTriangle, Tag, Camera, Upload, X, Lock, Combine, Gem, Crown } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState } from '@/components/ui'
import { ConvertGradeModal, CONVERTIBLE_STATES } from '@/components/ConvertGrade'
import { PRIORITY_META, priorityRank, lotStateMeta } from '@/lib/stateMachine'
import { locationName, userName, livePrice, isIndividuallyPriced, vendorLabelOf } from '@/lib/selectors'
import { beadMatches, findBeadByScan } from '@/lib/search'
import { inr, formatDate } from '@/lib/format'
import type { Lot, CertificateParams, LabBatch, Bead } from '@/lib/types'

export default function Lab() {
  const db = useDb()
  const { user, can } = useAuth()
  const [active, setActive] = useState<Lot | null>(null)
  const [detailBatch, setDetailBatch] = useState<LabBatch | null>(null)
  const [convertBead, setConvertBead] = useState<Bead | null>(null)
  const [convScan, setConvScan] = useState('')
  const [convErr, setConvErr] = useState('')
  // Repack station — scan a packed bead, type a reason, restamp packedAt.
  // Mandatory reason matches the client's compliance tier (same as Bill Edit).
  const [repackScan, setRepackScan] = useState('')
  const [repackHit, setRepackHit] = useState<Bead | null>(null)
  const [repackReason, setRepackReason] = useState('')
  const [repackErr, setRepackErr] = useState('')
  const [repackOk, setRepackOk] = useState('')

  const findToConvert = () => {
    if (!convScan.trim()) return
    const convertibles = db.beads.filter((b) => CONVERTIBLE_STATES.includes(b.state))
    // Exact barcode wins (scanner emits the full code), otherwise fall back to a
    // full-haystack match — barcode, mukhi, grade, SKU title all qualify.
    const hit = findBeadByScan(convertibles, convScan) ?? convertibles.find((b) => beadMatches(db, b, convScan))
    if (!hit) { setConvErr(`No convertible bead matches “${convScan}”.`); return }
    setConvErr(''); setConvScan(''); setConvertBead(hit)
  }

  const findToRepack = () => {
    if (!repackScan.trim()) { return }
    // Any certified bead can be repacked — except those that have left the building
    // (sold / archived / broken) since the physical bead isn't here to re-pack.
    const repackables = db.beads.filter((b) => !['sold', 'archived', 'broken'].includes(b.state))
    const hit = findBeadByScan(repackables, repackScan) ?? repackables.find((b) => beadMatches(db, b, repackScan))
    if (!hit) { setRepackErr(`No re-packable bead matches “${repackScan}”.`); setRepackHit(null); return }
    setRepackErr(''); setRepackHit(hit)
  }
  const submitRepack = async () => {
    if (!repackHit) return
    const r = await repo.repackBead(repackHit.id, repackReason, user!.id)
    if (!r.ok) { setRepackErr(r.error ?? 'Repack failed.'); return }
    setRepackOk(`${repackHit.barcode} re-packed · "${repackReason.trim()}"`)
    setRepackHit(null); setRepackScan(''); setRepackReason(''); setRepackErr('')
    setTimeout(() => setRepackOk(''), 4000)
  }

  const lab = db.locations.find((l) => l.type === 'lab')
  const queue = db.lots.filter((l) => l.locationId === lab?.id && l.quantity > 0 && (l.state === 'sent_to_lab' || l.state === 'partially_certified'))
  const certifiedToDate = db.certificates.length
  const highCount = queue.filter((l) => l.testPriority === 'high').length
  // Lots whose source store is a founder vault (e.g. Store T) — handle with care
  // because the founder personally pulled this stock out for testing, often 14M+
  // high-value goods. Orthogonal to priority: a medium-priority vault request can
  // still deserve careful, founder-aware handling.
  const vaultLocationIds = new Set(db.locations.filter((l) => l.isHighValueVault).map((l) => l.id))
  const vaultLotCount = queue.filter((l) => !!l.sentFromLocationId && vaultLocationIds.has(l.sentFromLocationId)).length
  // Beads rejected by RRTL during testing — listed with their lot & vendor.
  const rrtlRejected = db.lots
    .filter((l) => l.state === 'rejected' && l.rejectStage === 'rrtl')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const rejectedTotal = rrtlRejected.reduce((s, l) => s + l.quantity, 0)

  // Group the RRTL queue into claimable lab batches (one per incoming request). Founder batches first.
  const batchGroups = useMemo(() => {
    return db.labBatches
      .map((b) => {
        const lots = db.lots.filter((l) => l.labBatchId === b.id)
        const pending = lots.filter((l) => ['sent_to_lab', 'partially_certified'].includes(l.state) && l.quantity > 0).sort((a, c) => priorityRank(a.testPriority) - priorityRank(c.testPriority))
        const generated = lots.reduce((s, l) => s + db.beads.filter((bd) => bd.lotId === l.id).length, 0)
        const rejected = lots.filter((l) => l.state === 'rejected' && l.rejectStage === 'rrtl').reduce((s, l) => s + l.quantity, 0)
        // A batch is "from the Founder Vault" when any of its lots was sent from a
        // location flagged isHighValueVault. The founder personally raises these.
        const fromVault = lots.some((l) => !!l.sentFromLocationId && vaultLocationIds.has(l.sentFromLocationId))
        return { b, pending, pendingQty: pending.reduce((s, l) => s + l.quantity, 0), generated, rejected, fromVault }
      })
      .filter((g) => g.pending.length > 0 || g.generated > 0 || g.rejected > 0)
      // Sort: founder-priority (role-based) first, then founder-vault sources
      // (location-based), then numeric code order. Each tier sorts above the
      // next so the lab team sees what the founder is waiting on immediately.
      .sort((a, c) =>
        (a.b.founderPriority ? 0 : 1) - (c.b.founderPriority ? 0 : 1)
        || (a.b.source.includes('founder') ? 0 : 1) - (c.b.source.includes('founder') ? 0 : 1)
        || a.b.code.localeCompare(c.b.code))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.labBatches, db.lots, db.beads])

  const activeCount = batchGroups.filter((g) => g.pending.length > 0).length

  return (
    <div>
      <PageHeader
        title="RRTL Certification Lab"
        actions={<div className="flex items-center gap-2">
          {highCount > 0 && <Chip className="bg-red-100 text-red-700"><AlertTriangle size={12} /> {highCount} high priority</Chip>}
          {vaultLotCount > 0 && (
            <span title="From a Founder Vault — founder personally raised this; treat with care regardless of priority.">
              <Chip className="bg-amber-100 text-amber-800"><Gem size={12} /> {vaultLotCount} from Founder Vault</Chip>
            </span>
          )}
          <Chip className="bg-indigo-100 text-indigo-700">{certifiedToDate} certified to date</Chip>
          <Link to="/combinations" className="btn-ghost"><Combine size={15} /> Create product</Link>
        </div>}
      />

      {/* Grade conversion + Repack stations — RRTL's two scan-driven jobs that don't
          need a Lot context. Convert re-grades a certified bead; Repack restamps its
          pack date (damaged pouch, cert reprint, store-transfer relabel, etc.). */}
      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Card className="p-4 border-brand-100 bg-brand-50/40">
          <div className="font-semibold text-ink-900 flex items-center gap-1.5 mb-1"><ScanLine size={15} /> Convert grade</div>
          <div className="text-xs text-ink-500 mb-2">Scan a certified bead to re-grade it (e.g. Regular → Large). Same barcode kept; price comes from the new grade's master.</div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input className="input pl-9" placeholder="Scan / type a bead barcode…" value={convScan} onChange={(e) => setConvScan(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); findToConvert() } }} />
            </div>
            <button className="btn-primary" onClick={findToConvert}>Find &amp; convert</button>
          </div>
          {convErr && <div className="text-xs text-red-600 mt-1.5">{convErr}</div>}
        </Card>

        <Card className="p-4 border-rose-100 bg-rose-50/40">
          <div className="font-semibold text-ink-900 flex items-center gap-1.5 mb-1"><ScanLine size={15} /> Repack station</div>
          <div className="text-xs text-ink-500 mb-2">Scan a packed bead that needs new packaging — damaged pouch, cert card reprint, store-transfer relabel, customer-return restock. Reason is mandatory and logged in the audit trail.</div>
          {!repackHit ? (
            <div className="flex gap-2">
              <div className="relative flex-1">
                <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input className="input pl-9" placeholder="Scan / type a bead barcode…" value={repackScan} onChange={(e) => setRepackScan(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); findToRepack() } }} />
              </div>
              <button className="btn-primary" onClick={findToRepack}>Find</button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="rounded-lg bg-white border border-rose-200 p-2 text-sm flex items-center gap-2">
                <code className="font-semibold text-ink-800">{repackHit.barcode}</code>
                <span className="text-xs text-ink-500">{repackHit.mukhi}M · {repackHit.sizeTier}</span>
                <span className="ml-auto text-[11px] text-ink-400">Last packed {repackHit.packedAt ? formatDate(repackHit.packedAt) : '—'}</span>
                <button className="text-ink-400 hover:text-ink-700" onClick={() => { setRepackHit(null); setRepackScan('') }}><X size={14} /></button>
              </div>
              <input className="input" placeholder="Reason (required) — e.g. damaged pouch, cert reprint…" value={repackReason} onChange={(e) => setRepackReason(e.target.value)} />
              <div className="flex gap-2 justify-end">
                <button className="btn-ghost text-sm" onClick={() => { setRepackHit(null); setRepackScan(''); setRepackReason('') }}>Cancel</button>
                <button className="btn-primary text-sm" disabled={!repackReason.trim()} onClick={submitRepack}>Repack &amp; log</button>
              </div>
            </div>
          )}
          {repackErr && <div className="text-xs text-red-600 mt-1.5">{repackErr}</div>}
          {repackOk && <div className="text-xs text-emerald-700 mt-1.5">{repackOk}</div>}
        </Card>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm font-semibold text-ink-900">Lab batches</span>
        <Chip className="bg-ink-100 text-ink-600">{activeCount} with work pending</Chip>
        <span className="text-xs text-ink-400">Signed in as {userName(db, user!.id)}</span>
      </div>

      {batchGroups.length === 0 ? (
        <Card><EmptyState icon={<FlaskConical size={22} />} title="No lab batches" hint="Work sent to RRTL (testing requests + inspection-accepted) arrives here as claimable batches." /></Card>
      ) : (
        <div className="space-y-4">
          {batchGroups.map(({ b, pending, pendingQty, generated, rejected, fromVault }) => {
            const mine = b.claimedByUserId === user?.id
            const claimedByOther = !!b.claimedByUserId && !mine
            return (
              <Card key={b.id} className={`p-4 ${b.founderPriority ? 'border-l-4 border-l-rose-500' : fromVault ? 'border-l-4 border-l-amber-400' : ''}`}>
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <code className="font-semibold text-ink-900">{b.code}</code>
                  <Chip className="bg-ink-100 text-ink-600 flex items-center gap-1"><Building2 size={12} /> {b.source}</Chip>
                  {b.founderPriority && (
                    <span title="Founder personally raised this testing request — address immediately.">
                      <Chip className="bg-rose-100 text-rose-800 font-semibold flex items-center gap-1"><Crown size={12} /> Founder priority</Chip>
                    </span>
                  )}
                  {fromVault && (
                    <span title="Source is the Founder Vault — high-value stock, handle with care.">
                      <Chip className="bg-amber-100 text-amber-800 flex items-center gap-1"><Gem size={12} /> Founder Vault</Chip>
                    </span>
                  )}
                  {pending.length > 0 && <Chip className="bg-purple-100 text-purple-700">{pendingQty} pending</Chip>}
                  <button className="text-xs text-brand-600 hover:underline" onClick={() => setDetailBatch(b)}>Details</button>
                  <div className="ml-auto flex items-center gap-2">
                    <span className="text-xs text-ink-500">{generated} generated · {rejected} returned</span>
                    {b.claimedByUserId
                      ? <Chip className={mine ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}><Lock size={11} /> {mine ? 'Claimed by you' : `Claimed by ${userName(db, b.claimedByUserId)}`}</Chip>
                      : <Chip className="bg-ink-100 text-ink-500">Unclaimed</Chip>}
                  </div>
                </div>

                {pending.length === 0 ? (
                  <p className="text-sm text-ink-400 italic">All beads in this batch have been processed.</p>
                ) : !b.claimedByUserId ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ink-50 px-3 py-3">
                    <span className="text-sm text-ink-500">{pending.length} lot{pending.length !== 1 ? 's' : ''} · {pendingQty} beads waiting. Claim this batch to start testing.</span>
                    <button className="btn-primary" onClick={() => repo.claimBatch(b.id, user!.id)}><Lock size={15} /> Claim batch</button>
                  </div>
                ) : claimedByOther ? (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-3 py-3 flex items-center justify-between gap-2">
                    <span>Locked — <strong>{userName(db, b.claimedByUserId)}</strong> is working this batch.</span>
                    {can('users.manage') && <button className="underline text-xs" onClick={() => repo.releaseBatch(b.id, user!.id)}>Release (admin)</button>}
                  </div>
                ) : (
                  <>
                    <div className="flex justify-end mb-2"><button className="btn-ghost text-xs" onClick={() => repo.releaseBatch(b.id, user!.id)}>Release batch</button></div>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {pending.map((lot) => {
                        const vendor = db.vendors.find((v) => v.id === lot.vendorId)
                        const pr = lot.testPriority ? PRIORITY_META[lot.testPriority] : null
                        const lotFromVault = !!lot.sentFromLocationId && vaultLocationIds.has(lot.sentFromLocationId)
                        return (
                          <Card key={lot.id} className={`p-4 ${lotFromVault ? 'border-l-4 border-l-amber-400' : lot.testPriority === 'high' ? 'border-red-200' : ''}`}>
                            <div className="flex items-center justify-between mb-1 flex-wrap gap-1">
                              <span className="font-semibold text-ink-900">{lot.mukhi} Mukhi</span>
                              <div className="flex items-center gap-1">
                                {lotFromVault && (
                                  <span title="From Founder Vault — high-value source store.">
                                    <Chip className="bg-amber-100 text-amber-800 flex items-center gap-1"><Gem size={11} /> Vault</Chip>
                                  </span>
                                )}
                                {pr && <Chip className={pr.chip}>{pr.label} priority</Chip>}
                              </div>
                            </div>
                            <div className="text-xs text-ink-500 flex items-center gap-1.5"><Tag size={11} /> {vendorLabelOf(vendor, can('costs.view'))}</div>
                            <div className="text-xs text-ink-400 mt-0.5">
                              {lot.testRequestId && <code className="text-purple-600 font-semibold mr-1">{db.testingRequests.find((r) => r.id === lot.testRequestId)?.code}</code>}
                              <code>{lot.lotCode}</code>
                            </div>
                            <div className="text-sm text-ink-600 mt-2">{lot.quantity} pcs awaiting certification</div>
                            <div className="flex gap-2 mt-3">
                              <button className="btn-primary flex-1" onClick={() => setActive(lot)}><FlaskConical size={15} /> Test & Certify</button>
                              <button className="btn-ghost shrink-0" title="Cancel the request — return this stock to the source store as NT" onClick={() => { if (confirm(`Cancel this request and return ${lot.quantity}× ${lot.mukhi} Mukhi to ${locationName(db, lot.sentFromLocationId)} as NT?`)) repo.rejectRequestLot(lot.id, user!.id) }}>Cancel request</button>
                            </div>
                          </Card>
                        )
                      })}
                    </div>
                  </>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {rrtlRejected.length > 0 && (
        <Card className="overflow-hidden mt-6">
          <div className="px-4 py-3 border-b border-ink-100 flex items-center gap-2">
            <AlertTriangle size={15} className="text-red-600" />
            <span className="font-semibold text-ink-900">RRTL rejected — failed testing</span>
            <Chip className="bg-red-100 text-red-700">{rejectedTotal} beads · {rrtlRejected.length} lots</Chip>
          </div>
          <div className="divide-y divide-ink-100">
            <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <div className="col-span-3">Mukhi</div>
              <div className="col-span-4">Vendor</div>
              <div className="col-span-2">Lot</div>
              <div className="col-span-2">Tested</div>
              <div className="col-span-1 text-right">Qty</div>
            </div>
            {rrtlRejected.map((l) => {
              const vendor = db.vendors.find((v) => v.id === l.vendorId)
              return (
                <div key={l.id} className="grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 items-center text-sm">
                  <div className="sm:col-span-3 font-semibold text-ink-900">{l.mukhi} Mukhi</div>
                  <div className="sm:col-span-4 text-ink-600 text-xs">{vendorLabelOf(vendor, can('costs.view'))}</div>
                  <div className="sm:col-span-2 text-xs text-ink-400"><code>{l.lotCode}</code></div>
                  <div className="sm:col-span-2 text-xs text-ink-500 tabular-nums">{l.rejectedAt ? formatDate(l.rejectedAt) : '—'}</div>
                  <div className="sm:col-span-1 text-right tabular-nums font-semibold text-red-600">{l.quantity}</div>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {active && <CertifyModal lot={active} actor={user!.id} onClose={() => setActive(null)} />}
      {detailBatch && <BatchDetailModal batch={detailBatch} onClose={() => setDetailBatch(null)} />}
      {convertBead && <ConvertGradeModal bead={convertBead} actor={user!.id} onClose={() => setConvertBead(null)} />}
    </div>
  )
}

function BatchDetailModal({ batch, onClose }: { batch: LabBatch; onClose: () => void }) {
  const db = useDb()
  const { can } = useAuth()
  const lots = db.lots.filter((l) => l.labBatchId === batch.id)
  const pending = lots.filter((l) => ['sent_to_lab', 'partially_certified'].includes(l.state) && l.quantity > 0)
  const rejected = lots.filter((l) => l.state === 'rejected' && l.rejectStage === 'rrtl')
  const beads = db.beads.filter((bd) => lots.some((l) => l.id === bd.lotId))
  const pendingQty = pending.reduce((s, l) => s + l.quantity, 0)
  const rejectedQty = rejected.reduce((s, l) => s + l.quantity, 0)
  const total = pendingQty + beads.length + rejectedQty

  return (
    <Modal open onClose={onClose} wide title={`Batch ${batch.code}`} footer={<button className="btn-primary" onClick={onClose}>Close</button>}>
      {/* Header details */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4 text-sm">
        <Info label="Source" value={batch.source} />
        <Info label="Claimed by" value={batch.claimedByUserId ? userName(db, batch.claimedByUserId) : 'Unclaimed'} />
        <Info label="Created" value={new Date(batch.createdAt).toLocaleDateString()} />
        <Info label="Total beads" value={String(total)} />
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        <Chip className="bg-purple-100 text-purple-700">{pendingQty} pending</Chip>
        <Chip className="bg-emerald-100 text-emerald-700">{beads.length} generated</Chip>
        <Chip className="bg-red-100 text-red-700">{rejectedQty} returned</Chip>
      </div>

      {/* Pending lots */}
      <div className="label">Lots in this batch</div>
      <div className="rounded-xl border border-ink-100 divide-y divide-ink-100 mb-4">
        {lots.length === 0 ? <div className="px-3 py-3 text-sm text-ink-400">No lots.</div> : lots.map((l) => {
          const vendor = db.vendors.find((v) => v.id === l.vendorId)
          const meta = lotStateMeta(l.state)
          return (
            <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="font-semibold text-ink-800">{l.mukhi} Mukhi</span>
              <Chip className={meta.chip}>{meta.label}</Chip>
              <span className="text-xs text-ink-500">{vendorLabelOf(vendor, can('costs.view'))}</span>
              <span className="text-[11px] text-ink-400">{l.testRequestId && <code className="text-purple-600 mr-1">{db.testingRequests.find((r) => r.id === l.testRequestId)?.code}</code>}<code>{l.lotCode}</code></span>
              <span className="ml-auto tabular-nums text-ink-600">{l.quantity} pcs</span>
            </div>
          )
        })}
      </div>

      {/* Generated products */}
      {beads.length > 0 && (
        <>
          <div className="label">Generated products ({beads.length})</div>
          <div className="rounded-xl border border-ink-100 divide-y divide-ink-100 mb-4 max-h-56 overflow-auto">
            {beads.map((bd) => {
              const c = db.certificates.find((x) => x.id === bd.certificateId)
              const pendingPrice = isIndividuallyPriced(db, bd) && !bd.price
              return (
                <div key={bd.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <code className="text-xs font-semibold text-ink-800">{bd.barcode}</code>
                  <span className="text-ink-600">{bd.mukhi} Mukhi · {bd.sizeTier}</span>
                  <span className="text-xs text-ink-400">tested by {userName(db, c?.issuedByUserId)}{c?.testedAt ? ` · ${formatDate(c.testedAt)}` : ''}</span>
                  <span className="ml-auto tabular-nums font-medium">{pendingPrice ? <span className="text-amber-600">price pending</span> : inr(livePrice(db, bd))}</span>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Returns */}
      {rejected.length > 0 && (
        <>
          <div className="label">Rejected — product returns</div>
          <div className="rounded-xl border border-ink-100 divide-y divide-ink-100">
            {rejected.map((l) => {
              const vendor = db.vendors.find((v) => v.id === l.vendorId)
              return (
                <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <span className="font-semibold text-ink-800">{l.mukhi} Mukhi</span>
                  <span className="text-xs text-ink-500">{vendorLabelOf(vendor, can('costs.view'))}</span>
                  <span className="text-xs text-ink-400">rejected by {userName(db, l.rejectedByUserId)}{l.rejectedAt ? ` · ${formatDate(l.rejectedAt)}` : ''}</span>
                  <span className="ml-auto tabular-nums text-red-600">{l.quantity} pcs</span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </Modal>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><div className="text-xs text-ink-400">{label}</div><div className="text-ink-800 font-medium">{value}</div></div>
}

// Test ONE bead at a time: fill its fields, then Accept (generate product) or Reject (product return).
// Each decision decrements the lot's remaining (untested) count at RRTL.
function CertifyModal({ lot, actor, onClose }: { lot: Lot; actor: string; onClose: () => void }) {
  const db = useDb()
  const storeT = db.locations.find((l) => l.type === 'founder_store')
  const storeS = db.locations.find((l) => l.type === 'warehouse')
  const grades = [...db.sizeGrades].filter((g) => g.active).sort((a, b) => a.order - b.order)
  const skuFor = (grade: string) => db.skus.find((s) => s.mukhi === lot.mukhi && s.sizeTier === grade)

  const initialGrade = grades.find((g) => g.name === 'Regular')?.name ?? grades[0]?.name ?? 'Regular'
  const [sizeTier, setSizeTier] = useState<string>(initialGrade)
  const [productName, setProductName] = useState(`${lot.mukhi} Mukhi ${initialGrade}`)
  const [dest, setDest] = useState('') // '' = default Mumbai Main Store
  const [params, setParams] = useState<CertificateParams>({ weightGrams: 4, origin: 'Nepal', authentication: 'Elaeocarpus Ganitrus Roxb', shape: 'Round', compartment: '', specifications: '', faces: lot.mukhi })
  const [realImages, setRealImages] = useState<string[]>([])
  const [xrayImages, setXrayImages] = useState<string[]>([])
  const [result, setResult] = useState<{ kind: 'accept' | 'reject'; productName?: string; price?: number; barcode?: string } | null>(null)

  // Price comes only from the Price Master (SKU for this Mukhi × grade) — never entered at RRTL.
  const matchedSku = skuFor(sizeTier)
  const masterPrice = matchedSku?.basePrice ?? 0
  const live = db.lots.find((l) => l.id === lot.id)
  const remaining = live && ['sent_to_lab', 'partially_certified'].includes(live.state) ? live.quantity : 0

  const set = (patch: Partial<CertificateParams>) => setParams((p) => ({ ...p, ...patch }))
  const onGrade = (name: string) => {
    setSizeTier(name)
    setProductName(`${lot.mukhi} Mukhi ${name}`)
  }
  const gradeCode = db.sizeGrades.find((g) => g.name === sizeTier)?.code ?? sizeTier

  // Each action processes ONE bead, shows a confirmation, then the user closes and re-opens for the next.
  const acceptOne = async () => {
    if (!matchedSku) return
    const beads = await repo.certifyBeads(lot.id, 1, { sizeTier, params: { ...params, productName }, skuId: matchedSku.id, realImageUrls: realImages, xrayImageUrls: xrayImages }, actor, dest || undefined)
    setResult({ kind: 'accept', productName, price: matchedSku.individuallyPriced ? undefined : masterPrice, barcode: beads[0]?.barcode })
  }
  const rejectOne = async () => {
    const r = await repo.rejectBeadsAtLab(lot.id, 1, actor)
    if (r.ok) setResult({ kind: 'reject' })
  }

  return (
    <Modal
      open onClose={onClose} wide title={`Test ${lot.mukhi} Mukhi · ${lot.lotCode}`}
      footer={result ? <button className="btn-primary" onClick={onClose}>Close</button> : <>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-danger" onClick={rejectOne}>Reject this bead</button>
        <button className="btn-primary" disabled={!matchedSku} title={matchedSku ? '' : 'No price set for this grade — add it in Catalog'} onClick={acceptOne}>Accept &amp; generate</button>
      </>}
    >
      {result ? (
        <div className="text-center py-6">
          {result.kind === 'accept' ? (
            <>
              <div className="text-emerald-500 text-4xl mb-1">✓</div>
              <div className="text-lg font-semibold text-ink-900">Certificate generated</div>
              <div className="text-sm text-ink-500 mt-0.5">Saleable product created — certificate & barcode issued.</div>
              <div className="mt-4 inline-block text-left rounded-xl border border-ink-200 bg-white px-4 py-2.5">
                <div className="text-sm font-semibold text-ink-800">{result.productName}</div>
                <code className="text-xs text-ink-500">{result.barcode}</code>
              </div>
            </>
          ) : (
            <>
              <div className="text-red-500 text-4xl mb-1">✗</div>
              <div className="text-lg font-semibold text-ink-900">Bead rejected</div>
              <div className="text-sm text-ink-500 mt-0.5">Product return logged against this lot &amp; vendor.</div>
            </>
          )}
          <div className="text-xs text-ink-400 mt-5">{remaining} pcs left in this lot. Click <strong>Test &amp; Certify</strong> on the lot to test the next bead.</div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <Chip className="bg-purple-100 text-purple-700">Testing 1 bead</Chip>
            <span className="text-xs text-ink-500">{remaining} pcs remaining at RRTL</span>
          </div>
          <p className="text-sm text-ink-500 mb-2">Fill this bead's details, then <strong>Accept &amp; generate</strong> or <strong>Reject</strong>. Tested by <strong>{userName(db, actor)}</strong>. The window closes after each action.</p>
          {/* Saleable product — pricing is handled centrally (master / super admin), not shown here */}
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Size grade" hint="From the Size Grade master"><select className="input" value={sizeTier} onChange={(e) => onGrade(e.target.value)}>{grades.map((g) => <option key={g.id} value={g.name}>{g.name} ({g.code})</option>)}</select></Field>
            <Field label="Product name"><input className="input" value={productName} onChange={(e) => setProductName(e.target.value)} /></Field>
            <Field label="Barcode preview"><input className="input bg-ink-50 font-mono text-ink-500" value={`RUD${lot.mukhi}M${gradeCode}…`} disabled /></Field>
          </div>
          {!matchedSku && <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2">No product defined for <strong>{lot.mukhi} Mukhi · {sizeTier}</strong>. Add it in <strong>Catalog → Products</strong> before generating. (You can still Reject.)</div>}

          {/* Certificate details — these are the exact fields printed on the RRTL card */}
          <div className="label mt-1">Certificate details (printed on the RRTL card)</div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Authentication"><input className="input" value={params.authentication} onChange={(e) => set({ authentication: e.target.value })} placeholder="Elaeocarpus Ganitrus Roxb" /></Field>
            <Field label="Origin"><input className="input" value={params.origin} onChange={(e) => set({ origin: e.target.value })} placeholder="Nepal" /></Field>
            <Field label="Shape"><input className="input" value={params.shape} onChange={(e) => set({ shape: e.target.value })} placeholder="Three Lobes" /></Field>
            <Field label="Weight (g)"><input type="number" step="0.01" className="input" value={params.weightGrams} onChange={(e) => set({ weightGrams: Number(e.target.value) })} /></Field>
            <Field label="Compartments"><input className="input" value={params.compartment} onChange={(e) => set({ compartment: e.target.value })} placeholder="21" /></Field>
            <Field label="Specification"><input className="input" value={params.specifications} onChange={(e) => set({ specifications: e.target.value })} placeholder="D: 37.9 mm X: 7" /></Field>
          </div>
          <Field label="Transfer tested product to" hint="Default: Mumbai Main Store, or route back to the requesting store.">
            <select className="input" value={dest} onChange={(e) => setDest(e.target.value)}>
              <option value="">Mumbai Main Store (default)</option>
              {storeT && <option value={storeT.id}>{storeT.name}</option>}
              {storeS && <option value={storeS.id}>{storeS.name}</option>}
            </select>
          </Field>
          <div className="label mt-1">Images</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <ImageUpload label="Bead actual image" icon={<Camera size={18} />} urls={realImages} onChange={setRealImages} />
            <ImageUpload label="X-ray image" icon={<ScanLine size={18} />} urls={xrayImages} onChange={setXrayImages} />
          </div>
        </>
      )}
    </Modal>
  )
}

function ImageUpload({ label, icon, urls, onChange }: { label: string; icon: React.ReactNode; urls: string[]; onChange: (u: string[]) => void }) {
  const onFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    Promise.all(Array.from(files).map((f) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f) }))).then((u) => onChange([...urls, ...u]))
  }
  return (
    <div>
      <div className="text-xs font-medium text-ink-500 mb-1">{label}</div>
      <label className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-ink-200 p-3 text-sm text-ink-400 cursor-pointer hover:border-brand-300 hover:text-brand-600">
        {icon}
        <span>{urls.length ? `${urls.length} uploaded — add more` : 'Click to upload'}</span>
        <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
      </label>
      {urls.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {urls.map((u, i) => (
            <div key={i} className="relative">
              <img src={u} alt="" className="size-12 rounded-lg object-cover border border-ink-200" />
              <button type="button" className="absolute -top-1.5 -right-1.5 bg-white rounded-full border border-ink-200 text-ink-500 hover:text-red-600 grid place-items-center size-5" onClick={() => onChange(urls.filter((_, idx) => idx !== i))}><X size={11} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
