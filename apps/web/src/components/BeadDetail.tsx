import { useState } from 'react'
import { MapPin, User as UserIcon, ShieldCheck, ArrowRightLeft, Workflow, FileText, Replace, Printer } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { Modal, Chip, Tabs, Field, Avatar } from './ui'
import { BarcodeImg, QrImg } from './Barcode'
import { ConvertGradeModal, printBeadSticker, CONVERTIBLE_STATES } from './ConvertGrade'
import { beadStateMeta, nextBeadStates, BEAD_STATE_META } from '@/lib/stateMachine'
import { beadTimeline, locationName, userName, livePrice, isIndividuallyPriced, vendorLabelOf, resolvedCustodianId } from '@/lib/selectors'
import { PUBLIC_BASE_URL } from '@/config'
import { inr, formatDateTime, cn } from '@/lib/format'
import type { Bead, BeadState, ID } from '@/lib/types'
import { generateCertificatePdf, generateCertificateCard } from '@/lib/cert'

export function BeadDetail({ beadId, onClose }: { beadId: ID; onClose: () => void }) {
  const db = useDb()
  const { user, can } = useAuth()
  const [tab, setTab] = useState<'overview' | 'certificate' | 'timeline' | 'actions'>('overview')
  const [priceDraft, setPriceDraft] = useState<string | null>(null)
  const bead = db.beads.find((b) => b.id === beadId)
  if (!bead) return null
  const cert = db.certificates.find((c) => c.id === bead.certificateId)
  const sku = db.skus.find((s) => s.id === bead.skuId)
  const vendor = db.vendors.find((v) => v.id === bead.vendorId)
  const meta = beadStateMeta(bead.state)
  const timeline = beadTimeline(db, bead.id)
  const combo = db.combinations.find((c) => c.id === bead.combinationId)

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`${bead.mukhi} Mukhi · ${bead.sizeTier}`}
    >
      <div className="flex flex-col sm:flex-row gap-4 items-start mb-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <code className="text-sm font-semibold text-ink-900">{bead.barcode}</code>
            <Chip className={meta.chip}>{meta.label}</Chip>
            {bead.highValue && <Chip className="bg-brand-100 text-brand-700">High value</Chip>}
            {combo && <Chip className="bg-violet-100 text-violet-700">In {combo.code}</Chip>}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
            <Info icon={<MapPin size={14} />} label="Location" value={locationName(db, bead.locationId)} />
            <Info icon={<UserIcon size={14} />} label="Custodian" value={userName(db, resolvedCustodianId(db, bead))} />
            <Info icon={<FileText size={14} />} label="SKU" value={sku?.sku ?? '—'} />
            <Info icon={<ShieldCheck size={14} />} label="Certificate" value={cert?.certNo ?? '—'} />
          </div>
          <div className="mt-3 flex items-baseline gap-3 flex-wrap">
            <div>
              <span className="text-xs text-ink-400">Price</span>
              <div className="text-lg font-bold">{isIndividuallyPriced(db, bead) && !bead.price ? <span className="text-amber-600 text-base">Pending</span> : inr(livePrice(db, bead))}</div>
            </div>
            {/* Per-bead acquisition cost is intentionally hidden on the bead
              * detail surface — margin analysis lives on the cost-of-goods
              * reports. The value still flows into `bead.costValue` (used by
              * inventory valuation + margin selectors); it just isn't shown
              * here to keep the operator-facing card focused on identity. */}
            {isIndividuallyPriced(db, bead) && (
              <div>
                <span className="text-xs text-ink-400">Specification</span>
                <div className="text-sm text-ink-600">{cert?.params.specifications || '—'}</div>
              </div>
            )}
            {isIndividuallyPriced(db, bead) && can('product.manage') && (
              priceDraft === null
                ? <button className="btn-ghost text-xs self-end" onClick={() => setPriceDraft(String(bead.price ?? ''))}>{bead.price ? 'Update price' : 'Set price'}</button>
                : <span className="flex items-end gap-1.5">
                    <input type="number" min={0} autoFocus className="input w-32 text-sm" value={priceDraft} onChange={(e) => setPriceDraft(e.target.value)} placeholder="₹ price" />
                    <button className="btn-primary text-xs" onClick={() => { repo.setBeadPrice(bead.id, Number(priceDraft) || 0, user!.id); setPriceDraft(null) }}>Save</button>
                    <button className="btn-ghost text-xs" onClick={() => setPriceDraft(null)}>Cancel</button>
                  </span>
            )}
          </div>
          {isIndividuallyPriced(db, bead) && <div className="text-[11px] text-amber-600 mt-1">Individually-priced product — price set per bead by the super admin (e.g. by diameter); barcode stays the same.</div>}
        </div>
        <div className="text-center shrink-0">
          {/* QR encodes the deep-link URL to this bead's Passport so any phone
            * QR reader opens the live passport page (after auth). Before, it
            * carried only the raw barcode — useful as a USB scanner payload
            * inside the web app, but did nothing when scanned from a phone. */}
          <QrImg value={`${PUBLIC_BASE_URL}/reports/passport?q=${encodeURIComponent(bead.barcode)}`} size={104} className="rounded-lg border border-ink-100" />
        </div>
      </div>

      <Tabs
        tabs={[
          { id: 'overview', label: 'Identity' },
          { id: 'certificate', label: 'Certificate' },
          { id: 'timeline', label: 'Timeline', count: timeline.length },
          { id: 'actions', label: 'Actions' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'overview' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-ink-100 p-3 flex flex-col items-center gap-2 bg-white">
            <BarcodeImg value={bead.barcode} className="h-16" />
            <button className="btn-ghost text-xs" onClick={() => printBeadSticker(bead.barcode, `${bead.mukhi} Mukhi · ${bead.sizeTier}`, livePrice(db, bead))}><Printer size={13} /> Print sticker</button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <Info label="Vendor" value={vendorLabelOf(vendor, can('costs.view'))} />
            <Info label="Origin batch" value={db.batches.find((bt) => bt.id === bead.batchId)?.batchCode ?? '—'} />
            <Info label="Created" value={formatDateTime(bead.createdAt)} />
            <Info label="Last updated" value={formatDateTime(bead.updatedAt)} />
          </div>
        </div>
      )}

      {tab === 'certificate' && (
        cert ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
              <Info label="Cert No." value={cert.certNo} />
              <Info label="Issued by" value={userName(db, cert.issuedByUserId)} />
              <Info label="Tested on" value={formatDateTime(cert.testedAt)} />
              <Info label="Issued" value={formatDateTime(cert.issuedAt)} />
              <Info label="Authentication" value={cert.params.authentication ?? '—'} />
              <Info label="Origin" value={cert.params.origin ?? '—'} />
              <Info label="Shape" value={cert.params.shape ?? '—'} />
              <Info label="Weight" value={cert.params.weightGrams ? `${cert.params.weightGrams} g` : '—'} />
              <Info label="Specification" value={cert.params.specifications || '—'} />
              <Info label="Compartments" value={cert.params.compartment || '—'} />
            </div>
            {(cert.realImageUrls.length > 0 || cert.xrayImageUrls.length > 0) && (
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <span className="label">Bead images</span>
                  {cert.realImageUrls.length ? <div className="flex flex-wrap gap-1.5">{cert.realImageUrls.map((u, i) => <img key={i} src={u} alt="bead" className="size-16 rounded-lg object-cover border border-ink-200" />)}</div> : <span className="text-sm text-ink-400">—</span>}
                </div>
                <div>
                  <span className="label">X-ray images</span>
                  {cert.xrayImageUrls.length ? <div className="flex flex-wrap gap-1.5">{cert.xrayImageUrls.map((u, i) => <img key={i} src={u} alt="x-ray" className="size-16 rounded-lg object-cover border border-ink-200" />)}</div> : <span className="text-sm text-ink-400">—</span>}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => generateCertificateCard(db, bead.id)}>
                <FileText size={16} /> Print RRTL card
              </button>
              <button className="btn-ghost" onClick={() => generateCertificatePdf(db, bead.id)}>
                <FileText size={16} /> Full certificate PDF
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-ink-500">No certificate on record for this bead.</p>
        )
      )}

      {tab === 'timeline' && (
        <div className="relative pl-5">
          <div className="absolute left-[7px] top-1 bottom-1 w-px bg-ink-100" />
          {timeline.length === 0 && <p className="text-sm text-ink-500">No movements recorded yet.</p>}
          {timeline.map((m) => (
            <div key={m.id} className="relative pb-4">
              <span className="absolute -left-[14px] top-1 h-3 w-3 rounded-full bg-brand-500 ring-4 ring-white" />
              <div className="text-sm font-medium text-ink-800 capitalize">{m.type.replace(/_/g, ' ')}{m.toState ? ` → ${BEAD_STATE_META[m.toState as BeadState]?.label ?? m.toState}` : ''}</div>
              <div className="text-xs text-ink-500">
                {formatDateTime(m.createdAt)} · {userName(db, m.byUserId)}
                {m.toLocationId ? ` · ${locationName(db, m.toLocationId)}` : ''}
                {m.barcodeScanned ? ' · scanned' : ''}
              </div>
              {m.reason && <div className="text-xs text-ink-400 italic">“{m.reason}”</div>}
            </div>
          ))}
        </div>
      )}

      {tab === 'actions' && (
        (can('inventory.transition') || can('combination.manage')) ? (
          <BeadActions bead={bead} actor={user!.id} />
        ) : (
          <p className="text-sm text-ink-500">You do not have permission to act on this bead.</p>
        )
      )}
    </Modal>
  )
}

function BeadActions({ bead, actor }: { bead: Bead; actor: ID }) {
  const db = useDb()
  const { can } = useAuth()
  const beadId = bead.id
  const currentState = bead.state
  const [target, setTarget] = useState<BeadState | ''>('')
  const [reason, setReason] = useState('')
  const [toLoc, setToLoc] = useState('')
  const allowed = nextBeadStates(currentState)
  const canConvert = can('combination.manage') && CONVERTIBLE_STATES.includes(currentState)
  const [convertOpen, setConvertOpen] = useState(false)

  return (
    <div className="space-y-5">
      {canConvert && (
        <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-3 flex items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-ink-900 flex items-center gap-1.5"><Replace size={15} /> Convert grade</div>
            <div className="text-xs text-ink-500">Re-grade this bead (same barcode, price from the new grade's master).</div>
          </div>
          <button className="btn-primary shrink-0" onClick={() => setConvertOpen(true)}>Convert</button>
        </div>
      )}
      {convertOpen && <ConvertGradeModal bead={bead} actor={actor} onClose={() => setConvertOpen(false)} />}
      {!can('inventory.transition') && (
        <p className="text-sm text-ink-500">You can convert this product's grade; lifecycle/transfer changes require inventory permissions.</p>
      )}
      {can('inventory.transition') && <>
      <div>
        <div className="font-semibold text-ink-900 mb-2 flex items-center gap-1.5"><Workflow size={15} /> Change lifecycle state</div>
        {allowed.length === 0 ? (
          <p className="text-sm text-ink-500">This is a terminal state — no further transitions.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {allowed.map((s) => (
                <button key={s} onClick={() => setTarget(s)} className={cn('chip cursor-pointer border', target === s ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600')}>
                  {BEAD_STATE_META[s].label}
                </button>
              ))}
            </div>
            <Field label="Reason / note"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional context for the audit log" /></Field>
            <button
              className="btn-primary"
              disabled={!target}
              onClick={() => { if (target) { repo.transitionBead(beadId, target, { reason }, actor); setTarget(''); setReason('') } }}
            >
              Apply transition
            </button>
          </>
        )}
      </div>

      <div className="border-t border-ink-100 pt-4">
        <div className="font-semibold text-ink-900 mb-2 flex items-center gap-1.5"><ArrowRightLeft size={15} /> Transfer custody / location</div>
        <Field label="Move to location">
          <select className="input" value={toLoc} onChange={(e) => setToLoc(e.target.value)}>
            <option value="">Select location…</option>
            {db.locations.filter((l) => l.active).map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
        </Field>
        <button className="btn-ghost" disabled={!toLoc} onClick={() => { if (toLoc) { const l = db.locations.find((x) => x.id === toLoc); repo.transferBead(beadId, toLoc, actor, l?.custodianUserId); setToLoc('') } }}>
          Record transfer (barcode scan)
        </button>
      </div>
      </>}
    </div>
  )
}

function Info({ icon, label, value }: { icon?: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-ink-400 flex items-center gap-1">{icon}{label}</div>
      <div className="text-ink-800 font-medium truncate">{value}</div>
    </div>
  )
}

export { Avatar }
