import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { PackageCheck, AlertTriangle, ScanLine, Check, ImagePlus, X, Plus, Combine, Unlink, Replace, Boxes, Receipt, Search, Trash2, Wallet, ShieldCheck, Lock, Tent, FileText } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { Card, Chip, EmptyState, Modal, Field, Tabs } from '@/components/ui'
import { exhibitionReconciliation, exhibitionLabel, userName, customerName, standaloneProducts, combinationPrice, livePrice, billPaymentStatus, BILL_PAYMENT_STATUS_META } from '@/lib/selectors'
import { ReportDiscrepancyModal } from '@/components/ReportDiscrepancyModal'
import { FindOpenBillButton } from '@/components/FindOpenBill'
import { beadMatches, comboMatches, findBeadByScan } from '@/lib/search'
import { productPrefix, buildProductBarcode } from '@/lib/barcode'
import { inr, formatDate, formatDateRange } from '@/lib/format'
import { ConvertGradeModal, CONVERTIBLE_STATES } from '@/components/ConvertGrade'
import { RECON_META } from './Exhibitions'
import { EditBillModal, Row, ChannelTag, CartLineRow } from './POS'
import { CustomerLookup } from '@/components/CustomerLookup'
import type { Bead, Combination, DiscrepancyType, ID, Exhibition as ExhibitionType, EntityKind, PaymentMode, Sale, SaleLine } from '@/lib/types'

// Received Inventory — full lifecycle reconciliation for every bead/product ever sent to
// this exhibition. Each row shows where the item is now (on-site / sold / returned /
// in product / missing / broken / unaccounted) plus a "converted" badge if its grade
// was changed on-site. Always rendered embedded inside an exhibition detail page — the
// parent passes the exhibition explicitly so the team can never confuse it with another.
export function ReceivedInventory({ ex }: { ex: ExhibitionType }) {
  const db = useDb()
  const { user, can } = useAuth()
  const [filter, setFilter] = useState<'all' | 'sold' | 'returned' | 'on_site' | 'in_product' | 'split' | 'missing' | 'broken' | 'unaccounted'>('all')
  const [reportOpen, setReportOpen] = useState(false)

  const r = exhibitionReconciliation(db, ex.id)
  const rows = filter === 'all' ? r.rows : r.rows.filter((row) => row.status === filter)
  const canReport = can('exhibition.operate') || can('exhibition.accept')

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-sm text-ink-500">
          Lifecycle of every item ever sent to {ex.name} — on-site, sold, returned, used in a product, missing, broken, or converted.
        </p>
        {canReport && (
          <button className="btn-danger shrink-0" onClick={() => setReportOpen(true)}>
            <AlertTriangle size={16} /> Report broken / missing
          </button>
        )}
      </div>
      {reportOpen && (
        <ReportDiscrepancyModal
          locationId={ex.locationId}
          locationLabel={exhibitionLabel(ex)}
          exhibitionId={ex.id}
          eligibleResponsibleUsers={teamUserIds(ex).map((id) => db.users.find((u) => u.id === id)).filter((u): u is import('@/lib/types').User => !!u)}
          actor={user!.id}
          onClose={() => setReportOpen(false)}
        />
      )}

      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-9 gap-2 mb-3">
        <Tile label="Transferred out" value={r.sentOut} active={filter === 'all'} onClick={() => setFilter('all')} />
        <Tile label="On-site" value={r.onSite} active={filter === 'on_site'} onClick={() => setFilter(filter === 'on_site' ? 'all' : 'on_site')} />
        <Tile label="Sold" value={r.sold} active={filter === 'sold'} onClick={() => setFilter(filter === 'sold' ? 'all' : 'sold')} />
        <Tile label="Returned" value={r.returned} active={filter === 'returned'} onClick={() => setFilter(filter === 'returned' ? 'all' : 'returned')} />
        <Tile label="In product" value={r.inProduct} active={filter === 'in_product'} onClick={() => setFilter(filter === 'in_product' ? 'all' : 'in_product')} />
        <Tile label="Split" value={r.split} active={filter === 'split'} onClick={() => setFilter(filter === 'split' ? 'all' : 'split')} />
        <Tile label="Missing" value={r.missing} warn={r.missing > 0} active={filter === 'missing'} onClick={() => setFilter(filter === 'missing' ? 'all' : 'missing')} />
        <Tile label="Broken" value={r.broken} warn={r.broken > 0} active={filter === 'broken'} onClick={() => setFilter(filter === 'broken' ? 'all' : 'broken')} />
        <Tile label="Unaccounted" value={r.unaccounted} warn={r.unaccounted > 0} active={filter === 'unaccounted'} onClick={() => setFilter(filter === 'unaccounted' ? 'all' : 'unaccounted')} />
      </div>

      <div className={`rounded-xl px-3 py-2 text-sm border mb-3 ${r.reconciled ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
        {r.sentOut === 0
          ? `Nothing has been dispatched to ${ex.name} yet.`
          : r.reconciled
            ? `Reconciled ✓ — Out (${r.sentOut}) = Sold (${r.sold}) + Returned (${r.returned}) + On-site (${r.onSite}) + In product (${r.inProduct}) + Split (${r.split}) + Missing (${r.missing}) + Broken (${r.broken}).${r.converted > 0 ? ` · ${r.converted} converted on-site.` : ''}`
            : `${r.unaccounted} item(s) unaccounted — Out (${r.sentOut}) ≠ Sold (${r.sold}) + Returned (${r.returned}) + On-site (${r.onSite}) + In product (${r.inProduct}) + Split (${r.split}) + Missing (${r.missing}) + Broken (${r.broken}).`}
      </div>

      {r.rows.length === 0 ? (
        <Card><EmptyState icon={<PackageCheck size={22} />} title="No items dispatched yet" hint="Dispatched stock appears here once Mumbai sends it and the recommender accepts the dispatch." /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="px-4 py-2.5 border-b border-ink-100 font-semibold text-ink-900 flex items-center gap-1.5">
            <PackageCheck size={15} /> Lifecycle <Chip className="bg-ink-100 text-ink-600">{rows.length}</Chip>
            {filter !== 'all' && <button onClick={() => setFilter('all')} className="ml-auto text-xs text-ink-500 hover:text-ink-800">Clear filter</button>}
          </div>
          <div className="divide-y divide-ink-100">
            {rows.length === 0 ? (
              <div className="px-4 py-6 text-sm text-ink-400 text-center">No items match this filter.</div>
            ) : rows.map((row) => <LifecycleRow key={`${row.kind}:${row.id}`} row={row} />)}
          </div>
        </Card>
      )}
    </div>
  )
}

// Lifecycle row — renders a top-level dispatched item (combination or bead) plus, when the
// combination was broken on-site, its component beads nested underneath. Children show with
// indent + lighter background so the parent-child relationship is obvious at a glance.
function LifecycleRow({ row, isChild }: { row: import('@/lib/selectors').ExhibitionReconRow; isChild?: boolean }) {
  return (
    <div>
      <div className={`flex items-center gap-2 px-4 py-2.5 text-sm ${isChild ? 'pl-10 bg-ink-50/40' : ''}`}>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <code className="font-medium text-ink-800">{row.label}</code>
            <span className="text-[11px] uppercase tracking-wide text-ink-400">{row.kind}</span>
          </div>
          {row.detail && <div className="text-[12px] text-ink-500 mt-0.5">{row.detail}</div>}
        </div>
        {row.convertedFrom && <Chip className="bg-amber-100 text-amber-700">Converted {row.convertedFrom} →</Chip>}
        <Chip className={RECON_META[row.status][1]}>{RECON_META[row.status][0]}</Chip>
      </div>
      {row.children && row.children.length > 0 && (
        <div className="border-t border-ink-100 divide-y divide-ink-100">
          {row.children.map((c) => <LifecycleRow key={`${c.kind}:${c.id}`} row={c} isChild />)}
        </div>
      )}
    </div>
  )
}

function Tile({ label, value, warn, active, onClick }: { label: string; value: React.ReactNode; warn?: boolean; active?: boolean; onClick?: () => void }) {
  const base = warn ? 'bg-red-50 text-red-800' : 'bg-ink-50 text-ink-900'
  const ring = active ? 'ring-2 ring-ink-900' : 'hover:ring-1 hover:ring-ink-200'
  return (
    <button onClick={onClick} className={`rounded-xl p-3 text-left transition ${base} ${ring}`}>
      <div className="text-xl font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-ink-500">{label}</div>
    </button>
  )
}

// NOTE: The old in-file `ReportBrokenModal` was lifted to
// src/components/ReportDiscrepancyModal.tsx so the same flow is reused at
// Mumbai Main Store + retail outposts (where mala makers also break beads
// while stringing). The exhibition consumer above passes the location's
// rostered team + the exhibitionLabel.

// Helper — flatten every assigned team member id on the exhibition, deduped.
function teamUserIds(ex: ExhibitionType): ID[] {
  const ids = [
    ...ex.recommenderUserIds,
    ...ex.accountantUserIds,
    ...ex.malaMakerUserIds,
    ...ex.helperUserIds,
    ...(ex.otherRoles ?? []).flatMap((r) => r.userIds),
  ]
  return [...new Set(ids)]
}

// ============================================================================
// Exhibition Products — on-site create / break / convert.
//
// The assigned team operates entirely on stock physically at this exhibition:
//   • Create a Bandh from sellable beads currently on-site. The finished product
//     stays at the exhibition (NOT shipped to Mumbai).
//   • Break a product on-site → components return to the exhibition's own stock
//     as sellable beads, NOT to Mumbai. They can be re-built into a different
//     product, sold individually at POS, or flagged broken/missing.
//   • Convert a bead's grade on-site — same `ConvertGradeModal` used elsewhere
//     (keeps the bead at its current location automatically).
//
// Every action stays scoped to the exhibition. Mumbai's central catalog and
// stock are not touched.
// ============================================================================
export function ExhibitionProducts({ ex }: { ex: ExhibitionType }) {
  const db = useDb()
  const { user } = useAuth()
  const [tab, setTab] = useState<'products' | 'beads'>('products')
  const [create, setCreate] = useState(false)
  const [breakCombo, setBreakCombo] = useState<Combination | null>(null)
  const [convertBead, setConvertBead] = useState<Bead | null>(null)
  const [q, setQ] = useState('')

  // On-site, free-to-act stock:
  //   • Combinations sellable at this exhibition → can be broken
  //   • Individual beads at this exhibition (sellable, not inside a combination)
  //     → can be combined or converted
  const products = db.combinations.filter((c) => c.state === 'sellable' && c.locationId === ex.locationId)
  const beads = db.beads.filter((b) =>
    b.locationId === ex.locationId &&
    b.state === 'sellable' &&
    !b.combinationId,
  )
  const filteredProducts = products.filter((c) => comboMatches(db, c, q))
  const filteredBeads = beads.filter((b) => beadMatches(db, b, q))

  // Create / break / convert are locked whenever the exhibition isn't active.
  // Planned exhibitions have no stock to work on; closed ones are wound down.
  const locked = ex.status !== 'active'
  const lockedMsg = ex.status === 'planned'
    ? <><strong>planned</strong>. Stock cannot be acted on until the super admin activates it.</>
    : ex.status === 'closed'
      ? <><strong>closed</strong>. Create / break / convert are locked. Super admin must re-open to act on stock.</>
      : <><strong>{ex.status}</strong>. Stock actions are locked.</>

  return (
    <div>
      {locked && (
        <div className="rounded-xl bg-ink-100 border border-ink-200 text-ink-700 text-sm px-3 py-2 mb-3 flex items-center gap-2">
          <Lock size={14} /> {ex.name} is {lockedMsg}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-sm text-ink-500">
          Build, break, or convert products using stock physically on-site at {ex.name}.
        </p>
        <button className="btn-primary shrink-0" onClick={() => setCreate(true)} disabled={beads.length === 0 || locked}>
          <Plus size={16} /> Create product
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3 max-w-md">
        <Stat label="Ready products" value={products.length} />
        <Stat label="Free beads" value={beads.length} />
        <Stat label="Total value" value={inr(
          products.reduce((s, c) => s + combinationPrice(db, c), 0) +
          beads.reduce((s, b) => s + (b.price ?? 0), 0),
        )} />
      </div>

      <Card className="p-3 mb-3">
        <div className="relative">
          <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            className="input pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Scan or type — barcode, mukhi, grade, or product type…"
            autoFocus
          />
        </div>
      </Card>

      <div className="flex items-center gap-1 mb-3">
        <TabBtn label={`Ready products (${filteredProducts.length})`} active={tab === 'products'} onClick={() => setTab('products')} />
        <TabBtn label={`Individual beads (${filteredBeads.length})`} active={tab === 'beads'} onClick={() => setTab('beads')} />
      </div>

      {tab === 'products' && (
        filteredProducts.length === 0 ? (
          <Card><EmptyState icon={<Combine size={22} />} title="No ready products on-site" hint={beads.length > 0 ? 'Use "Create product" to assemble a Bandh from the on-site beads.' : 'Build one once you have free beads on-site.'} /></Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredProducts.map((c) => (
              <Card key={c.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <code className="text-sm font-semibold text-brand-700">{c.barcode ?? c.code}</code>
                  <button onClick={() => setBreakCombo(c)} disabled={locked} className="chip border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed" title={locked ? `Locked — exhibition is ${ex.status}` : 'Break product'}>
                    <Unlink size={12} /> Break
                  </button>
                </div>
                <div className="font-semibold text-ink-900 mt-1.5">{c.title}</div>
                <div className="text-xs text-ink-500 mt-0.5">{c.componentBeadIds.length} beads</div>
                <div className="text-[11px] text-ink-400">by {userName(db, c.createdByUserId ?? c.makerUserId)} · {formatDate(c.createdAt)}</div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {c.componentBeadIds.map((bid) => {
                    const b = db.beads.find((x) => x.id === bid)
                    return <Chip key={bid} className="bg-ink-100 text-ink-600">{b ? `${b.mukhi}M` : '?'}</Chip>
                  })}
                </div>
                <div className="text-lg font-bold tabular-nums mt-3">{inr(combinationPrice(db, c))}</div>
              </Card>
            ))}
          </div>
        )
      )}

      {tab === 'beads' && (
        filteredBeads.length === 0 ? (
          <Card><EmptyState icon={<Boxes size={22} />} title="No free individual beads on-site" hint="Beads released from a broken product appear here." /></Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="divide-y divide-ink-100">
              {filteredBeads.map((b) => {
                const canConvert = CONVERTIBLE_STATES.includes(b.state)
                return (
                  <div key={b.id} className="flex items-center gap-2 px-4 py-2.5 text-sm">
                    <code className="font-medium text-ink-800">{b.barcode}</code>
                    <span className="text-ink-500">{b.mukhi}M · {b.sizeTier}</span>
                    <span className="ml-auto tabular-nums font-medium">{inr(b.price ?? 0)}</span>
                    {canConvert && (
                      <button onClick={() => setConvertBead(b)} disabled={locked} className="chip border border-brand-200 text-brand-700 hover:bg-brand-50 text-xs flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed" title={locked ? `Locked — exhibition is ${ex.status}` : 'Convert grade (same barcode)'}>
                        <Replace size={12} /> Convert
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </Card>
        )
      )}

      {create && <ExhibitionCreateProductModal ex={ex} freeBeads={beads} actor={user!.id} onClose={() => setCreate(false)} />}
      {breakCombo && <ExhibitionBreakModal combo={breakCombo} ex={ex} actor={user!.id} onClose={() => setBreakCombo(null)} />}
      {convertBead && <ConvertGradeModal bead={convertBead} actor={user!.id} onClose={() => setConvertBead(null)} />}
    </div>
  )
}

function TabBtn({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`px-3 py-1.5 rounded-lg text-sm transition ${active ? 'bg-ink-900 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'}`}>
      {label}
    </button>
  )
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-ink-50 p-3">
      <div className="text-xl font-bold tabular-nums text-ink-900">{value}</div>
      <div className="text-[11px] text-ink-500">{label}</div>
    </div>
  )
}

// Create a standalone product (Bandh) on-site at this exhibition.
// Components are restricted to free beads currently at the exhibition.
// The finished product is placed at the exhibition (NOT shipped to Mumbai).
function ExhibitionCreateProductModal({ ex, freeBeads, actor, onClose }: { ex: ExhibitionType; freeBeads: Bead[]; actor: ID; onClose: () => void }) {
  const db = useDb()
  const skus = standaloneProducts(db)
  const [skuId, setSkuId] = useState(skus[0]?.id ?? '')
  const [selected, setSelected] = useState<ID[]>([])
  const [scan, setScan] = useState('')
  const [err, setErr] = useState('')
  const sku = db.skus.find((s) => s.id === skuId)
  const seq = db.combinations.filter((c) => c.barcode).length + 1
  const preview = sku ? buildProductBarcode(productPrefix(sku.title), seq) : '—'

  const addScan = () => {
    if (!scan.trim()) return
    const hit = findBeadByScan(freeBeads, scan) ?? freeBeads.find((b) => beadMatches(db, b, scan))
    if (!hit) { setErr(`No free on-site bead matches “${scan}”.`); return }
    if (!selected.includes(hit.id)) setSelected((s) => [...s, hit.id])
    setScan(''); setErr('')
  }
  const toggle = (id: ID) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const create = async () => {
    if (!sku) return
    const r = await repo.createStandaloneProduct({ skuId: sku.id, componentBeadIds: selected, toLocationId: ex.locationId }, actor)
    if ('error' in r) { setErr(r.error ?? 'Could not create product.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} wide title={`Create product on-site — ${ex.name}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!sku || selected.length === 0} onClick={create}>Create · {sku ? inr(sku.basePrice) : ''}</button>
    </>}>
      {skus.length === 0 ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-3 py-2">No standalone product catalog defined. Ask an admin to add a Bandh SKU.</div>
      ) : (
        <>
          <Field label="Standalone product">
            <select className="input" value={skuId} onChange={(e) => setSkuId(e.target.value)}>
              {skus.map((p) => <option key={p.id} value={p.id}>{p.title} — {inr(p.basePrice)}</option>)}
            </select>
          </Field>
          {sku?.description && <div className="rounded-xl bg-ink-50 text-ink-500 text-xs px-3 py-2">Suggested composition: <strong className="text-ink-700">{sku.description}</strong></div>}

          <div className="grid sm:grid-cols-2 gap-2 mt-1">
            <Field label="Generated barcode (preview)"><input className="input bg-ink-50 font-mono text-ink-600" value={preview} disabled /></Field>
            <Field label="Price (fixed, scannable)"><input className="input bg-ink-50 font-semibold text-ink-700" value={sku ? inr(sku.basePrice) : ''} disabled /></Field>
          </div>

          <Field label="Scan or type a bead to add" hint={`Only on-site beads at ${ex.name} are visible.`}>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  className="input pl-9"
                  value={scan}
                  onChange={(e) => { setScan(e.target.value); setErr('') }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addScan() } }}
                  placeholder="Scan a barcode, or type barcode / mukhi / grade…"
                  autoFocus
                />
              </div>
              <button className="btn-ghost" onClick={addScan}>Add</button>
            </div>
          </Field>
          {err && <div className="text-xs text-red-600 -mt-1">{err}</div>}

          <div className="rounded-xl border border-ink-100 max-h-56 overflow-auto">
            {freeBeads.length === 0 ? (
              <div className="px-3 py-3 text-sm text-ink-400">No free beads on-site. Beads inside an existing product must be released by breaking it first.</div>
            ) : freeBeads.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => toggle(b.id)}
                className={`w-full text-left flex items-center gap-2 px-3 py-2 text-sm border-b border-ink-50 last:border-b-0 ${selected.includes(b.id) ? 'bg-ink-900 text-white' : 'hover:bg-ink-50'}`}
              >
                <code className="font-medium">{b.barcode}</code>
                <span className={selected.includes(b.id) ? 'text-ink-200' : 'text-ink-500'}>{b.mukhi}M · {b.sizeTier}</span>
                <span className="ml-auto tabular-nums opacity-70">{inr(b.price ?? 0)}</span>
              </button>
            ))}
          </div>

          {selected.length > 0 && (
            <div className="rounded-xl bg-ink-50 px-3 py-2 text-sm">
              <span className="text-ink-500">Selected:</span> <span className="font-semibold ml-1">{selected.length} bead{selected.length !== 1 ? 's' : ''}</span>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

// Break a product on-site — components return to the exhibition's own stock
// as sellable beads, NOT to Mumbai. Reason optional.
function ExhibitionBreakModal({ combo, ex, actor, onClose }: { combo: Combination; ex: ExhibitionType; actor: ID; onClose: () => void }) {
  const db = useDb()
  const [reason, setReason] = useState('')
  const submit = async () => {
    const r = await repo.breakStandaloneProduct(combo.id, actor, reason || undefined, ex.locationId)
    if (!r.ok) return
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={`Break ${combo.title}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-danger" onClick={submit}><Unlink size={14} /> Break &amp; keep on-site</button>
    </>}>
      <p className="text-sm text-ink-600 mb-3">
        Breaking this product retires its barcode. The {combo.componentBeadIds.length} component beads keep their own certificates and return to <strong>{ex.name}'s</strong> on-site stock as individually sellable beads — they do not ship back to Mumbai.
      </p>
      <div className="space-y-1.5 mb-3">
        {combo.componentBeadIds.map((bid) => {
          const b = db.beads.find((x) => x.id === bid)
          return (
            <div key={bid} className="flex items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 text-sm">
              <code className="font-medium">{b?.barcode}</code>
              <span className="text-ink-500">{b?.mukhi}M · {b?.sizeTier}</span>
              <Chip className="ml-auto bg-sky-100 text-sky-700">→ on-site at {ex.name}</Chip>
            </div>
          )
        })}
      </div>
      <Field label="Reason (optional)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer wants single beads instead." /></Field>
    </Modal>
  )
}

// ============================================================================
// Exhibition POS — locked POS scoped to a single exhibition.
//
// What makes this different from the central /pos:
//   • Auto-scoped to the user's assigned exhibition (no "walk-in" option, the
//     bill always carries `exhibitionId`).
//   • Scan/search is restricted to STOCK PHYSICALLY ON-SITE here — sellable
//     combinations at the exhibition + sellable individual beads at the
//     exhibition location, NOT yet inside a combination. Mumbai stock and SKU
//     catalog items are NOT sellable from here.
//   • Recommender + accountant on the bill are taken from the exhibition's
//     roster — falls back to the operating user if a slot is unfilled.
//   • Bills tab shows ONLY this exhibition's bills.
//   • Hidden from the nav for team members not currently rostered on any
//     exhibition (see `exhibitionWorkspaceGate` in components/nav.tsx).
// ============================================================================
// UI-only cart line — mirrors the shape used by the central POS so the shared
// CartLineRow renders identically (₹/% discount toggle + qty/price). `discount`
// remains the absolute INR value that actually gets persisted on the Sale.
type DiscountMode = 'inr' | 'pct'
interface CartLine { refKind: EntityKind; refId: ID; title: string; mukhi?: number; qty: number; unitPrice: number; discount: number; discountMode: DiscountMode; discountPct: number }
interface PayRow { mode: PaymentMode; amount: number; chequeNo?: string; chequeDate?: string }

export function ExhibitionPOS({ ex }: { ex: ExhibitionType }) {
  const db = useDb()
  const [tab, setTab] = useState<'new' | 'bills'>('new')
  const billsCount = db.sales.filter((s) => s.exhibitionId === ex.id).length
  // Billing is open ONLY when the exhibition is active. Planned exhibitions
  // have no on-site stock; closed ones are wound down.
  const locked = ex.status !== 'active'
  const lockedMsg = ex.status === 'planned'
    ? <><strong>planned</strong>. Bill creation and edits are locked until the super admin activates it.</>
    : ex.status === 'closed'
      ? <><strong>closed</strong>. Bill creation and edits are locked. Ask the super admin to re-open if pending billing remains.</>
      : <><strong>{ex.status}</strong>. Billing is locked.</>

  return (
    <div>
      {locked && (
        <div className="rounded-xl bg-ink-100 border border-ink-200 text-ink-700 text-sm px-3 py-2 mb-3 flex items-center gap-2">
          <Lock size={14} /> {ex.name} is {lockedMsg}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <Tabs
          tabs={[{ id: 'new', label: 'New sale' }, { id: 'bills', label: 'Bills', count: billsCount }]}
          active={tab}
          onChange={(id) => setTab(id as 'new' | 'bills')}
        />
        <FindOpenBillButton className="btn-ghost text-sm" />
      </div>
      {tab === 'new' ? <ExhibitionNewSale ex={ex} onDone={() => setTab('bills')} locked={locked} /> : <ExhibitionBills ex={ex} locked={locked} />}
    </div>
  )
}

function ExhibitionNewSale({ ex, onDone, locked }: { ex: ExhibitionType; onDone: () => void; locked?: boolean }) {
  const db = useDb()
  const { user } = useAuth()
  // Customer is null until the lookup widget resolves to an existing record or
  // a new one is created. No dropdown default — every bill must explicitly link
  // to a known customer (matches the new app-wide billing rule).
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [lines, setLines] = useState<CartLine[]>([])
  const [q, setQ] = useState('')
  const [pays, setPays] = useState<PayRow[]>([{ mode: 'cash', amount: 0 }])
  // When the exhibition has more than one recommender on the roster the bill MUST
  // capture WHICH one pitched the customer — drives per-recommender revenue,
  // commissions, and performance pivots. Default to self if the biller is one of
  // the recommenders (recommenders billing their own sale shouldn't have extra
  // friction); otherwise leave empty so the picker forces an explicit pick. Single-
  // recommender exhibitions don't need a picker at all — the only available person
  // is the right answer.
  const multiRec = ex.recommenderUserIds.length > 1
  const [recommenderUserId, setRecommenderUserId] = useState<string>(() => {
    const myId = user?.id ?? ''
    if (ex.recommenderUserIds.includes(myId)) return myId
    return multiRec ? '' : (ex.recommenderUserIds[0] ?? '')
  })

  // Only on-site stock at THIS exhibition is sellable.
  const sellableBeads = useMemo(() => db.beads.filter((b) =>
    b.locationId === ex.locationId &&
    !b.combinationId &&
    b.state === 'sellable',
  ), [db.beads, ex.locationId])
  const sellableCombos = useMemo(() => db.combinations.filter((c) =>
    c.state === 'sellable' && c.locationId === ex.locationId,
  ), [db.combinations, ex.locationId])

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0)
  const discountTotal = lines.reduce((s, l) => s + l.discount, 0)
  const grand = subtotal - discountTotal
  const paid = pays.filter((p) => p.mode !== 'credit').reduce((s, p) => s + (p.amount || 0), 0)
  const due = Math.max(0, grand - paid)

  const results = useMemo(() => {
    if (!q.trim()) return []
    const beads = sellableBeads.filter((b) => beadMatches(db, b, q)).slice(0, 6)
      .map((b) => ({ kind: 'bead' as const, id: b.id, title: `${b.mukhi} Mukhi · ${b.sizeTier}`, sub: b.barcode, mukhi: b.mukhi, price: livePrice(db, b) }))
    const combos = sellableCombos.filter((c) => comboMatches(db, c, q)).slice(0, 3)
      .map((c) => ({ kind: 'combination' as const, id: c.id, title: c.title, sub: c.barcode ?? c.code, mukhi: undefined, price: combinationPrice(db, c) }))
    return [...beads, ...combos]
  }, [q, sellableBeads, sellableCombos, db])

  const addLine = (r: { kind: EntityKind; id: ID; title: string; mukhi?: number; price: number }) => {
    if (lines.some((l) => l.refId === r.id)) return
    setLines((ls) => [...ls, { refKind: r.kind, refId: r.id, title: r.title, mukhi: r.mukhi, qty: 1, unitPrice: r.price, discount: 0, discountMode: 'inr', discountPct: 0 }])
    setQ('')
  }
  const setLine = (i: number, patch: Partial<CartLine>) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)))
  const setPay = (i: number, patch: Partial<PayRow>) => setPays((ps) => ps.map((p, idx) => (idx === i ? { ...p, ...patch } : p)))

  const finalize = async () => {
    if (!customerId) { alert('Pick or add a customer first.'); return }
    if (multiRec && !recommenderUserId) { alert('Pick the recommender for this bill — multiple recommenders are rostered.'); return }
    // Accountant is auto-picked from the roster (prefer self if the biller is one);
    // the recommender is sourced from the picker state above (state defaults match
    // the same self-prefer-then-fallback rule for single-recommender exhibitions).
    const myId = user!.id
    const accountantUserId = ex.accountantUserIds.includes(myId) ? myId : (ex.accountantUserIds[0] ?? myId)
    const saleLines: Omit<SaleLine, 'id'>[] = lines.map((l) => ({ refKind: l.refKind, refId: l.refId, title: l.title, mukhi: l.mukhi, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, lineTotal: l.unitPrice * l.qty - l.discount }))
    const r = await repo.createSale({
      channel: 'exhibition', exhibitionId: ex.id, customerId, recommenderUserId, accountantUserId,
      lines: saleLines,
      payments: pays.filter((p) => p.amount > 0 || p.mode === 'credit').map((p) => ({ mode: p.mode, amount: p.amount, status: p.mode === 'cheque' ? 'pending' : 'cleared', chequeNo: p.chequeNo, chequeDate: p.chequeDate ? new Date(p.chequeDate).toISOString() : undefined })),
    }, myId)
    if ('error' in r) { alert(r.error); return }
    onDone()
  }

  const noStock = sellableBeads.length === 0 && sellableCombos.length === 0

  return (
    <div className="space-y-4">
      {/* Billing-to banner (locked to this exhibition) + full-width customer form. */}
      <Card className="p-3 bg-ink-50">
        <div className="flex items-center gap-2 text-sm text-ink-700">
          <Tent size={14} className="text-ink-400" />
          <span className="font-medium">Billing to: {ex.name}, {ex.city} · {formatDateRange(ex.startDate, ex.endDate)}</span>
          <span className="text-[11px] text-ink-500 ml-2">Locked — every bill here carries this exhibition.</span>
        </div>
      </Card>
      {multiRec && (
        <Card className="p-3 border-brand-200 bg-brand-50">
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-ink-800">Recommender for this bill</span>
            <span className="text-rose-600">*</span>
            <select
              className="input ml-auto min-w-[200px]"
              value={recommenderUserId}
              onChange={(e) => setRecommenderUserId(e.target.value)}
            >
              <option value="">— Pick a recommender —</option>
              {ex.recommenderUserIds.map((id) => (
                <option key={id} value={id}>{userName(db, id)}</option>
              ))}
            </select>
          </label>
          <div className="text-[11px] text-ink-500 mt-1">{ex.recommenderUserIds.length} recommenders rostered — tag the bill to whoever pitched the customer (drives revenue + commission attribution).</div>
        </Card>
      )}
      <CustomerLookup value={customerId} onChange={setCustomerId} actor={user!.id} />

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card className="p-4">
          <div className="relative mb-3">
            <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-500" />
            <input
              className="input pl-9"
              placeholder="Scan or type — barcode, mukhi, grade, or product type…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
              disabled={noStock}
            />
            {results.length > 0 && (
              <div className="absolute z-10 mt-1 w-full card p-1 shadow-lift">
                {results.map((r) => (
                  <button key={r.id} onClick={() => addLine(r)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-ink-100 text-left text-sm">
                    <Search size={13} className="text-ink-400" />
                    <span className="font-medium">{r.title}</span><code className="text-xs text-ink-500">{r.sub}</code>
                    <span className="ml-auto tabular-nums">{inr(r.price)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {noStock ? (
            <EmptyState icon={<Boxes size={20} />} title="No on-site stock to sell" hint={`Stock will appear here once a dispatch to ${ex.name} is accepted.`} />
          ) : lines.length === 0 ? (
            <EmptyState icon={<Receipt size={20} />} title="Cart is empty" hint="Scan a bead or product barcode to begin billing." />
          ) : (
            <div className="space-y-2">
              {lines.map((l, i) => (
                <CartLineRow key={l.refId} line={l} onChange={(patch) => setLine(i, patch)} onRemove={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} />
              ))}
              <div className="grid grid-cols-12 gap-2 text-[10px] text-ink-400 uppercase tracking-wide px-1">
                <div className="col-span-5">Item</div><div className="col-span-2">Qty</div><div className="col-span-2">Price</div><div className="col-span-2">Discount</div>
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-2">Payment</div>
          <div className="space-y-2">
            {pays.map((p, i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex gap-2">
                  <select className="input w-28" value={p.mode} onChange={(e) => setPay(i, { mode: e.target.value as PaymentMode })}>
                    {(['cash', 'upi', 'cheque', 'card', 'credit'] as PaymentMode[]).map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
                  </select>
                  <input type="number" className="input" placeholder="Amount" value={p.amount || ''} onChange={(e) => setPay(i, { amount: Number(e.target.value) })} disabled={p.mode === 'credit'} />
                  {pays.length > 1 && <button className="text-ink-400 hover:text-red-600" onClick={() => setPays((ps) => ps.filter((_, idx) => idx !== i))}><Trash2 size={15} /></button>}
                </div>
                {p.mode === 'cheque' && (
                  <div className="flex gap-2">
                    <input className="input" placeholder="Cheque no." value={p.chequeNo ?? ''} onChange={(e) => setPay(i, { chequeNo: e.target.value })} />
                    <input type="date" className="input" value={p.chequeDate ?? ''} onChange={(e) => setPay(i, { chequeDate: e.target.value })} />
                  </div>
                )}
              </div>
            ))}
            <button className="btn-ghost text-sm w-full" onClick={() => setPays((ps) => [...ps, { mode: 'upi', amount: 0 }])}><Plus size={14} /> Split payment</button>
          </div>
        </Card>

        <Card className="p-4">
          <Row label="Subtotal" value={inr(subtotal)} />
          <Row label="Discount" value={`– ${inr(discountTotal)}`} />
          <div className="border-t border-ink-100 my-2" />
          <Row label="Grand total" value={inr(grand)} bold />
          <Row label="Paid" value={inr(paid)} />
          <Row label="Due" value={inr(due)} tone={due > 0 ? 'bad' : 'good'} />
          <button className="btn-primary w-full mt-3" disabled={lines.length === 0 || !customerId || locked || (multiRec && !recommenderUserId)} onClick={finalize}>
            <Receipt size={16} /> Finalize bill
          </button>
        </Card>
      </div>
      </div>{/* /grid */}
    </div>
  )
}

function ExhibitionBills({ ex, locked }: { ex: ExhibitionType; locked?: boolean }) {
  const db = useDb()
  const [editSale, setEditSale] = useState<Sale | null>(null)
  const sales = useMemo(
    () => [...db.sales].filter((s) => s.exhibitionId === ex.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.sales, ex.id],
  )
  return (
    <div className="space-y-2">
      {sales.length === 0 && <Card><EmptyState icon={<Receipt size={22} />} title="No bills yet" hint={`Bills generated at ${ex.name} will appear here.`} /></Card>}
      {sales.map((s) => (
        <Card key={s.id} className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <code className="font-semibold text-ink-900">{s.billNo}</code>
                <ChannelTag channel={s.channel} />
                {s.kind === 'credit_note' && <Chip className="bg-rose-100 text-rose-700">Credit Note</Chip>}
                {s.status === 'edited' && <Chip className="bg-amber-100 text-amber-700">edited{s.editLog.length > 1 ? ` ×${s.editLog.length}` : ''}</Chip>}
                {s.kind !== 'credit_note' && (() => { const m = BILL_PAYMENT_STATUS_META[billPaymentStatus(s)]; return <Chip className={m.chip}>{m.label}{s.dueTotal > 0 ? ` · ${inr(s.dueTotal)} due` : ''}</Chip> })()}
              </div>
              <div className="text-xs text-ink-500 mt-0.5">{s.customerSnapshot?.name ?? customerName(db, s.customerId)} · {formatDate(s.createdAt)} · {userName(db, s.recommenderUserId)}</div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className={`font-bold tabular-nums ${s.kind === 'credit_note' ? 'text-rose-600' : ''}`}>{s.kind === 'credit_note' ? '– ' : ''}{inr(s.grandTotal)}</div>
                <div className="text-[11px] text-ink-400">{s.kind === 'credit_note' ? 'refunded' : 'paid'} {inr(s.paidTotal)}</div>
              </div>
              <Link to={`/bills/${s.id}`} className="btn-primary text-sm"><FileText size={14} /> Open {s.kind === 'credit_note' ? 'credit note' : 'invoice'}</Link>
              {s.kind !== 'credit_note' && <button className="btn-ghost text-sm" onClick={() => setEditSale(s)} disabled={locked} title={locked ? 'Locked — exhibition is closed' : 'Edit bill'}><ShieldCheck size={14} /> Edit</button>}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {s.lines.map((l) => <Chip key={l.id} className="bg-ink-100 text-ink-600">{l.title} · {inr(l.lineTotal)}</Chip>)}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {s.payments.map((p) => (
              <span key={p.id} className={`chip ${p.status === 'pending' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                <Wallet size={11} /> {p.mode.toUpperCase()} {inr(p.amount)}{p.mode === 'cheque' ? ` · ${p.status}` : ''}
              </span>
            ))}
          </div>
        </Card>
      ))}
      {editSale && <EditBillModal sale={editSale} onClose={() => setEditSale(null)} />}
    </div>
  )
}
