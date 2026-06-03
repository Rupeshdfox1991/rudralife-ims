import { useMemo, useState } from 'react'
import { Plus, Trash2, PackagePlus, Pencil, Building2, Phone, Mail, MapPin, Filter, Search, X, AlertTriangle } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState, Tabs } from '@/components/ui'
import { lotStateMeta, isNonTested } from '@/lib/stateMachine'
import { vendorLabelOf } from '@/lib/selectors'
import { inr, compactInr, formatDate } from '@/lib/format'
import type { Lot, Vendor, PurchaseBatch, LotState } from '@/lib/types'

// Quantity & purchase price are optional — bulk buys are counted/priced later.
// Each line picks its own store; "split" fans out into one lot per store.
// Each row identifies its grade as EITHER a mukhi number OR a named variety
// (Ganesh / Gaurishankar / Trijuti / Sawar) — exactly one of the two is set.
interface LotRow { mukhi?: number; varietyName?: string; store: string; quantity: number; qtyT: number; qtyS: number; purchasePrice: number }

// Named varieties the client procures alongside regular mukhi grades. Kept as a
// closed list because each carries its own barcode prefix downstream.
const NAMED_VARIETIES = ['Ganesh', 'Gaurishankar', 'Trijuti', 'Sawar'] as const

// Encodes a row's grade into the <select>'s value, and decodes a value back
// into a (mukhi | varietyName) patch. Keeps the two state fields mutually
// exclusive without an extra "type" discriminator.
const gradeSelectValue = (row: Pick<LotRow, 'mukhi' | 'varietyName'>) =>
  row.varietyName ? `v:${row.varietyName}` : `m:${row.mukhi ?? ''}`
const gradeSelectPatch = (raw: string): Pick<LotRow, 'mukhi' | 'varietyName'> =>
  raw.startsWith('v:') ? { varietyName: raw.slice(2), mukhi: undefined } : { mukhi: Number(raw.slice(2)), varietyName: undefined }
const gradeLabel = (row: Pick<LotRow, 'mukhi' | 'varietyName'>) =>
  row.varietyName ? row.varietyName : `${row.mukhi ?? '—'} Mukhi`

// Short, human store label for a location id ('' / unknown → Unassigned).
function storeLabel(locations: { id: string; code: string; name: string }[], locId?: string): string {
  const l = locations.find((x) => x.id === locId)
  if (!l) return 'Unassigned'
  if (l.code === 'T' || l.code === 'S') return `Store ${l.code}`
  return l.name
}

// Bulk that passed visual inspection (accepted) — wherever it currently sits.
const ACCEPTED_STATES: LotState[] = ['visually_inspected', 'sent_to_lab', 'partially_certified', 'consumed']
// Accepted bulk still physically at the lab (sent for testing, or partly certified with bulk left).
const LAB_STATES: LotState[] = ['sent_to_lab', 'partially_certified']

// Roll a purchased lot and its inspection-split children into a per-line quantity flow.
// Derived so the parts always reconcile: bought = inspected + rejected(visual) + rejected(rrtl),
// and inspected = atRrtl(+awaiting) + certified.
function lineBreakdown(allLots: Lot[], beads: { lotId: string }[], root: Lot) {
  const lineage = [root, ...allLots.filter((l) => l.sourceLotId === root.id)]
  const lineageIds = lineage.map((l) => l.id)
  // Certified counts beads minted from any portion of this line; "At RRTL" sums all lab-bound portions
  // (inspection-accepted on the root + any direct-to-RRTL split children).
  const certified = beads.filter((b) => lineageIds.includes(b.lotId)).length
  const atRrtl = lineage.filter((l) => LAB_STATES.includes(l.state)).reduce((a, l) => a + l.quantity, 0)
  // "Inspected (visual)" counts only stock that passed visual inspection (stays on the root).
  const rootCertified = beads.filter((b) => b.lotId === root.id).length
  const inspected = (ACCEPTED_STATES.includes(root.state) ? root.quantity : 0) + rootCertified
  // Rejected at visual inspection = vendor returns (+ any legacy scrap), distinct from RRTL rejects.
  const rejectedVisual = lineage.filter((l) => l.state === 'vendor_return' || (l.state === 'rejected' && l.rejectStage !== 'rrtl')).reduce((a, l) => a + l.quantity, 0)
  const rejectedByRrtl = lineage.filter((l) => l.state === 'rejected' && l.rejectStage === 'rrtl').reduce((a, l) => a + l.quantity, 0)
  return {
    bought: lineage.reduce((a, l) => a + (l.initialQuantity || 0), 0),
    linePrice: lineage.reduce((a, l) => a + (l.purchasePrice || 0), 0),
    inspected,
    rejectedVisual,
    atRrtl,
    certified,
    rejectedByRrtl,
    consumed: root.state === 'consumed',
    uninspected: root.state === 'uninspected' && atRrtl === 0 && certified === 0 && rejectedVisual === 0,
    ntRemaining: lineage.some((l) => isNonTested(l.state) && l.quantity > 0),
  }
}

function BreakdownRow({ label, value, tone }: { label: string; value: number; tone?: 'red' | 'purple' | 'emerald' | 'orange' }) {
  const color = tone === 'red' ? 'text-red-600' : tone === 'purple' ? 'text-purple-700' : tone === 'emerald' ? 'text-emerald-700' : tone === 'orange' ? 'text-orange-600' : 'text-ink-700'
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-500">{label}</span>
      <span className={`font-semibold tabular-nums ${value > 0 ? color : 'text-ink-300'}`}>{value}</span>
    </div>
  )
}

type StockFilter = 'all' | 'nt' | 'progress' | 'consumed'

const STOCK_FILTERS: { id: StockFilter; label: string; hint: string }[] = [
  { id: 'all', label: 'All', hint: 'Every batch in range' },
  { id: 'nt', label: 'Has NT remaining', hint: 'Still actively working through the pipeline' },
  { id: 'progress', label: 'In progress', hint: 'Past intake — at RRTL, partly certified, or rejected' },
  { id: 'consumed', label: 'Fully consumed', hint: 'All lots closed out — no NT left' },
]

const isoDate = (d: Date) => d.toISOString().slice(0, 10)
const todayIso = () => isoDate(new Date())
const daysAgoIso = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return isoDate(d)
}

function batchHasState(batch: PurchaseBatch, lots: Lot[], beads: { lotId: string }[]): { hasNt: boolean; allConsumed: boolean; hasProgress: boolean } {
  const roots = lots.filter((l) => l.batchId === batch.id && !l.sourceLotId)
  if (roots.length === 0) return { hasNt: false, allConsumed: false, hasProgress: false }
  let hasNt = false
  let allConsumed = true
  let hasProgress = false
  for (const r of roots) {
    const b = lineBreakdown(lots, beads, r)
    if (b.ntRemaining) hasNt = true
    if (!b.consumed) allConsumed = false
    if (b.atRrtl > 0 || b.certified > 0 || b.rejectedVisual > 0 || b.rejectedByRrtl > 0) hasProgress = true
  }
  return { hasNt, allConsumed, hasProgress }
}

function monthKey(iso: string): string {
  return iso.slice(0, 7) // YYYY-MM
}
function monthLabel(key: string): string {
  const d = new Date(`${key}-01T00:00:00`)
  return d.toLocaleString('en-IN', { month: 'long', year: 'numeric' }).toUpperCase()
}

export default function Procurement() {
  const db = useDb()
  const { user, can } = useAuth()
  const showCost = can('costs.view')
  const canDelete = can('reconciliation.approve') // founder-only — matches server gate
  const [tab, setTab] = useState<'batches' | 'vendors'>('batches')
  const [openBatch, setOpenBatch] = useState(false)
  const [editLot, setEditLot] = useState<Lot | null>(null)
  const [editBatch, setEditBatch] = useState<PurchaseBatch | null>(null)
  const [vendorModal, setVendorModal] = useState<{ vendor?: Vendor } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<PurchaseBatch | null>(null)

  // Filter state — defaults to the operational window (last 90 days) so the
  // page stays responsive when the client builds up years of purchase history.
  const [from, setFrom] = useState(() => daysAgoIso(90))
  const [to, setTo] = useState(() => todayIso())
  const [vendorId, setVendorId] = useState('')
  const [storeId, setStoreId] = useState('')
  const [stockFilter, setStockFilter] = useState<StockFilter>('all')
  const [search, setSearch] = useState('')

  // Pre-sort once. Filters apply downstream as memoised computations so even a
  // multi-thousand-batch list stays interactive (the heaviest op is the
  // batch-state classifier which walks lots+beads per batch).
  const allBatches = useMemo(() => [...db.batches].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)), [db.batches])
  const visibleBatches = useMemo(() => {
    const fromOk = from ? from : '0000-00-00'
    const toOk = to ? to : '9999-99-99'
    const q = search.trim().toLowerCase()
    return allBatches.filter((batch) => {
      // Date window — compare on receivedAt (purchase date), the most natural
      // operational axis. createdAt is when the row was entered, not when the
      // goods arrived.
      const day = batch.receivedAt.slice(0, 10)
      if (day < fromOk || day > toOk) return false
      if (vendorId && batch.vendorId !== vendorId) return false
      // Store filter matches if ANY root lot in this batch is at the chosen store.
      if (storeId) {
        const roots = db.lots.filter((l) => l.batchId === batch.id && !l.sourceLotId)
        if (!roots.some((r) => r.locationId === storeId)) return false
      }
      if (stockFilter !== 'all') {
        const { hasNt, allConsumed, hasProgress } = batchHasState(batch, db.lots, db.beads)
        if (stockFilter === 'nt' && !hasNt) return false
        if (stockFilter === 'consumed' && !allConsumed) return false
        // "In progress" = work has started but not yet all consumed and no NT remaining
        if (stockFilter === 'progress' && !(hasProgress && !allConsumed && !hasNt)) return false
      }
      if (q) {
        const vendor = db.vendors.find((v) => v.id === batch.vendorId)
        // Search by vendor name is gated by costs.view — non-founder can search by
      // code only (the vendor name isn't visible to them anyway, so allowing
      // it in the haystack would leak existence via "found N results for X").
      const hay = `${batch.batchCode} ${showCost ? vendor?.name ?? '' : ''} ${vendor?.code ?? ''} ${batch.notes ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allBatches, from, to, vendorId, storeId, stockFilter, search, db.lots, db.beads, db.vendors])

  // Summary stats — recompute against the filtered slice so the chips always
  // reflect what the founder is currently looking at.
  const summary = useMemo(() => {
    let spend = 0, beadsBought = 0, lotsCount = 0
    for (const b of visibleBatches) {
      spend += b.totalValue || 0
      const roots = db.lots.filter((l) => l.batchId === b.id && !l.sourceLotId)
      lotsCount += roots.length
      beadsBought += roots.reduce((s, r) => s + (r.initialQuantity || 0), 0)
    }
    return { count: visibleBatches.length, spend, beadsBought, lotsCount }
  }, [visibleBatches, db.lots])

  // Group filtered batches by YYYY-MM so the list always has scannable
  // anchors when the list is long.
  const groups = useMemo(() => {
    const m = new Map<string, PurchaseBatch[]>()
    for (const b of visibleBatches) {
      const k = monthKey(b.receivedAt)
      const arr = m.get(k) ?? []
      arr.push(b)
      m.set(k, arr)
    }
    return [...m.entries()] // already sorted because input is sorted by receivedAt desc
  }, [visibleBatches])

  // Inward stock only lives at the founder vault (T) or the central warehouse (S);
  // restrict the store filter to those so we don't waste dropdown slots on
  // retail outposts / exhibitions that never receive raw procurement.
  const inwardStores = useMemo(
    () => db.locations.filter((l) => l.type === 'founder_store' || l.type === 'warehouse'),
    [db.locations],
  )

  const hasFilterChanges = from !== daysAgoIso(90) || to !== todayIso() || !!vendorId || !!storeId || stockFilter !== 'all' || !!search.trim()
  const resetFilters = () => { setFrom(daysAgoIso(90)); setTo(todayIso()); setVendorId(''); setStoreId(''); setStockFilter('all'); setSearch('') }
  const setRangeDays = (n: number) => { setFrom(daysAgoIso(n)); setTo(todayIso()) }
  const setThisYear = () => { setFrom(`${new Date().getFullYear()}-01-01`); setTo(todayIso()) }
  const setAllTime = () => { setFrom(''); setTo('') }

  return (
    <div>
      <PageHeader
        title="Procurement"
        subtitle="Inward purchase batches, bulk Rudraksha lots and the vendor master."
        actions={tab === 'batches'
          ? <button className="btn-primary" onClick={() => setOpenBatch(true)}><PackagePlus size={16} /> New procurement</button>
          : showCost
            ? <button className="btn-primary" onClick={() => setVendorModal({})}><Plus size={16} /> Add vendor</button>
            : null}
      />

      <Tabs
        // Vendors tab is super-admin-only — non-founder users see vendor codes
        // throughout the rest of the app but the full master (names + contacts
        // + GSTIN + addresses + notes) stays behind the costs.view gate.
        tabs={[
          { id: 'batches', label: 'Purchase batches', count: allBatches.length },
          ...(showCost ? [{ id: 'vendors' as const, label: 'Vendors', count: db.vendors.length }] : []),
        ]}
        active={tab}
        onChange={(t) => setTab(t as 'batches' | 'vendors')}
      />

      {tab === 'batches' && (
        allBatches.length === 0 ? (
          <Card><EmptyState icon={<PackagePlus size={22} />} title="No procurement yet" hint="Record your first inward batch." action={<button className="btn-primary" onClick={() => setOpenBatch(true)}>New procurement</button>} /></Card>
        ) : (
          <>
            {/* Filter strip + summary — pinned at top so the founder always knows
                what slice they're looking at as the page grows. */}
            <Card className="p-4 mb-3 space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-ink-500 font-semibold"><Filter size={13} /> Narrow by</div>
                <label className="text-sm">
                  <span className="block text-xs text-ink-500 mb-1">From</span>
                  <input type="date" className="input" value={from} max={to || todayIso()} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="text-sm">
                  <span className="block text-xs text-ink-500 mb-1">To</span>
                  <input type="date" className="input" value={to} min={from} max={todayIso()} onChange={(e) => setTo(e.target.value)} />
                </label>
                <label className="text-sm">
                  <span className="block text-xs text-ink-500 mb-1">Vendor</span>
                  <select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                    <option value="">All vendors</option>
                    {db.vendors.map((v) => <option key={v.id} value={v.id}>{showCost && v.name ? `${v.code} · ${v.name}` : v.code}</option>)}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="block text-xs text-ink-500 mb-1">Store</span>
                  <select className="input" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                    <option value="">All stores</option>
                    {inwardStores.map((l) => <option key={l.id} value={l.id}>{l.code === 'T' || l.code === 'S' ? `Store ${l.code}` : l.name}</option>)}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="block text-xs text-ink-500 mb-1">Stock state</span>
                  <select className="input" value={stockFilter} onChange={(e) => setStockFilter(e.target.value as StockFilter)} title={STOCK_FILTERS.find((s) => s.id === stockFilter)?.hint}>
                    {STOCK_FILTERS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
                <label className="text-sm flex-1 min-w-[180px]">
                  <span className="block text-xs text-ink-500 mb-1">Search</span>
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
                    <input
                      type="search"
                      placeholder="Batch code, vendor, note…"
                      className="input pl-7 w-full"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => setRangeDays(30)}>Last 30 days</button>
                <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => setRangeDays(90)}>Last 90 days</button>
                <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={setThisYear}>This year</button>
                <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={setAllTime}>Show all</button>
                {hasFilterChanges && (
                  <button className="chip border border-rose-200 text-rose-600 hover:border-rose-400 inline-flex items-center gap-1" onClick={resetFilters}>
                    <X size={11} /> Clear filters
                  </button>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-1.5 text-xs text-ink-600">
                  <Chip className="bg-brand-50 text-brand-700 font-semibold">{summary.count} batch{summary.count === 1 ? '' : 'es'}</Chip>
                  <Chip className="bg-ink-100 text-ink-600">{summary.lotsCount} lots · {summary.beadsBought} beads</Chip>
                  {showCost && <Chip className="bg-emerald-100 text-emerald-700">{compactInr(summary.spend)} spend</Chip>}
                </div>
              </div>
            </Card>

            {visibleBatches.length === 0 ? (
              <Card className="p-8 text-center text-sm text-ink-500">
                No batches match the current filter. {hasFilterChanges && <button className="text-brand-700 hover:underline ml-1" onClick={resetFilters}>Clear filters</button>}
              </Card>
            ) : (
              <div className="space-y-5">
                {groups.map(([k, batchesInMonth]) => {
                  const monthSpend = batchesInMonth.reduce((s, b) => s + (b.totalValue || 0), 0)
                  return (
                    <section key={k}>
                      <div className="flex items-baseline gap-2 mb-2 sticky top-0 z-10 bg-white/85 backdrop-blur-sm py-1 -mx-1 px-1 rounded">
                        <h3 className="text-[11px] font-bold tracking-widest text-ink-500">{monthLabel(k)}</h3>
                        <span className="text-[11px] text-ink-400">· {batchesInMonth.length} batch{batchesInMonth.length === 1 ? '' : 'es'}{showCost ? ` · ${compactInr(monthSpend)}` : ''}</span>
                      </div>
                      <div className="space-y-3">
                        {batchesInMonth.map((batch) => {
                          const lots = db.lots.filter((l) => l.batchId === batch.id)
                          const roots = lots.filter((l) => !l.sourceLotId)
                          const vendor = db.vendors.find((v) => v.id === batch.vendorId)
                          const state = batchHasState(batch, db.lots, db.beads)
                          const deletable = canDelete && !state.hasProgress && roots.every((r) => r.state === 'uninspected')
                          return (
                            <Card key={batch.id} className="p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <code className="font-semibold text-ink-900">{batch.batchCode}</code>
                                    <Chip className="bg-ink-100 text-ink-600">{vendorLabelOf(vendor, showCost)}</Chip>
                                  </div>
                                  <div className="text-xs text-ink-500 mt-0.5">{formatDate(batch.receivedAt)} · {roots.length ? [...new Set(roots.map((l) => storeLabel(db.locations, l.locationId)))].join(', ') : 'No lots'}</div>
                                </div>
                                <div className="flex items-start gap-2">
                                  <div className="text-right">
                                    {showCost && <div className="text-lg font-bold tabular-nums">{inr(batch.totalValue)}</div>}
                                    <div className="text-xs text-ink-400">{roots.length} lots</div>
                                  </div>
                                  <button className="text-ink-400 hover:text-brand-600 flex items-center gap-1 text-xs font-medium" onClick={() => setEditBatch(batch)}><Pencil size={14} /> Edit</button>
                                  {canDelete && (
                                    <button
                                      className={`flex items-center gap-1 text-xs font-medium ${deletable ? 'text-ink-400 hover:text-rose-600' : 'text-ink-300 cursor-not-allowed'}`}
                                      onClick={() => deletable && setDeleteTarget(batch)}
                                      disabled={!deletable}
                                      title={deletable ? 'Delete this purchase batch' : 'Cannot delete — lots have already moved past intake'}
                                    >
                                      <Trash2 size={14} /> Delete
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {roots.map((root) => {
                                  const b = lineBreakdown(lots, db.beads, root)
                                  // Only show splits that still have stock on hand — fully consumed
                                  // children (passed through to RRTL / certified / vendor-returned)
                                  // would clutter the card without adding actionable info.
                                  const childLots = lots.filter((l) => l.sourceLotId === root.id && l.quantity > 0)
                                  return (
                                    <div key={root.id} className="rounded-xl border border-ink-100 p-2.5">
                                      <div className="flex items-center justify-between">
                                        <span className="font-semibold text-ink-800">{root.varietyName ? root.varietyName : `${root.mukhi} Mukhi`}</span>
                                        {b.consumed
                                          ? <Chip className="bg-emerald-100 text-emerald-700">Consumed</Chip>
                                          : b.ntRemaining ? <Chip className="bg-amber-100 text-amber-700 font-mono">NT</Chip> : null}
                                      </div>
                                      <div className="mt-1 flex items-center gap-2">
                                        <Chip className={root.locationId ? 'bg-ink-100 text-ink-600' : 'bg-amber-100 text-amber-700'}>{storeLabel(db.locations, root.locationId)}</Chip>
                                        <span className="text-xs text-ink-500">bought {b.bought}{showCost && b.linePrice > 0 ? ` · ${inr(b.linePrice)}` : ''}</span>
                                      </div>
                                      {b.uninspected ? (
                                        <div className="mt-2 text-xs text-ink-400 italic">Awaiting visual inspection</div>
                                      ) : (
                                        <div className="mt-2 space-y-0.5 text-xs">
                                          <BreakdownRow label="Inspected (visual)" value={b.inspected} tone="purple" />
                                          {b.rejectedVisual > 0 && <BreakdownRow label="Rejected (visual)" value={b.rejectedVisual} tone="red" />}
                                          <BreakdownRow label="At RRTL" value={b.atRrtl} tone="purple" />
                                          <BreakdownRow label="Certified" value={b.certified} tone="emerald" />
                                          <BreakdownRow label="Rejected by RRTL" value={b.rejectedByRrtl} tone="red" />
                                        </div>
                                      )}
                                      {childLots.length > 0 && (
                                        <div className="mt-1.5 rounded-md bg-sky-50 border border-sky-100 px-2 py-1 text-[10px] text-sky-800">
                                          <span className="font-semibold">Split into {childLots.length} child lot{childLots.length === 1 ? '' : 's'}: </span>
                                          {childLots.map((c, i) => (
                                            <span key={c.id}>
                                              <code title={`${c.quantity} pcs at ${storeLabel(db.locations, c.locationId)}`}>{c.lotCode}</code>
                                              <span className="text-sky-600"> ({c.quantity} pcs)</span>
                                              {i < childLots.length - 1 ? ', ' : ''}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                      <div className="mt-1.5 flex items-center justify-between">
                                        <code className="text-[10px] text-ink-400">{root.lotCode}</code>
                                        {root.state === 'uninspected' && (
                                          <button className="text-xs text-brand-600 hover:underline flex items-center gap-1" onClick={() => setEditLot(root)}><Pencil size={11} /> Update qty / price</button>
                                        )}
                                      </div>
                                    </div>
                                  )
                                })}
                              </div>
                              {batch.notes && <p className="text-xs text-ink-500 mt-2 italic">{batch.notes}</p>}
                            </Card>
                          )
                        })}
                      </div>
                    </section>
                  )
                })}
              </div>
            )}
          </>
        )
      )}

      {tab === 'vendors' && (
        db.vendors.length === 0 ? (
          <Card><EmptyState icon={<Building2 size={22} />} title="No vendors yet" hint="Add your first Rudraksha vendor." action={<button className="btn-primary" onClick={() => setVendorModal({})}>Add vendor</button>} /></Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {db.vendors.map((v) => {
              const batchCount = db.batches.filter((b) => b.vendorId === v.id).length
              const spend = db.batches.filter((b) => b.vendorId === v.id).reduce((s, b) => s + b.totalValue, 0)
              return (
                <Card key={v.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <code className="text-xs font-bold text-brand-600 tracking-wide">{v.code}</code>
                      <div className="font-semibold text-ink-900 truncate">{v.name || <span className="text-ink-400 italic font-normal">Unnamed vendor</span>}</div>
                      {v.contactPerson && <div className="text-xs text-ink-500">{v.contactPerson}</div>}
                    </div>
                    <button className="text-ink-400 hover:text-brand-600 shrink-0" onClick={() => setVendorModal({ vendor: v })}><Pencil size={15} /></button>
                  </div>
                  <Stars value={v.rating ?? 0} />
                  <div className="mt-2 space-y-1 text-xs text-ink-500">
                    {v.phone && <div className="flex items-center gap-1.5"><Phone size={12} />{v.phone}</div>}
                    {v.email && <div className="flex items-center gap-1.5"><Mail size={12} />{v.email}</div>}
                    {v.address && <div className="flex items-center gap-1.5"><MapPin size={12} />{v.address}</div>}
                    {v.gstin && <div>GSTIN: <code>{v.gstin}</code></div>}
                  </div>
                  {v.notes && <p className="text-xs text-ink-400 italic mt-2">{v.notes}</p>}
                  <div className="mt-3 flex items-center justify-between border-t border-ink-100 pt-2 text-xs">
                    <span className="text-ink-500">{batchCount} batch{batchCount !== 1 ? 'es' : ''}</span>
                    {showCost && <span className="font-semibold tabular-nums text-ink-700">{inr(spend)}</span>}
                  </div>
                </Card>
              )
            })}
          </div>
        )
      )}

      {openBatch && <NewBatchModal onClose={() => setOpenBatch(false)} actor={user!.id} onAddVendor={() => setVendorModal({})} />}
      {editLot && <EditLotModal lot={editLot} actor={user!.id} onClose={() => setEditLot(null)} />}
      {editBatch && <EditBatchModal batch={editBatch} actor={user!.id} onClose={() => setEditBatch(null)} />}
      {vendorModal && <VendorModal vendor={vendorModal.vendor} actor={user!.id} onClose={() => setVendorModal(null)} />}
      {deleteTarget && <DeleteBatchModal batch={deleteTarget} actor={user!.id} onClose={() => setDeleteTarget(null)} />}
    </div>
  )
}

function Stars({ value, onChange }: { value: number; onChange?: (n: number) => void }) {
  return (
    <div className="flex gap-0.5 mt-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)} className={`text-base leading-none ${n <= value ? 'text-brand-500' : 'text-ink-200'} ${onChange ? 'cursor-pointer' : 'cursor-default'}`}>★</button>
      ))}
    </div>
  )
}

function NewBatchModal({ onClose, actor, onAddVendor }: { onClose: () => void; actor: string; onAddVendor: () => void }) {
  const db = useDb()
  const { can } = useAuth()
  const showCost = can('costs.view') // only the super admin sees/sets purchase price
  // Inward stock is held only at the founder vault (Store T) or the central warehouse (Store S).
  const storeT = db.locations.find((l) => l.type === 'founder_store')
  const storeS = db.locations.find((l) => l.type === 'warehouse')
  const [vendorId, setVendorId] = useState(db.vendors[0]?.id ?? '')
  const [notes, setNotes] = useState('')
  const blank = (mukhi: number): LotRow => ({ mukhi, store: storeS?.id ?? '', quantity: 0, qtyT: 0, qtyS: 0, purchasePrice: 0 })
  const [rows, setRows] = useState<LotRow[]>([blank(5)])

  // Batch total = sum of each line's purchase price (no quantity multiplication).
  const total = rows.reduce((s, r) => s + (r.purchasePrice || 0), 0)
  const setRow = (i: number, patch: Partial<LotRow>) => setRows((arr) => arr.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))

  const submit = async () => {
    const lots: { mukhi?: number; varietyName?: string; quantity: number; purchasePrice: number; locationId?: string }[] = []
    rows.forEach((r) => {
      const grade = { mukhi: r.varietyName ? undefined : r.mukhi, varietyName: r.varietyName }
      if (r.store === 'split') {
        const qT = r.qtyT || 0, qS = r.qtyS || 0
        const tot = qT + qS
        const price = r.purchasePrice || 0
        const priceT = tot > 0 ? Math.round((price * qT) / tot) : Math.round(price / 2)
        lots.push({ ...grade, quantity: qT, purchasePrice: priceT, locationId: storeT?.id })
        lots.push({ ...grade, quantity: qS, purchasePrice: price - priceT, locationId: storeS?.id })
      } else {
        lots.push({ ...grade, quantity: r.quantity || 0, purchasePrice: r.purchasePrice || 0, locationId: r.store || undefined })
      }
    })
    try {
      await repo.createBatch({ vendorId, receivedByUserId: actor, notes: notes || undefined }, lots, actor)
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not create batch.')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title="Record procurement"
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!vendorId || rows.length === 0} onClick={submit}>Create batch{showCost && total > 0 ? ` · ${inr(total)}` : ''}</button>
      </>}
    >
      <Field label="Vendor Name">
        <div className="flex gap-2">
          <select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            {db.vendors.map((v) => <option key={v.id} value={v.id}>{showCost && v.name ? `${v.code} · ${v.name}` : v.code}</option>)}
          </select>
          <button type="button" className="btn-ghost shrink-0" title="Add new vendor" onClick={onAddVendor}><Plus size={15} /></button>
        </div>
      </Field>

      <div className="label">Lots — each grade line (Mukhi or named variety) goes to its own store. Quantity{showCost ? ' & price' : ''} optional; price is the total for that line.</div>
      <div className="space-y-2 mb-3">
        {rows.map((row, i) => {
          const split = row.store === 'split'
          return (
            <div key={i} className="rounded-xl border border-ink-100 bg-ink-50/40 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <select className="input flex-1" value={gradeSelectValue(row)} onChange={(e) => setRow(i, gradeSelectPatch(e.target.value))}>
                  {Array.from({ length: 21 }, (_, n) => n + 1).map((m) => <option key={`m${m}`} value={`m:${m}`}>{m} Mukhi</option>)}
                  <optgroup label="Named varieties">
                    {NAMED_VARIETIES.map((v) => <option key={`v${v}`} value={`v:${v}`}>{v}</option>)}
                  </optgroup>
                </select>
                <select className="input flex-1" value={row.store} onChange={(e) => setRow(i, { store: e.target.value })}>
                  {storeS && <option value={storeS.id}>Store S — Warehouse</option>}
                  {storeT && <option value={storeT.id}>Store T — Founder Vault</option>}
                  <option value="split">Split across T &amp; S</option>
                  <option value="">Assign store later</option>
                </select>
                <button className="shrink-0 px-1 text-ink-400 hover:text-red-600 grid place-items-center" title="Remove line" onClick={() => setRows((a) => a.filter((_, idx) => idx !== i))}><Trash2 size={16} /></button>
              </div>
              <div className="flex items-end gap-2">
                {split ? (
                  <>
                    <label className="flex-1 text-[11px] font-medium text-ink-500">Store T qty<input type="number" min={0} className="input mt-0.5" value={row.qtyT || ''} onChange={(e) => setRow(i, { qtyT: Number(e.target.value) })} /></label>
                    <label className="flex-1 text-[11px] font-medium text-ink-500">Store S qty<input type="number" min={0} className="input mt-0.5" value={row.qtyS || ''} onChange={(e) => setRow(i, { qtyS: Number(e.target.value) })} /></label>
                  </>
                ) : (
                  <label className="flex-1 text-[11px] font-medium text-ink-500">Quantity (optional)<input type="number" min={0} className="input mt-0.5" value={row.quantity || ''} onChange={(e) => setRow(i, { quantity: Number(e.target.value) })} /></label>
                )}
                {showCost && <label className="flex-1 text-[11px] font-medium text-ink-500">Price — total{split ? ', split by qty' : ''}<input type="number" min={0} className="input mt-0.5" value={row.purchasePrice || ''} onChange={(e) => setRow(i, { purchasePrice: Number(e.target.value) })} placeholder="₹ for this line" /></label>}
              </div>
            </div>
          )
        })}
      </div>
      <button className="btn-ghost text-sm" onClick={() => setRows((a) => [...a, blank(6)])}><Plus size={15} /> Add lot</button>

      <Field label="Notes"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shipment reference, condition…" /></Field>
    </Modal>
  )
}

function EditLotModal({ lot, actor, onClose }: { lot: Lot; actor: string; onClose: () => void }) {
  const { can } = useAuth()
  const showCost = can('costs.view')
  const [quantity, setQuantity] = useState(lot.quantity || 0)
  const [purchasePrice, setPurchasePrice] = useState(lot.purchasePrice || 0)
  const save = async () => {
    try {
      await repo.updateLot(lot.id, showCost ? { quantity, purchasePrice } : { quantity }, actor)
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not update lot.')
    }
  }
  return (
    <Modal
      open onClose={onClose}
      title={`Update ${lot.varietyName ? lot.varietyName : `${lot.mukhi} Mukhi`} · ${lot.lotCode}`}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save}>Save</button>
      </>}
    >
      <p className="text-sm text-ink-500 mb-3">Counted the bulk lot? Record the actual quantity{showCost ? ' and purchase price' : ''} here.</p>
      <div className={`grid ${showCost ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
        <Field label="Counted quantity"><input type="number" min={0} className="input" value={quantity || ''} onChange={(e) => setQuantity(Number(e.target.value))} placeholder="e.g. 168" /></Field>
        {showCost && <Field label="Purchase price (total)"><input type="number" min={0} className="input" value={purchasePrice || ''} onChange={(e) => setPurchasePrice(Number(e.target.value))} placeholder="₹ total for this lot" /></Field>}
      </div>
    </Modal>
  )
}

interface WLot { id?: string; lotCode?: string; mukhi?: number; varietyName?: string; quantity: number; purchasePrice: number; state?: LotState; store: string }

function EditBatchModal({ batch, actor, onClose }: { batch: PurchaseBatch; actor: string; onClose: () => void }) {
  const db = useDb()
  const { can } = useAuth()
  const showCost = can('costs.view')
  const storeT = db.locations.find((l) => l.type === 'founder_store')
  const storeS = db.locations.find((l) => l.type === 'warehouse')
  const existing = db.lots.filter((l) => l.batchId === batch.id)
  const [vendorId, setVendorId] = useState(batch.vendorId)
  const [receivedAt, setReceivedAt] = useState(batch.receivedAt.slice(0, 10))
  const [notes, setNotes] = useState(batch.notes ?? '')
  const [lots, setLots] = useState<WLot[]>(existing.map((l) => ({ id: l.id, lotCode: l.lotCode, mukhi: l.mukhi, varietyName: l.varietyName, quantity: l.quantity, purchasePrice: l.purchasePrice, state: l.state, store: l.locationId })))
  const [removedIds, setRemovedIds] = useState<string[]>([])
  const [err, setErr] = useState('')

  const setLot = (i: number, patch: Partial<WLot>) => setLots((arr) => arr.map((l, idx) => (idx === i ? { ...l, ...patch } : l)))
  const removeRow = (i: number) => {
    const row = lots[i]
    if (row.id && row.state && row.state !== 'uninspected') { setErr('Only uninspected lots can be removed.'); return }
    if (row.id) setRemovedIds((r) => [...r, row.id!])
    setLots((arr) => arr.filter((_, idx) => idx !== i))
    setErr('')
  }

  const save = async () => {
    try {
      await repo.updateBatch(batch.id, { vendorId, receivedAt: new Date(receivedAt).toISOString(), notes }, actor)
      let blocked = ''
      for (const id of removedIds) { const r = await repo.removeLot(id, actor); if (!r.ok) blocked = r.error ?? 'Could not remove a lot.' }
      for (const l of lots) {
        const grade = { mukhi: l.varietyName ? undefined : l.mukhi, varietyName: l.varietyName }
        if (l.id) {
          if (l.state === 'uninspected') {
            await repo.updateLot(l.id, showCost ? { ...grade, quantity: l.quantity, purchasePrice: l.purchasePrice, locationId: l.store } : { ...grade, quantity: l.quantity, locationId: l.store }, actor)
          }
        } else {
          await repo.addLotToBatch(batch.id, { ...grade, quantity: l.quantity, purchasePrice: showCost ? l.purchasePrice : 0, locationId: l.store || undefined }, actor)
        }
      }
      if (blocked) { setErr(blocked); return }
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save changes.')
    }
  }

  return (
    <Modal open onClose={onClose} wide title={`Edit ${batch.batchCode}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!vendorId} onClick={save}>Save changes</button>
    </>}>
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 mb-3">{err}</div>}
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Vendor Name">
          <select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            {db.vendors.map((v) => <option key={v.id} value={v.id}>{showCost && v.name ? `${v.code} · ${v.name}` : v.code}</option>)}
          </select>
        </Field>
        <Field label="Received date"><input type="date" className="input" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} /></Field>
        <Field label="Batch code"><input className="input bg-ink-50 text-ink-400" value={batch.batchCode} disabled /></Field>
      </div>

      <div className="label">Lots — each line has its own store; uninspected lots are editable, inspected/certified lots are locked</div>
      <div className="grid grid-cols-12 gap-2 px-1 mb-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">
        <div className={showCost ? 'col-span-2' : 'col-span-3'}>Grade</div>
        <div className="col-span-3">Store</div>
        <div className="col-span-2">Qty</div>
        {showCost && <div className="col-span-2">Price</div>}
        <div className="col-span-2">Status</div>
        <div className="col-span-1" />
      </div>
      <div className="space-y-2 mb-3">
        {lots.map((lot, i) => {
          const locked = !!(lot.id && lot.state && lot.state !== 'uninspected')
          return (
            <div key={lot.id ?? `new-${i}`} className="grid grid-cols-12 gap-2 items-center">
              <select className={`input disabled:bg-ink-50 disabled:text-ink-400 ${showCost ? 'col-span-2' : 'col-span-3'}`} disabled={locked} value={gradeSelectValue(lot)} onChange={(e) => setLot(i, gradeSelectPatch(e.target.value))}>
                {Array.from({ length: 21 }, (_, n) => n + 1).map((m) => <option key={`m${m}`} value={`m:${m}`}>{m} Mukhi</option>)}
                <optgroup label="Named varieties">
                  {NAMED_VARIETIES.map((v) => <option key={`v${v}`} value={`v:${v}`}>{v}</option>)}
                </optgroup>
              </select>
              {locked ? (
                <div className="col-span-3"><Chip className="bg-ink-100 text-ink-600">{storeLabel(db.locations, lot.store)}</Chip></div>
              ) : (
                <select className="input col-span-3" value={lot.store} onChange={(e) => setLot(i, { store: e.target.value })}>
                  {storeS && <option value={storeS.id}>Store S</option>}
                  {storeT && <option value={storeT.id}>Store T</option>}
                  <option value="">Assign later</option>
                </select>
              )}
              <input type="number" min={0} className="input col-span-2 disabled:bg-ink-50 disabled:text-ink-400" disabled={locked} value={lot.quantity || ''} onChange={(e) => setLot(i, { quantity: Number(e.target.value) })} />
              {showCost && <input type="number" min={0} className="input col-span-2 disabled:bg-ink-50 disabled:text-ink-400" disabled={locked} value={lot.purchasePrice || ''} onChange={(e) => setLot(i, { purchasePrice: Number(e.target.value) })} />}
              <div className="col-span-2">
                {lot.state ? <Chip className={lotStateMeta(lot.state).chip}>{lotStateMeta(lot.state).label}</Chip> : <Chip className="bg-emerald-100 text-emerald-700">new</Chip>}
              </div>
              <button className="col-span-1 text-ink-400 hover:text-red-600 grid place-items-center disabled:opacity-30" disabled={locked} onClick={() => removeRow(i)}><Trash2 size={16} /></button>
            </div>
          )
        })}
      </div>
      <button className="btn-ghost text-sm" onClick={() => setLots((a) => [...a, { mukhi: 6, quantity: 0, purchasePrice: 0, store: storeS?.id ?? '' }])}><Plus size={15} /> Add lot</button>

      <Field label="Notes"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shipment reference, condition…" /></Field>
    </Modal>
  )
}

function VendorModal({ vendor, actor, onClose }: { vendor?: Vendor; actor: string; onClose: () => void }) {
  const [form, setForm] = useState({
    name: vendor?.name ?? '', contactPerson: vendor?.contactPerson ?? '', phone: vendor?.phone ?? '',
    email: vendor?.email ?? '', address: vendor?.address ?? '', gstin: vendor?.gstin ?? '',
    rating: vendor?.rating ?? 0, notes: vendor?.notes ?? '',
  })
  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }))
  const [err, setErr] = useState('')

  const submit = async () => {
    const payload = {
      name: form.name.trim(),
      contactPerson: form.contactPerson || undefined,
      phone: form.phone || undefined,
      email: form.email || undefined,
      address: form.address || undefined,
      gstin: form.gstin || undefined,
      rating: form.rating || undefined,
      notes: form.notes || undefined,
    }
    try {
      if (vendor) await repo.updateVendor(vendor.id, payload, actor)
      else await repo.createVendor(payload, actor)
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save vendor.')
    }
  }

  const remove = async () => {
    if (!vendor) return
    if (!confirm(`Delete vendor “${vendor.name}”? This cannot be undone.`)) return
    const r = await repo.deleteVendor(vendor.id, actor)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Could not delete vendor.')
  }

  return (
    <Modal
      open onClose={onClose} wide
      title={vendor ? `Edit vendor — ${vendor.name}` : 'Add vendor'}
      footer={<>
        {vendor && <button className="btn-danger mr-auto" onClick={remove}>Delete</button>}
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={submit}>{vendor ? 'Save changes' : 'Add vendor'}</button>
      </>}
    >
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 mb-3">{err}</div>}
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Vendor name (optional)"><input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Himalayan Rudraksha Traders" /></Field>
        <Field label="Vendor code" hint={vendor ? 'Unique code used across inventory labelling' : 'Auto-assigned on save (VND-…)'}>
          <input className="input bg-ink-50 text-ink-500 font-mono" value={vendor?.code ?? 'Auto-assigned'} disabled />
        </Field>
        <Field label="Contact person"><input className="input" value={form.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} /></Field>
        <Field label="Phone"><input className="input" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+91 …" /></Field>
        <Field label="Email"><input className="input" value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="GSTIN"><input className="input" value={form.gstin} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} /></Field>
        <Field label="Rating"><Stars value={form.rating} onChange={(n) => set({ rating: n })} /></Field>
      </div>
      <Field label="Address"><input className="input" value={form.address} onChange={(e) => set({ address: e.target.value })} placeholder="City, Country" /></Field>
      <Field label="Notes"><textarea className="input" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Sourcing strengths, payment terms…" /></Field>
    </Modal>
  )
}

function DeleteBatchModal({ batch, actor, onClose }: { batch: PurchaseBatch; actor: string; onClose: () => void }) {
  const db = useDb()
  const { can } = useAuth()
  const showCost = can('costs.view')
  const vendor = db.vendors.find((v) => v.id === batch.vendorId)
  const lots = db.lots.filter((l) => l.batchId === batch.id && !l.sourceLotId)
  const beadCount = lots.reduce((s, l) => s + (l.initialQuantity || 0), 0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setErr(null)
    const r = await repo.deleteBatch(batch.id, actor)
    setBusy(false)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Could not delete batch.')
  }

  return (
    <Modal open title="Delete purchase batch" onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-danger" onClick={submit} disabled={busy}>
            <Trash2 size={14} /> {busy ? 'Deleting…' : 'Delete batch'}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-100 p-3 text-rose-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold">This cannot be undone.</div>
            <div className="text-xs mt-0.5">The batch, its lots, and the inward Movement rows will be permanently removed. The action is logged in the Audit Log for the trail.</div>
          </div>
        </div>
        <div className="rounded-xl bg-ink-50 p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <code className="font-semibold text-ink-900">{batch.batchCode}</code>
            {showCost && <span className="text-base font-bold tabular-nums">{inr(batch.totalValue)}</span>}
          </div>
          <div className="text-xs text-ink-500">{vendorLabelOf(vendor, showCost)} · {formatDate(batch.receivedAt)}</div>
          <div className="text-xs text-ink-500">{lots.length} lot{lots.length === 1 ? '' : 's'} · {beadCount} beads bought</div>
          {batch.notes && <div className="text-xs text-ink-500 italic">"{batch.notes}"</div>}
        </div>
        <p className="text-xs text-ink-500">
          Server will refuse the delete if any lot has progressed past intake (inspected, at RRTL, certified, or rejected) or if beads have been minted. In that case, use <strong>Edit</strong> on the batch instead.
        </p>
        {err && <div className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2">{err}</div>}
      </div>
    </Modal>
  )
}
