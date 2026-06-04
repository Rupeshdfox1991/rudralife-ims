import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Sparkles, TrendingUp, Boxes, Users as UsersIcon, FlaskConical, Download, ScanLine, Package, BadgeCheck, Replace, Send, ShoppingCart, MapPin, X, Lock, History, Hourglass, Filter, Receipt, Unlink, Target, Route as RouteIcon, ChevronRight, ChevronDown, MessageSquare } from 'lucide-react'
import { useDb } from '@/data/store'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Tabs } from '@/components/ui'
import { BarChartCard, DonutCard } from '@/components/Charts'
import { inr, compactInr, formatDate, formatDateTime } from '@/lib/format'
import { BEAD_STATE_META } from '@/lib/stateMachine'
import { beadMatches } from '@/lib/search'
import type { Bead, BeadState, Database } from '@/lib/types'
import { inventoryStats, salesStats, riskStats, customerStats, operationalStats, locationStock, userName, userHasRole, locationName, locationDisplayName, testingActivity, beadPassport, agedStockReport, ageAtSaleHistogram, soldBeadsReport, brokenProductsReport, customerMukhiAffinity, customerGeoSegments, beadMovements, exhibitionLabel, recommendersWithFeedbackStats, feedbackStatsForUser, BEAD_MOVEMENT_META, AGE_BUCKETS_META, type BeadPassport, type AgeBucketKey, type BeadMovementStatus, type BeadMovementRow, type CustomerAffinityRow, type CustomerGeoRow } from '@/lib/selectors'
import { countryFromPhone } from '@/components/PhoneInput'
import { Globe } from 'lucide-react'
import { computeInsights, type Severity } from '@/lib/insights'

const SEV: Record<Severity, string> = { info: 'bg-sky-100 text-sky-700', warn: 'bg-amber-100 text-amber-700', critical: 'bg-red-100 text-red-700' }

export default function Reports() {
  const db = useDb()
  const [tab, setTab] = useState<'inventory' | 'sales' | 'risk' | 'customers' | 'ops' | 'testing' | 'passport' | 'broken' | 'affinity' | 'movements' | 'recommenders'>('inventory')
  const inv = inventoryStats(db)
  const sales = salesStats(db)
  const risk = riskStats(db)
  const cust = customerStats(db)
  const ops = operationalStats(db)
  const insights = computeInsights(db)

  const stateData = (Object.keys(BEAD_STATE_META) as BeadState[]).map((s) => ({ key: BEAD_STATE_META[s].label, value: inv.byState[s] ?? 0 })).filter((d) => d.value > 0)

  return (
    <div>
      <PageHeader title="Reports & Intelligence" subtitle="Inventory, sales, risk, customer and operational analytics — with AI insights." />

      {/* AI insights */}
      <Card className="p-4 mb-4 bg-gradient-to-br from-brand-50 to-white border-brand-100">
        <div className="flex items-center gap-2 mb-3"><Sparkles size={18} className="text-brand-600" /><span className="font-semibold text-ink-900">AI Insights</span><Chip className="bg-brand-100 text-brand-700">{insights.length}</Chip></div>
        <div className="grid sm:grid-cols-2 gap-2">
          {insights.map((ins) => (
            <div key={ins.id} className="rounded-xl border border-ink-100 bg-white p-3">
              <div className="flex items-center gap-2">
                <Chip className={SEV[ins.severity]}>{ins.category.replace('_', ' ')}</Chip>
                <span className="text-sm font-semibold text-ink-900">{ins.title}</span>
              </div>
              <div className="text-xs text-ink-500 mt-1">{ins.detail}</div>
            </div>
          ))}
        </div>
      </Card>

      <Tabs
        tabs={[
          { id: 'inventory', label: 'Inventory' },
          { id: 'sales', label: 'Sales' },
          { id: 'risk', label: 'Risk' },
          { id: 'customers', label: 'Customers' },
          { id: 'ops', label: 'Operational' },
          { id: 'testing', label: 'RRTL Testing' },
          { id: 'passport', label: 'Bead Passport' },
          { id: 'movements', label: 'Bead Movements' },
          { id: 'broken', label: 'Broken Products' },
          { id: 'affinity', label: 'Customer Affinity' },
          { id: 'recommenders', label: 'Recommender Performance' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'inventory' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <Card className="p-4"><Title icon={<Boxes size={15} />}>By lifecycle state</Title><BarChartCard data={stateData} /></Card>
          <Card className="p-4"><Title icon={<Boxes size={15} />}>Stock value by location</Title><DonutCard data={locationStock(db).filter((l) => l.value > 0).map((l) => ({ key: l.location.code, value: l.value }))} money /></Card>
          <Card className="p-4 lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Metric label="Total beads" value={inv.totalBeads} />
            <Metric label="Sellable value" value={compactInr(inv.sellableValue)} />
            <Metric label="High-value holdings" value={compactInr(inv.highValueAmount)} />
            <Metric label="Aging stock" value={inv.agingCount} />
          </Card>
        </div>
      )}

      {tab === 'sales' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <Card className="p-4"><Title icon={<TrendingUp size={15} />}>Revenue by Mukhi</Title><BarChartCard data={sales.byMukhi} money /></Card>
          <Card className="p-4"><Title icon={<TrendingUp size={15} />}>Revenue by recommender</Title><BarChartCard data={sales.byRecommender.map((r) => ({ key: userName(db, r.key).split(' ')[0], value: r.value }))} money /></Card>
          <Card className="p-4 lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Metric label="Revenue" value={compactInr(sales.revenue)} />
            <Metric label="Collected" value={compactInr(sales.collected)} />
            <Metric label="Dues" value={compactInr(sales.dues)} />
            <Metric label="Combo vs loose" value={`${compactInr(sales.comboRevenue)} / ${compactInr(sales.looseRevenue)}`} />
          </Card>
        </div>
      )}

      {tab === 'risk' && (
        <Card className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Metric label="Missing beads" value={risk.missingCount} tone="bad" />
          <Metric label="Broken / damaged" value={risk.brokenCount} tone="bad" />
          <Metric label="Value at risk" value={inr(risk.lossValue)} tone="bad" />
          <Metric label="Open discrepancies" value={risk.openDiscrepancies} tone="warn" />
          <Metric label="Edited bills" value={risk.editedBills} tone="warn" />
          <Metric label="Pending cheques" value={risk.pendingCheques} tone="warn" />
        </Card>
      )}

      {tab === 'customers' && (
        <div className="space-y-4">
          {/* Stat tiles — moved above the LTV card so the LTV leaderboard is the
              prominent visual when the founder opens this tab. */}
          <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Metric label="Total customers" value={cust.total} />
            <Metric label="VIP" value={cust.vip} />
            <Metric label="Repeat buyers" value={cust.repeat} />
            <Metric label="Negative feedback" value={cust.negative} tone="warn" />
          </Card>

          {/* Prominent LTV card — chart on the left, ranked leaderboard with
              click-through to the customer ledger on the right. Same content
              the Dashboard surfaces, but with the full top-10 list here. */}
          <Card className="p-4">
            <div className="flex items-center justify-between mb-3">
              <Title icon={<UsersIcon size={15} />}>Top customers by lifetime value</Title>
              <Link to="/customers" className="text-xs text-brand-700 hover:underline">All customers →</Link>
            </div>
            {cust.ltv.filter((x) => x.spend > 0).length === 0 ? (
              <div className="text-sm text-ink-400">No sales yet.</div>
            ) : (
              <div className="grid lg:grid-cols-5 gap-4">
                <div className="lg:col-span-3">
                  <BarChartCard data={cust.ltv.filter((x) => x.spend > 0).slice(0, 10).map((x) => ({ key: x.customer.name.split(' ').slice(0, 2).join(' '), value: x.spend }))} money height={260} />
                </div>
                <div className="lg:col-span-2 space-y-1.5">
                  {cust.ltv.filter((x) => x.spend > 0).slice(0, 10).map((x, i) => {
                    const dueTotal = db.sales.filter((s) => s.customerId === x.customer.id && s.kind !== 'credit_note').reduce((acc, sx) => acc + sx.dueTotal, 0)
                    return (
                      <Link key={x.customer.id} to={`/customers/${x.customer.id}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-brand-50">
                        <span className={`grid place-items-center h-6 w-6 rounded-full text-[11px] font-bold ${i === 0 ? 'bg-amber-100 text-amber-700' : i === 1 ? 'bg-ink-100 text-ink-600' : i === 2 ? 'bg-orange-100 text-orange-700' : 'bg-ink-50 text-ink-500'}`}>{i + 1}</span>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium text-ink-800 truncate">{x.customer.name}</div>
                          <div className="text-[11px] text-ink-500">{x.orders} order{x.orders === 1 ? '' : 's'}{dueTotal > 0 ? ` · ${inr(dueTotal)} due` : ''}</div>
                        </div>
                        <div className="text-sm font-bold text-ink-900 tabular-nums shrink-0">{inr(x.spend)}</div>
                      </Link>
                    )
                  })}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'ops' && (
        <Card className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Metric label="Awaiting certification" value={ops.pendingCert} />
          <Metric label="Uninspected" value={ops.uninspected} />
          <Metric label="Transfers in transit" value={ops.pendingTransfers} />
          <Metric label="Bills with dues" value={ops.pendingDues} />
          <Metric label="Cheques to deposit" value={ops.pendingCheques} />
          <Metric label="Feedback pending" value={ops.pendingFeedback} />
        </Card>
      )}

      {tab === 'testing' && <TestingPanel db={db} />}
      {tab === 'passport' && <PassportPanel db={db} />}
      {tab === 'movements' && <MovementsPanel db={db} />}
      {tab === 'broken' && <BrokenProductsPanel db={db} />}
      {tab === 'affinity' && <AffinityPanel db={db} />}
      {tab === 'recommenders' && <RecommenderPerformancePanel db={db} />}
    </div>
  )
}

// ============================================================================
// Broken Products — every Combination that's been broken back into its
// components, with the live fate of each component (sold / on-site / returned
// to Mumbai). Pairs with the in-page "Where did it go?" panel on /combinations
// to give the founder both per-product detail AND a date-filterable ledger.
// ============================================================================
export function BrokenProductsPanel({ db }: { db: Database }) {
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [brokenByUserId, setBrokenByUserId] = useState('')

  const report = useMemo(() => brokenProductsReport(db, {
    from: from || undefined,
    to: to || undefined,
    brokenByUserId: brokenByUserId || undefined,
  }), [db, from, to, brokenByUserId])

  const preset = (days: number) => {
    const d = new Date()
    d.setDate(d.getDate() - days)
    setFrom(d.toISOString().slice(0, 10))
    setTo(today)
  }
  const rangeLabel = from || to ? `${from ? formatDate(from) : 'start'} → ${to ? formatDate(to) : 'today'}` : 'All time'
  const hasFilters = !!(from || to || brokenByUserId)

  const breakers = useMemo(() => {
    const ids = new Set(db.combinations.filter((c) => c.brokenInfo?.brokenByUserId).map((c) => c.brokenInfo!.brokenByUserId))
    return db.users.filter((u) => ids.has(u.id))
  }, [db.combinations, db.users])

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-ink-500 font-semibold"><Filter size={13} /> Narrow by</div>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">From</span>
            <input type="date" className="input" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">To</span>
            <input type="date" className="input" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Broken by</span>
            <select className="input" value={brokenByUserId} onChange={(e) => setBrokenByUserId(e.target.value)}>
              <option value="">All</option>
              {breakers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(30)}>Last 30 days</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(90)}>Last 90 days</button>
            {hasFilters && (
              <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(''); setTo(''); setBrokenByUserId('') }}>Clear filters</button>
            )}
          </div>
        </div>
        <div className="text-xs text-ink-400">Showing broken products for <strong className="text-ink-600">{rangeLabel}</strong>.</div>
      </Card>

      {/* Summary */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Products broken" value={report.count} />
        <Metric label="Components released" value={report.totalComponents} />
        <Metric label="Components sold" value={report.totalSold} />
        <Metric label="Back at Mumbai" value={report.totalInMumbai} sub={report.totalOnSite ? `${report.totalOnSite} still on-site at exhibitions` : undefined} />
      </Card>

      {/* List */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm">
          {report.count} broken product{report.count === 1 ? '' : 's'}
        </div>
        {report.rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-ink-400">
            No broken products in this range — components from broken products will surface here with their live fate (sold / on-site / returned to Mumbai).
          </div>
        ) : (
          <div className="divide-y divide-ink-100">
            {report.rows.map((r) => <BrokenProductRow key={r.combo.id} db={db} row={r} />)}
          </div>
        )}
      </Card>
    </div>
  )
}

function BrokenProductRow({ db, row }: { db: Database; row: ReturnType<typeof brokenProductsReport>['rows'][number] }) {
  const exhibition = row.exhibitionId ? db.exhibitions.find((e) => e.id === row.exhibitionId) : undefined
  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Unlink size={14} className="text-rose-600" />
          <code className="font-semibold text-ink-900">{row.combo.code}</code>
          <span className="text-sm font-medium text-ink-800">{row.combo.title}</span>
          {row.combo.barcode && <code className="text-[11px] text-ink-400">{row.combo.barcode}</code>}
          {exhibition && <Chip className="bg-emerald-50 text-emerald-700">{exhibitionLabel(exhibition)}</Chip>}
        </div>
        <div className="text-right">
          <div className="text-xs text-ink-500">Broken {row.brokenAt ? formatDateTime(row.brokenAt) : '—'}</div>
          <div className="text-xs text-ink-500">by <strong className="text-ink-700">{userName(db, row.brokenByUserId)}</strong></div>
        </div>
      </div>
      {row.reason && <div className="text-xs text-ink-600 italic mb-2">"{row.reason}"</div>}
      <div className="flex flex-wrap gap-1.5 mb-2">
        <Chip className="bg-ink-100 text-ink-600">{row.componentCount} components</Chip>
        {row.soldCount > 0 && <Chip className="bg-ink-200 text-ink-700">{row.soldCount} sold</Chip>}
        {row.onSiteCount > 0 && <Chip className="bg-sky-100 text-sky-700">{row.onSiteCount} on-site</Chip>}
        {row.inMumbaiCount > 0 && <Chip className="bg-emerald-100 text-emerald-700">{row.inMumbaiCount} at Mumbai</Chip>}
        {row.recombinedCount > 0 && <Chip className="bg-violet-100 text-violet-700">{row.recombinedCount} re-combined</Chip>}
        {row.otherCount > 0 && <Chip className="bg-rose-100 text-rose-700">{row.otherCount} missing/broken</Chip>}
      </div>
      {/* Component-level detail (collapsed visually — small rows). */}
      <div className="rounded-lg bg-ink-50 divide-y divide-ink-100">
        {row.components.map((c) => {
          const meta = BEAD_STATE_META[c.bead.state]
          const sale = c.saleId ? db.sales.find((s) => s.id === c.saleId) : undefined
          return (
            <div key={c.bead.id} className="px-3 py-1.5 text-xs flex flex-wrap items-center gap-x-2 gap-y-1">
              <code className="font-semibold text-ink-800">{c.bead.barcode ?? c.bead.id}</code>
              <span className="text-ink-500">{c.bead.mukhi}M · {c.bead.sizeTier}</span>
              {meta && <Chip className={meta.chip}>{meta.label}</Chip>}
              <span className="text-ink-500 flex items-center gap-1"><MapPin size={11} className="text-ink-400" /> {locationDisplayName(db, c.bead.locationId)}</span>
              {sale && <Link to={`/bills/${sale.id}`} className="font-medium text-brand-700 hover:underline">{sale.billNo}</Link>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ============================================================================
// Bead Passport — scan a barcode to see the full lifecycle of a single bead:
// source lot, procurement, RRTL test, every move, conversions, and final sale
// (or current location if still in stock). Vendor identity is shown only to
// the founder/super admin — exposed elsewhere as the `costs.view` permission
// since vendor relationships are commercially sensitive.
// ============================================================================
export function PassportPanel({ db }: { db: Database }) {
  const { can } = useAuth()
  const canSeeVendor = can('costs.view')
  const [mode, setMode] = useState<'single' | 'aged' | 'sold'>('single')
  // Deep-link support: when the panel is opened from another surface with
  // `?q=<barcode>` (e.g. the "View passport" link on a broken-combination
  // detail, the Away-From-Mumbai report row, or any future cross-link), pull
  // the barcode out of the URL and seed the query so the passport loads
  // immediately instead of dropping the user on a blank Reports landing page.
  const [searchParams] = useSearchParams()
  const initialQuery = searchParams.get('q') ?? ''
  const [query, setQuery] = useState(initialQuery)
  // If the URL changes (back/forward or another in-app deep link to the
  // passport panel without unmounting), re-seed the field so the displayed
  // bead matches the latest URL.
  useEffect(() => {
    const q = searchParams.get('q') ?? ''
    if (q) { setQuery(q); setMode('single') }
  }, [searchParams])

  const exact = useMemo(() => {
    const q = query.trim()
    if (!q) return undefined
    return db.beads.find((b) => b.barcode.toLowerCase() === q.toLowerCase())
  }, [db.beads, query])

  const suggestions = useMemo(() => {
    const q = query.trim()
    if (!q || exact) return []
    return db.beads.filter((b) => beadMatches(db, b, q)).slice(0, 6)
  }, [db, query, exact])

  const passport = useMemo(() => (exact ? beadPassport(db, exact.id) : undefined), [db, exact])

  // When the founder drills into a bead from the aged-stock dashboard we set the
  // query AND flip back to single-bead mode so the passport renders in place.
  const openBeadInPassport = (barcode: string) => { setQuery(barcode); setMode('single') }

  return (
    <div className="space-y-4">
      {/* Mode toggle — single bead (Mode 1) / aged stock (Mode 2) / sold beads (Mode 3). */}
      <div className="inline-flex gap-1 bg-ink-100 rounded-xl p-1 text-sm flex-wrap">
        <button onClick={() => setMode('single')} className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 ${mode === 'single' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}>
          <ScanLine size={14} /> Single bead
        </button>
        <button onClick={() => setMode('aged')} className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 ${mode === 'aged' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}>
          <Hourglass size={14} /> Aged stock
        </button>
        <button onClick={() => setMode('sold')} className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 ${mode === 'sold' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}>
          <Receipt size={14} /> Sold beads
        </button>
      </div>

      {mode === 'aged' && <AgedStockMode db={db} openBead={openBeadInPassport} />}
      {mode === 'sold' && <AllSoldMode db={db} openBead={openBeadInPassport} />}
      {mode === 'single' && <SingleBeadMode db={db} query={query} setQuery={setQuery} exact={exact} passport={passport} canSeeVendor={canSeeVendor} />}
    </div>
  )
}

function SingleBeadMode({ db, query, setQuery, exact, passport, canSeeVendor }: { db: Database; query: string; setQuery: (q: string) => void; exact: Bead | undefined; passport: BeadPassport | undefined; canSeeVendor: boolean }) {
  const suggestions = useMemo(() => {
    const q = query.trim()
    if (!q || exact) return []
    return db.beads.filter((b) => beadMatches(db, b, q)).slice(0, 6)
  }, [db, query, exact])

  return (
    <div className="space-y-4">
      {/* Search */}
      <Card className="p-4">
        <div className="flex items-center gap-2">
          <ScanLine size={16} className="text-ink-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Scan or type a bead barcode (e.g. RUD5MXLC20260200001)"
            className="input flex-1 font-mono"
          />
          {query && (
            <button className="btn-ghost" onClick={() => setQuery('')} aria-label="Clear">
              <X size={15} />
            </button>
          )}
        </div>
        <div className="text-xs text-ink-400 mt-2">
          Returns the full provenance + age of any certified bead — from procurement to customer.
        </div>

        {/* Partial matches */}
        {suggestions.length > 0 && (
          <div className="mt-3 border-t border-ink-100 pt-3">
            <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-400 mb-2">
              {suggestions.length} match{suggestions.length === 1 ? '' : 'es'} — click to open
            </div>
            <div className="grid sm:grid-cols-2 gap-1.5">
              {suggestions.map((b) => (
                <button
                  key={b.id}
                  className="text-left rounded-lg border border-ink-100 px-3 py-2 hover:border-brand-400 hover:bg-brand-50"
                  onClick={() => setQuery(b.barcode)}
                >
                  <code className="text-xs font-semibold text-ink-800">{b.barcode}</code>
                  <div className="text-xs text-ink-500">{b.mukhi}M · {b.sizeTier} · {BEAD_STATE_META[b.state].label}</div>
                </button>
              ))}
            </div>
          </div>
        )}
        {query && !exact && suggestions.length === 0 && (
          <div className="mt-3 text-sm text-ink-500">No bead matches that barcode.</div>
        )}
      </Card>

      {/* Passport */}
      {passport && <PassportView db={db} p={passport} canSeeVendor={canSeeVendor} />}
      {!query && (
        <Card className="p-8 text-center text-sm text-ink-500">
          Scan a bead's barcode above to see its lifecycle, source lot, RRTL test, conversions, and sale.
        </Card>
      )}
    </div>
  )
}

function PassportView({ db, p, canSeeVendor }: { db: Database; p: BeadPassport; canSeeVendor: boolean }) {
  const { bead, certificate, sourceLot, rootLot, batch, vendor, conversions, sale, customer } = p
  const stateMeta = BEAD_STATE_META[bead.state]
  const isSold = !!sale

  // Build the chronological event list. Each event has an icon, color, headline, date, detail.
  // Order: procurement → inspection → lab intake → RRTL test → first sellable →
  // every dispatch/accept from bead movements → every conversion → sale (or current).
  type Event = { icon: React.ReactNode; tint: string; title: string; at?: string; detail?: React.ReactNode }
  const events: Event[] = []

  if (p.procuredAt) {
    events.push({
      icon: <Package size={14} />, tint: 'bg-amber-100 text-amber-700',
      title: 'Procured', at: p.procuredAt,
      detail: <>From <code className="text-[11px] font-semibold">{rootLot?.lotCode ?? sourceLot?.lotCode ?? '—'}</code>{batch ? <> · Batch <code className="text-[11px] font-semibold">{batch.batchCode}</code></> : null}</>,
    })
  }
  if (p.inspectedAt) {
    const m = p.lotMovements.find((mm) => mm.type === 'inspection')
    events.push({
      icon: <ScanLine size={14} />, tint: 'bg-sky-100 text-sky-700',
      title: 'Visually inspected', at: p.inspectedAt,
      detail: m?.byUserId ? <>By {userName(db, m.byUserId)}</> : undefined,
    })
  }
  if (p.sentToLabAt) {
    const m = p.lotMovements.find((mm) => mm.type === 'lab_intake')
    events.push({
      icon: <FlaskConical size={14} />, tint: 'bg-violet-100 text-violet-700',
      title: 'Sent to RRTL lab', at: p.sentToLabAt,
      detail: m?.byUserId ? <>By {userName(db, m.byUserId)}</> : undefined,
    })
  }
  if (p.testedAt && certificate) {
    events.push({
      icon: <BadgeCheck size={14} />, tint: 'bg-emerald-100 text-emerald-700',
      title: 'RRTL certified & packed', at: p.testedAt,
      detail: <>Cert <code className="text-[11px] font-semibold">{certificate.certNo}</code> by {userName(db, certificate.issuedByUserId)} · sealed pouch + card</>,
    })
  }

  // Bead-level movements (excluding the initial 'certified' marker, which the
  // RRTL row above already covers). We surface dispatch / accept / state_change
  // entries plus the conversions and the eventual sale.
  p.beadMovements.forEach((m) => {
    if (m.type === 'certified') return
    if (m.type === 'sale') return // surfaced as the final Sold event below
    if (m.type === 'conversion') return // surfaced from p.conversions

    const fromLoc = m.fromLocationId ? locationDisplayName(db, m.fromLocationId) : undefined
    const toLoc = m.toLocationId ? locationDisplayName(db, m.toLocationId) : undefined
    let title = m.type.replace('_', ' ')
    let icon: React.ReactNode = <MapPin size={14} />
    let tint = 'bg-ink-100 text-ink-600'
    if (m.type === 'dispatch') { title = `Dispatched${toLoc ? ` to ${toLoc}` : ''}`; icon = <Send size={14} />; tint = 'bg-indigo-100 text-indigo-700' }
    else if (m.type === 'accept') { title = `Accepted${toLoc ? ` at ${toLoc}` : ''}`; icon = <BadgeCheck size={14} />; tint = 'bg-emerald-100 text-emerald-700' }
    else if (m.type === 'transfer') { title = `Transferred${fromLoc && toLoc ? ` ${fromLoc} → ${toLoc}` : ''}`; icon = <Send size={14} />; tint = 'bg-sky-100 text-sky-700' }
    else if (m.type === 'state_change') {
      title = m.toState ? `State → ${BEAD_STATE_META[m.toState as BeadState]?.label ?? m.toState}` : 'State change'
      icon = <Replace size={14} />
      tint = 'bg-ink-100 text-ink-700'
    }
    else if (m.type === 'combine') { title = 'Used in a product'; icon = <Replace size={14} />; tint = 'bg-amber-100 text-amber-700' }
    else if (m.type === 'break') { title = 'Released from a broken product'; icon = <Replace size={14} />; tint = 'bg-rose-100 text-rose-700' }
    else if (m.type === 'repack') { title = 'Re-packed'; icon = <Package size={14} />; tint = 'bg-rose-100 text-rose-700' }
    else if (m.type === 'discrepancy') { title = 'Discrepancy reported'; icon = <Replace size={14} />; tint = 'bg-red-100 text-red-700' }

    events.push({
      icon, tint, title, at: m.createdAt,
      detail: m.byUserId ? <>By {userName(db, m.byUserId)}{m.reason ? <> · {m.reason}</> : null}</> : undefined,
    })
  })

  conversions.forEach((c) => {
    events.push({
      icon: <Replace size={14} />, tint: 'bg-fuchsia-100 text-fuchsia-700',
      title: `Converted ${c.fromSizeTier ?? '—'} → ${c.toSizeTier ?? '—'}`, at: c.createdAt,
      detail: <>By {userName(db, c.operatorUserId)}{c.reason ? <> · {c.reason}</> : null}</>,
    })
  })

  if (sale && p.soldAt) {
    events.push({
      icon: <ShoppingCart size={14} />, tint: 'bg-brand-100 text-brand-700',
      title: 'Sold to customer', at: p.soldAt,
      detail: (
        <>
          <Link to={`/bills/${sale.id}`} className="font-semibold text-brand-700 hover:underline">{sale.billNo}</Link>
          {customer ? <> · {customer.name}</> : null}
        </>
      ),
    })
  }

  // Sort the full event stream chronologically (movements may interleave with conversions).
  events.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))

  return (
    <>
      {/* Identity */}
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <code className="text-base font-bold text-ink-900 tracking-tight">{bead.barcode}</code>
            <div className="text-sm text-ink-500 mt-0.5">{bead.mukhi} Mukhi · {bead.sizeTier}{certificate?.params.productName ? ` · ${certificate.params.productName}` : ''}</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Chip className={stateMeta.chip}>{stateMeta.label}</Chip>
            {bead.highValue && <Chip className="bg-amber-100 text-amber-700">High-value</Chip>}
            {(() => {
              // Pack status chip — Packed (date of last pack) or Re-packed Nx if there
              // have been any repack movements. Beads with no packedAt at all surface
              // as "Not packed" in rose so the founder spots data hygiene issues.
              const repackCount = p.beadMovements.filter((m) => m.type === 'repack').length
              if (!bead.packedAt) return <Chip className="bg-rose-100 text-rose-700">Not packed</Chip>
              if (repackCount > 0) return <Chip className="bg-rose-100 text-rose-700">Re-packed {repackCount}× · {formatDate(bead.packedAt)}</Chip>
              return <Chip className="bg-emerald-100 text-emerald-700">Packed · {formatDate(bead.packedAt)}</Chip>
            })()}
            {!isSold && <Chip className="bg-ink-100 text-ink-700">At {locationDisplayName(db, bead.locationId)}</Chip>}
          </div>
        </div>
      </Card>

      {/* Age summary */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Total age" value={`${p.totalAgeDays} days`} sub={p.procuredAt ? `since ${formatDate(p.procuredAt)}` : 'since first record'} />
        <Metric label="Procurement → Tested" value={p.daysProcurementToTested != null ? `${p.daysProcurementToTested} days` : '—'} />
        <Metric label={isSold ? 'Tested → Sold' : 'In stock since test'} value={p.daysInStock != null ? `${p.daysInStock} days` : '—'} />
        <Metric label={isSold ? 'Sale price' : 'Current price'} value={isSold && sale ? inr(sale.grandTotal) : bead.price != null ? inr(bead.price) : '—'} />
      </Card>

      {/* Source + provenance */}
      <Card className="p-4 space-y-2">
        <Title icon={<History size={15} />}>Source &amp; provenance</Title>
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <KV k="Purchased lot" v={rootLot ? <code className="text-xs font-semibold">{rootLot.lotCode}</code> : '—'} />
          <KV k="Bead's lot at certification" v={sourceLot ? <code className="text-xs font-semibold">{sourceLot.lotCode}</code> : '—'} />
          <KV k="Batch" v={batch ? <code className="text-xs font-semibold">{batch.batchCode}</code> : '—'} />
          <KV k="Procured on" v={p.procuredAt ? formatDate(p.procuredAt) : '—'} />
          {canSeeVendor ? (
            <KV k="Vendor" v={vendor ? <><span className="font-medium text-ink-800">{vendor.name}</span> <span className="text-ink-400">· {vendor.code}</span></> : '—'} />
          ) : (
            // Non-founder: show only the code (name + contact stay restricted).
            // Code alone is operationally sufficient — staff can still trace
            // lineage / dedupe / group by vendor without seeing the commercial identity.
            <KV k="Vendor" v={vendor ? <span className="font-medium text-ink-800">{vendor.code}</span> : <span className="inline-flex items-center gap-1 text-ink-400"><Lock size={11} /> Vendor info restricted</span>} />
          )}
          {certificate?.params.origin && <KV k="Origin" v={certificate.params.origin} />}
        </div>
      </Card>

      {/* Timeline */}
      <Card className="p-4">
        <Title icon={<History size={15} />}>Lifecycle timeline</Title>
        <ol className="relative ml-4 border-l border-ink-200 space-y-3">
          {events.map((e, idx) => {
            const prev = idx > 0 ? events[idx - 1].at : undefined
            const gap = prev && e.at ? Math.max(0, Math.round((+new Date(e.at) - +new Date(prev)) / 86400000)) : undefined
            return (
              <li key={idx} className="pl-5 relative">
                <span className={`absolute -left-[14px] top-0 grid place-items-center h-7 w-7 rounded-full ${e.tint} ring-2 ring-white`}>
                  {e.icon}
                </span>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <div className="font-semibold text-ink-900 text-sm">{e.title}</div>
                  <div className="text-xs text-ink-500 tabular-nums">{e.at ? formatDateTime(e.at) : '—'}{gap != null && gap > 0 && <span className="text-ink-300"> · +{gap}d</span>}</div>
                </div>
                {e.detail && <div className="text-xs text-ink-500 mt-0.5">{e.detail}</div>}
              </li>
            )
          })}
          {events.length === 0 && <li className="pl-5 text-sm text-ink-400">No events recorded yet.</li>}
        </ol>
      </Card>
    </>
  )
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide font-semibold text-ink-400">{k}</div>
      <div className="text-sm text-ink-800 mt-0.5">{v}</div>
    </div>
  )
}

// RRTL testing activity — pull every bead tested (accepted) or rejected by the
// lab in a date window, for admin scrutiny. Exportable to CSV.
export function TestingPanel({ db }: { db: Database }) {
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const act = useMemo(() => testingActivity(db, from || undefined, to || undefined), [db, from, to])

  const preset = (days: number) => {
    const d = new Date()
    d.setDate(d.getDate() - days)
    setFrom(d.toISOString().slice(0, 10))
    setTo(today)
  }
  const thisMonth = () => {
    const d = new Date()
    setFrom(new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10))
    setTo(today)
  }
  const rangeLabel = from || to ? `${from ? formatDate(from) : 'start'} → ${to ? formatDate(to) : 'today'}` : 'All time'

  const exportCsv = () => {
    const rows: string[][] = [['Outcome', 'Barcode / Lot', 'Mukhi', 'Grade', 'Qty', 'Tested by', 'Date', 'Cert No.']]
    act.tested.forEach(({ cert, bead }) =>
      rows.push(['Tested', bead.barcode, String(bead.mukhi), bead.sizeTier, '1', userName(db, cert.issuedByUserId), formatDate(cert.testedAt), cert.certNo]),
    )
    act.rejected.forEach((l) =>
      rows.push(['Rejected', l.lotCode, String(l.mukhi), '—', String(l.quantity), userName(db, l.rejectedByUserId), l.rejectedAt ? formatDate(l.rejectedAt) : '—', '—']),
    )
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `rrtl-testing_${from || 'all'}_${to || today}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const hasRows = act.tested.length > 0 || act.rejected.length > 0

  return (
    <div className="space-y-4">
      {/* Date-range filter */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">From</span>
            <input type="date" className="input" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">To</span>
            <input type="date" className="input" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(7)}>Last 7 days</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(30)}>Last 30 days</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={thisMonth}>This month</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(''); setTo('') }}>All time</button>
          </div>
          <button className="btn-ghost ml-auto" disabled={!hasRows} onClick={exportCsv}><Download size={15} /> Export CSV</button>
        </div>
        <div className="text-xs text-ink-400 mt-2">Showing testing activity for <strong className="text-ink-600">{rangeLabel}</strong>.</div>
      </Card>

      {/* Summary */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Beads tested (accepted)" value={act.testedCount} />
        <Metric label="Beads rejected" value={act.rejectedCount} tone={act.rejectedCount ? 'warn' : undefined} />
        <Metric label="Total processed" value={act.testedCount + act.rejectedCount} />
        <Metric label="Lab members active" value={act.byTester.length} />
      </Card>

      {/* By tester */}
      {act.byTester.length > 0 && (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 flex items-center gap-1.5"><FlaskConical size={15} /> By lab member</div>
          <div className="divide-y divide-ink-100">
            {act.byTester.map((t) => (
              <div key={t.userId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="font-medium text-ink-800">{userName(db, t.userId)}</span>
                <span className="ml-auto flex items-center gap-2 tabular-nums">
                  <Chip className="bg-emerald-100 text-emerald-700">{t.tested} tested</Chip>
                  {t.rejected > 0 && <Chip className="bg-red-100 text-red-700">{t.rejected} rejected</Chip>}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Detail */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900">Tested beads ({act.tested.length})</div>
        {act.tested.length === 0 ? (
          <div className="px-4 py-4 text-sm text-ink-400">No beads tested in this range.</div>
        ) : (
          <div className="divide-y divide-ink-100">
            <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <div className="col-span-4">Barcode</div>
              <div className="col-span-2">Mukhi · Grade</div>
              <div className="col-span-3">Tested by</div>
              <div className="col-span-3 text-right">Tested on</div>
            </div>
            {act.tested.map(({ cert, bead }) => (
              <div key={cert.id} className="grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 items-center text-sm">
                <code className="sm:col-span-4 text-xs font-semibold text-ink-800">{bead.barcode}</code>
                <div className="sm:col-span-2 text-ink-600 text-xs">{bead.mukhi}M · {bead.sizeTier}</div>
                <div className="sm:col-span-3 text-ink-600 text-xs">{userName(db, cert.issuedByUserId)}</div>
                <div className="sm:col-span-3 text-right text-xs text-ink-500 tabular-nums">{formatDate(cert.testedAt)}</div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {act.rejected.length > 0 && (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900">Rejected at testing ({act.rejectedCount} beads)</div>
          <div className="divide-y divide-ink-100">
            <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <div className="col-span-3">Mukhi</div>
              <div className="col-span-3">Lot</div>
              <div className="col-span-3">Rejected by</div>
              <div className="col-span-2 text-right">Date</div>
              <div className="col-span-1 text-right">Qty</div>
            </div>
            {act.rejected.map((l) => (
              <div key={l.id} className="grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 items-center text-sm">
                <div className="sm:col-span-3 font-semibold text-ink-900">{l.mukhi} Mukhi</div>
                <code className="sm:col-span-3 text-xs text-ink-400">{l.lotCode}</code>
                <div className="sm:col-span-3 text-ink-600 text-xs">{userName(db, l.rejectedByUserId)}</div>
                <div className="sm:col-span-2 text-right text-xs text-ink-500 tabular-nums">{l.rejectedAt ? formatDate(l.rejectedAt) : '—'}</div>
                <div className="sm:col-span-1 text-right tabular-nums font-semibold text-red-600">{l.quantity}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

// ============================================================================
// Bead Passport Mode 2 — aged-stock dashboard. Every unsold certified bead
// bucketed by days-since-RRTL-test so the founder can see slow movers at a
// glance and act on them (reprice, convert grade, push at the next exhibition).
// Pairs with a portfolio-velocity readout (age-at-sale histogram) below.
// ============================================================================
function AgedStockMode({ db, openBead }: { db: Database; openBead: (barcode: string) => void }) {
  const [mukhi, setMukhi] = useState<string>('')
  const [sizeTier, setSizeTier] = useState<string>('')
  const [locationId, setLocationId] = useState<string>('')
  const [activeBucket, setActiveBucket] = useState<AgeBucketKey | null>(null)

  const filters = { mukhi: mukhi ? Number(mukhi) : undefined, sizeTier: sizeTier || undefined, locationId: locationId || undefined }
  const report = useMemo(() => agedStockReport(db, filters), [db, mukhi, sizeTier, locationId])
  const velocity = useMemo(() => ageAtSaleHistogram(db), [db])

  // Auto-pick the most attention-worthy bucket — oldest non-empty by default so
  // the founder lands on the slow movers, not the freshly-tested 0-30 bucket.
  const defaultBucket = useMemo<AgeBucketKey | null>(() => {
    const reversed = [...report.buckets].reverse().find((b) => b.count > 0)
    return reversed?.key ?? null
  }, [report])
  const bucketShown = activeBucket ?? defaultBucket
  const activeBeads = bucketShown ? report.buckets.find((b) => b.key === bucketShown)?.beads ?? [] : []

  // Filter dropdown options — drawn from the full bead population so the founder
  // can narrow even buckets that the current filter selection collapsed.
  const allMukhis = useMemo(() => [...new Set(db.beads.map((b) => b.mukhi))].sort((a, b) => a - b), [db.beads])
  const allGrades = useMemo(() => [...new Set(db.beads.map((b) => b.sizeTier))].sort(), [db.beads])
  const allLocations = useMemo(() => db.locations.filter((l) => l.active && ['founder_store', 'warehouse', 'retail_store', 'exhibition'].includes(l.type)), [db.locations])

  const hasFilters = !!(mukhi || sizeTier || locationId)

  return (
    <div className="space-y-4">
      {/* Headline */}
      <Card className="p-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Metric label="Unsold beads (filtered)" value={report.totalCount} />
          <Metric label="Value tied up" value={compactInr(report.totalValue)} />
          <Metric label="Median age" value={`${report.medianDays} days`} />
          <Metric
            label="Oldest in stock"
            value={report.oldest ? `${report.oldest.days} days` : '—'}
            sub={report.oldest ? <button onClick={() => openBead(report.oldest!.bead.barcode)} className="text-brand-700 hover:underline"><code>{report.oldest.bead.barcode}</code></button> : undefined}
          />
        </div>
      </Card>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-ink-500 font-semibold"><Filter size={13} /> Narrow by</div>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Mukhi</span>
            <select className="input" value={mukhi} onChange={(e) => setMukhi(e.target.value)}>
              <option value="">All</option>
              {allMukhis.map((m) => <option key={m} value={m}>{m} Mukhi</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Grade</span>
            <select className="input" value={sizeTier} onChange={(e) => setSizeTier(e.target.value)}>
              <option value="">All</option>
              {allGrades.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Location</span>
            <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">All</option>
              {allLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          {hasFilters && (
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setMukhi(''); setSizeTier(''); setLocationId('') }}>Clear filters</button>
          )}
        </div>
      </Card>

      {/* Bucket tiles — click to drill in. Active bucket gets a brand ring; empty
          buckets are dimmed (still clickable so the founder can confirm zeros). */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {report.buckets.map((b) => {
          const meta = AGE_BUCKETS_META.find((m) => m.key === b.key)!
          const isActive = b.key === bucketShown
          const isEmpty = b.count === 0
          return (
            <button
              key={b.key}
              onClick={() => setActiveBucket(b.key)}
              className={`text-left rounded-xl border p-3 transition ${isActive ? 'border-brand-500 ring-2 ring-brand-200 bg-white' : 'border-ink-100 bg-white hover:border-brand-300'} ${isEmpty ? 'opacity-60' : ''}`}
            >
              <div className="flex items-center justify-between mb-1">
                <Chip className={meta.tint}>{meta.label}</Chip>
                {isActive && <span className="text-[10px] uppercase tracking-wide text-brand-700 font-semibold">Showing</span>}
              </div>
              <div className="text-2xl font-bold text-ink-900 tabular-nums">{b.count}</div>
              <div className="text-xs text-ink-500">beads · {compactInr(b.totalValue)} value</div>
            </button>
          )
        })}
      </div>

      {/* Bead list for the active bucket */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm flex items-center gap-2">
          <Hourglass size={14} className="text-ink-400" />
          {bucketShown ? AGE_BUCKETS_META.find((m) => m.key === bucketShown)?.label : '—'} ({activeBeads.length} beads)
        </div>
        {activeBeads.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-ink-400">
            No unsold beads in this bucket {hasFilters ? 'with the current filters' : ''} — try a different bucket or relax the filters.
          </div>
        ) : (
          <div className="divide-y divide-ink-100">
            <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <div className="col-span-4">Barcode</div>
              <div className="col-span-2">Mukhi · Grade</div>
              <div className="col-span-3">Location</div>
              <div className="col-span-2 text-right">Days in stock</div>
              <div className="col-span-1 text-right">Price</div>
            </div>
            {activeBeads.map((b) => {
              const cert = db.certificates.find((c) => c.beadId === b.id)
              const anchor = cert?.testedAt ?? b.createdAt
              const days = Math.round((Date.now() - new Date(anchor).getTime()) / 86400000)
              return (
                <button key={b.id} onClick={() => openBead(b.barcode)} className="w-full grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 items-center text-sm text-left hover:bg-brand-50">
                  <code className="sm:col-span-4 text-xs font-semibold text-ink-800">{b.barcode}</code>
                  <div className="sm:col-span-2 text-xs text-ink-600">{b.mukhi}M · {b.sizeTier}</div>
                  <div className="sm:col-span-3 text-xs text-ink-500">{locationDisplayName(db, b.locationId)}</div>
                  <div className="sm:col-span-2 text-right text-xs font-semibold tabular-nums text-ink-700">{days} days</div>
                  <div className="sm:col-span-1 text-right text-xs tabular-nums text-ink-600">{b.price != null ? inr(b.price) : '—'}</div>
                </button>
              )
            })}
          </div>
        )}
      </Card>

      {/* Age-at-sale histogram — portfolio velocity readout for sold beads. */}
      <Card className="p-4">
        <Title icon={<TrendingUp size={15} />}>Age at sale — how long beads sit before they sell</Title>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
          <Metric label="Sold beads (all time)" value={velocity.totalSold} />
          <Metric label="Median age at sale" value={`${velocity.medianDays} days`} />
          <Metric label="Mean age at sale" value={`${velocity.meanDays} days`} />
          <Metric
            label={velocity.slowest ? 'Slowest sold' : 'Slowest sold'}
            value={velocity.slowest ? `${velocity.slowest.days} days` : '—'}
            sub={velocity.slowest ? <button onClick={() => openBead(velocity.slowest!.bead.barcode)} className="text-brand-700 hover:underline"><code>{velocity.slowest.bead.barcode}</code></button> : undefined}
          />
        </div>
        <BarChartCard data={velocity.buckets.map((b) => ({ key: b.label, value: b.count }))} />
      </Card>
    </div>
  )
}

// ============================================================================
// Bead Passport Mode 3 — sold-beads ledger. Every certified bead that's been
// sold (excluding credit-note returns themselves) listed with the buyer,
// channel, recommender, and age-at-sale. Founder uses this to audit "what
// did we ship and where did the money come from" — clicking any row drills
// into that bead's Mode 1 passport (full source + lifecycle).
// ============================================================================
function AllSoldMode({ db, openBead }: { db: Database; openBead: (barcode: string) => void }) {
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [recommenderUserId, setRecommenderUserId] = useState('')
  const [channel, setChannel] = useState('')
  const [mukhi, setMukhi] = useState('')

  const filters = {
    from: from || undefined,
    to: to || undefined,
    customerId: customerId || undefined,
    recommenderUserId: recommenderUserId || undefined,
    channel: (channel || undefined) as ReturnType<typeof soldBeadsReport>['rows'][number]['channel'] | undefined,
    mukhi: mukhi ? Number(mukhi) : undefined,
  }
  const report = useMemo(() => soldBeadsReport(db, filters), [db, from, to, customerId, recommenderUserId, channel, mukhi])

  const preset = (days: number) => {
    const d = new Date()
    d.setDate(d.getDate() - days)
    setFrom(d.toISOString().slice(0, 10))
    setTo(today)
  }
  const rangeLabel = from || to ? `${from ? formatDate(from) : 'start'} → ${to ? formatDate(to) : 'today'}` : 'All time'
  const hasFilters = !!(from || to || customerId || recommenderUserId || channel || mukhi)

  const allCustomers = useMemo(() => [...db.customers].sort((a, b) => a.name.localeCompare(b.name)), [db.customers])
  const allRecommenders = useMemo(() => db.users.filter((u) => userHasRole(u, 'recommender')), [db.users])
  const allMukhis = useMemo(() => [...new Set(db.beads.map((b) => b.mukhi))].sort((a, b) => a - b), [db.beads])

  const exportCsv = () => {
    const rows: string[][] = [['Barcode', 'Mukhi', 'Grade', 'Bill', 'Sold on', 'Customer', 'Recommender', 'Channel', 'Exhibition', 'Age at sale (days)', 'Sale price', 'Refunded']]
    report.rows.forEach((r) => {
      const exhName = r.exhibitionId ? exhibitionLabel(db.exhibitions.find((e) => e.id === r.exhibitionId)) : ''
      rows.push([
        r.bead.barcode, String(r.bead.mukhi), r.bead.sizeTier, r.sale.billNo, formatDate(r.soldAt),
        r.customerName, userName(db, r.recommenderUserId), r.channel, exhName,
        r.daysAtSale != null ? String(r.daysAtSale) : '',
        String(r.saleLine.lineTotal),
        r.refunded ? 'yes' : '',
      ])
    })
    const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `sold-beads_${from || 'all'}_${to || today}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-ink-500 font-semibold"><Filter size={13} /> Narrow by</div>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">From</span>
            <input type="date" className="input" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">To</span>
            <input type="date" className="input" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Customer</span>
            <select className="input" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">All</option>
              {allCustomers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Recommender</span>
            <select className="input" value={recommenderUserId} onChange={(e) => setRecommenderUserId(e.target.value)}>
              <option value="">All</option>
              {allRecommenders.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Channel</span>
            <select className="input" value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="">All</option>
              <option value="walk_in">Walk-in</option>
              <option value="website">Website</option>
              <option value="exhibition">Exhibition</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Mukhi</span>
            <select className="input" value={mukhi} onChange={(e) => setMukhi(e.target.value)}>
              <option value="">All</option>
              {allMukhis.map((m) => <option key={m} value={m}>{m} Mukhi</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(7)}>Last 7 days</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(30)}>Last 30 days</button>
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => preset(90)}>Last 90 days</button>
            {hasFilters && (
              <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(''); setTo(''); setCustomerId(''); setRecommenderUserId(''); setChannel(''); setMukhi('') }}>Clear filters</button>
            )}
            <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" disabled={report.rows.length === 0} onClick={exportCsv}><Download size={13} /> Export CSV</button>
          </div>
        </div>
        <div className="text-xs text-ink-400">Showing sold beads for <strong className="text-ink-600">{rangeLabel}</strong>.</div>
      </Card>

      {/* Summary */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Sold beads" value={report.count} sub={report.refundedCount > 0 ? <span className="text-rose-600">{report.refundedCount} refunded</span> : undefined} />
        <Metric label="Net revenue" value={compactInr(report.totalRevenue)} />
        <Metric label="Median age at sale" value={`${report.medianDays} days`} />
        <Metric
          label="Top customer"
          value={report.topCustomer?.name ?? '—'}
          sub={report.topCustomer ? `${compactInr(report.topCustomer.revenue)} · ${report.topCustomer.count} bead${report.topCustomer.count === 1 ? '' : 's'}` : undefined}
        />
      </Card>

      {/* List */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm">
          {report.count} bead{report.count === 1 ? '' : 's'} · click any row to open its passport
        </div>
        {report.rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-ink-400">
            No sold beads {hasFilters ? 'match the current filters' : 'yet'}.
          </div>
        ) : (
          <div className="divide-y divide-ink-100">
            <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <div className="col-span-3">Barcode</div>
              <div className="col-span-2">Mukhi · Grade</div>
              <div className="col-span-2">Sold on</div>
              <div className="col-span-2">Customer</div>
              <div className="col-span-1">Channel</div>
              <div className="col-span-1 text-right">Age</div>
              <div className="col-span-1 text-right">Sale price</div>
            </div>
            {report.rows.map((r, idx) => (
              <button
                key={`${r.sale.id}:${r.saleLine.id}:${idx}`}
                onClick={() => openBead(r.bead.barcode)}
                className={`w-full grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 items-center text-sm text-left hover:bg-brand-50 ${r.refunded ? 'opacity-70' : ''}`}
              >
                <div className="sm:col-span-3 flex items-center gap-1.5">
                  <code className="text-xs font-semibold text-ink-800">{r.bead.barcode}</code>
                  {r.refunded && <Chip className="bg-rose-100 text-rose-700">Refunded</Chip>}
                </div>
                <div className="sm:col-span-2 text-xs text-ink-600">{r.bead.mukhi}M · {r.bead.sizeTier}</div>
                <div className="sm:col-span-2 text-xs text-ink-500 tabular-nums">{formatDate(r.soldAt)} · <code className="text-ink-700">{r.sale.billNo}</code></div>
                <div className="sm:col-span-2 text-xs text-ink-700">{r.customerName}<div className="text-[11px] text-ink-400">{userName(db, r.recommenderUserId)}</div></div>
                <div className="sm:col-span-1 text-xs"><Chip className={r.channel === 'exhibition' ? 'bg-emerald-100 text-emerald-700' : r.channel === 'website' ? 'bg-violet-100 text-violet-700' : 'bg-sky-100 text-sky-700'}>{r.channel === 'walk_in' ? 'Walk-in' : r.channel === 'website' ? 'Website' : (r.exhibitionId ? db.exhibitions.find((e) => e.id === r.exhibitionId)?.name?.split(' ')[0] ?? 'Exhibition' : 'Exhibition')}</Chip></div>
                <div className="sm:col-span-1 text-right text-xs font-semibold tabular-nums text-ink-700">{r.daysAtSale != null ? `${r.daysAtSale}d` : '—'}</div>
                <div className="sm:col-span-1 text-right text-xs tabular-nums font-semibold text-ink-900">{inr(r.saleLine.lineTotal)}</div>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

// ============================================================================
// Customer Mukhi Affinity — marketing-targeted report grouping the customer
// base by which Mukhi-grade products they've purchased. Two views:
//   • By individual Mukhi (1, 2, 3, …) — for tight, mukhi-specific campaigns
//   • By overlapping range (1-5, 5-10, 10-14, 14+) per client spec — a
//     customer who bought 5 Mukhi appears in BOTH "1-5" and "5-10".
// Per bucket: CSV export with the marketing list for that bucket.
// ============================================================================
export function AffinityPanel({ db }: { db: Database }) {
  const [mode, setMode] = useState<'mukhi' | 'range'>('mukhi')
  const [expanded, setExpanded] = useState<string | null>(null)
  const affinity = useMemo(() => customerMukhiAffinity(db), [db])

  const exportBucket = (label: string, rows: CustomerAffinityRow[]) => {
    const csvRows: string[][] = [['Name', 'Phone', 'Email', 'Beads in bucket', 'Total spend', 'Last purchase', 'All Mukhis owned']]
    rows.forEach((r) => csvRows.push([
      r.name, r.phone, r.email ?? '', String(r.beadsOnBucket), String(r.totalSpendOnBucket),
      r.lastPurchaseAt ? formatDate(r.lastPurchaseAt) : '',
      r.mukhisOwned.join(' · '),
    ]))
    const csv = csvRows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `affinity_${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const buckets = mode === 'mukhi'
    ? affinity.byMukhi.map((b) => ({ key: `mukhi-${b.mukhi}`, label: `${b.mukhi} Mukhi`, mukhi: b.mukhi, rows: b.rows }))
    : affinity.byRange.map((b) => ({ key: `range-${b.range}`, label: b.label, mukhi: undefined as number | undefined, rows: b.rows }))

  const grandTotalCustomers = mode === 'mukhi'
    ? new Set(affinity.byMukhi.flatMap((b) => b.rows.map((r) => r.customerId))).size
    : new Set(affinity.byRange.flatMap((b) => b.rows.map((r) => r.customerId))).size

  return (
    <div className="space-y-4">
      <Card className="p-3 flex items-center gap-3 flex-wrap">
        <div className="inline-flex gap-1 bg-ink-100 rounded-xl p-1 text-sm">
          <button onClick={() => { setMode('mukhi'); setExpanded(null) }} className={`px-3 py-1.5 rounded-lg font-medium ${mode === 'mukhi' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}>By individual Mukhi</button>
          <button onClick={() => { setMode('range'); setExpanded(null) }} className={`px-3 py-1.5 rounded-lg font-medium ${mode === 'range' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}>By Mukhi range</button>
        </div>
        <div className="text-xs text-ink-500 flex-1 min-w-[200px]">
          <strong className="text-ink-700">{grandTotalCustomers}</strong> unique customer{grandTotalCustomers === 1 ? '' : 's'} with at least one bead purchase. {mode === 'range' && <span className="ml-1">Ranges are inclusive at both ends — a 5 Mukhi buyer appears in <strong>both</strong> "1-5" and "5-10".</span>}
        </div>
      </Card>

      {buckets.length === 0 ? (
        <Card className="p-8 text-center text-sm text-ink-500">No customer purchases recorded yet.</Card>
      ) : (
        <div className="space-y-3">
          {buckets.map(({ key, label, mukhi, rows }) => {
            const isOpen = expanded === key
            const totalSpend = rows.reduce((s, r) => s + r.totalSpendOnBucket, 0)
            const totalBeads = rows.reduce((s, r) => s + r.beadsOnBucket, 0)
            return (
              <Card key={key} className="overflow-hidden">
                <div className="w-full px-4 py-3 flex items-center gap-3">
                  <Target size={16} className="text-brand-600 shrink-0" />
                  <button onClick={() => setExpanded(isOpen ? null : key)} className="flex-1 text-left">
                    <div className="font-semibold text-ink-900">{label}</div>
                    <div className="text-xs text-ink-500 mt-0.5">{rows.length} customer{rows.length === 1 ? '' : 's'} · {totalBeads} bead{totalBeads === 1 ? '' : 's'} sold · {inr(totalSpend)} total spend</div>
                  </button>
                  {rows.length > 0 && (
                    <button
                      className="chip border border-ink-200 text-ink-600 hover:border-brand-400"
                      onClick={(e) => { e.stopPropagation(); exportBucket(label, rows) }}
                      title="Download marketing list as CSV"
                    >
                      <Download size={11} /> CSV
                    </button>
                  )}
                  <Chip className="bg-ink-100 text-ink-700">{rows.length}</Chip>
                </div>
                {isOpen && rows.length > 0 && (
                  <div className="border-t border-ink-100">
                    <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400 bg-ink-50">
                      <div className="col-span-3">Customer</div>
                      <div className="col-span-3">Contact</div>
                      <div className="col-span-2">All Mukhis owned</div>
                      <div className="col-span-2 text-right">Beads · Spend</div>
                      <div className="col-span-2 text-right">Last purchase</div>
                    </div>
                    <div className="divide-y divide-ink-100">
                      {rows.map((r) => (
                        <Link
                          key={r.customerId}
                          to={`/customers/${r.customerId}`}
                          className="grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 text-sm hover:bg-brand-50"
                        >
                          <div className="sm:col-span-3 font-semibold text-ink-800">{r.name}</div>
                          <div className="sm:col-span-3 text-xs text-ink-500"><div>{r.phone}</div>{r.email && <div>{r.email}</div>}</div>
                          <div className="sm:col-span-2 flex flex-wrap gap-1">{r.mukhisOwned.map((m) => <Chip key={m} className={mukhi != null && mukhi === m ? 'bg-brand-100 text-brand-700' : 'bg-ink-100 text-ink-600'}>{m}M</Chip>)}</div>
                          <div className="sm:col-span-2 text-right text-xs tabular-nums"><div className="font-semibold text-ink-900">{inr(r.totalSpendOnBucket)}</div><div className="text-ink-500">{r.beadsOnBucket} bead{r.beadsOnBucket === 1 ? '' : 's'}</div></div>
                          <div className="sm:col-span-2 text-right text-xs text-ink-500 tabular-nums">{r.lastPurchaseAt ? formatDate(r.lastPurchaseAt) : '—'}</div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ============================================================================
// Geo Marketing list — group every customer by Country OR by City for targeted
// outreach. Per bucket: count, lifetime spend, expandable row list with
// contact details, and a one-click CSV download of just that bucket.
// Country falls back to the country resolved from the phone dial code when a
// customer hasn't filled their address country yet.
// ============================================================================
export function GeoPanel({ db }: { db: Database }) {
  const [mode, setMode] = useState<'country' | 'city'>('country')
  // In city mode, lets the marketer scope to one country (e.g. only Indian
  // cities) so a 200-city list doesn't dominate the screen. Empty = all.
  const [countryFilter, setCountryFilter] = useState<string>('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const segments = useMemo(() => customerGeoSegments(db, countryFromPhone), [db])

  // Reset the bucket-expansion + countryFilter when the mode flips so the
  // user doesn't get an orphan "city" expansion stuck open after switching.
  const setModeAndReset = (next: 'country' | 'city') => {
    setMode(next); setExpanded(null)
    if (next === 'country') setCountryFilter('')
  }

  const exportBucket = (label: string, rows: CustomerGeoRow[]) => {
    const header = ['Name', 'Phone', 'Email', 'City', 'Country', 'Lifetime spend (₹)', 'Invoices', 'Last purchase']
    const csvRows: string[][] = [header]
    rows.forEach((r) => csvRows.push([
      r.name, r.phone, r.email ?? '',
      r.city, r.country,
      String(r.lifetimeSpend),
      String(r.invoiceCount),
      r.lastPurchaseAt ? formatDate(r.lastPurchaseAt) : '',
    ]))
    const csv = csvRows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `customers_${mode}_${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Full-list export — every customer in the current mode, flattened with
  // country + city columns so the marketer can sort/pivot in their tool.
  const exportAll = () => {
    const rows = mode === 'country'
      ? segments.byCountry.flatMap((b) => b.rows)
      : segments.byCity.flatMap((b) => b.rows).filter((r) => !countryFilter || r.country === countryFilter)
    if (!rows.length) return
    exportBucket(countryFilter ? `all-${countryFilter}` : 'all', rows)
  }

  const buckets = mode === 'country'
    ? segments.byCountry.map((b) => ({ key: `country-${b.country}`, label: b.country, sub: undefined as string | undefined, rows: b.rows }))
    : segments.byCity
        .filter((b) => !countryFilter || b.country === countryFilter)
        .map((b) => ({ key: `city-${b.city}-${b.country}`, label: b.city, sub: b.country, rows: b.rows }))

  const grandTotalCustomers = buckets.reduce((s, b) => s + b.rows.length, 0)
  const grandTotalSpend = buckets.reduce((s, b) => s + b.rows.reduce((rs, r) => rs + r.lifetimeSpend, 0), 0)

  return (
    <div className="space-y-4">
      <Card className="p-3 flex items-center gap-3 flex-wrap">
        <div className="inline-flex gap-1 bg-ink-100 rounded-xl p-1 text-sm">
          <button onClick={() => setModeAndReset('country')} className={`px-3 py-1.5 rounded-lg font-medium ${mode === 'country' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}>By Country</button>
          <button onClick={() => setModeAndReset('city')} className={`px-3 py-1.5 rounded-lg font-medium ${mode === 'city' ? 'bg-white shadow-sm text-ink-900' : 'text-ink-500'}`}>By City</button>
        </div>
        {mode === 'city' && (
          <select
            className="input w-auto text-sm"
            value={countryFilter}
            onChange={(e) => { setCountryFilter(e.target.value); setExpanded(null) }}
            title="Restrict the city list to a single country"
          >
            <option value="">All countries</option>
            {segments.countries.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <div className="text-xs text-ink-500 flex-1 min-w-[200px]">
          <strong className="text-ink-700">{grandTotalCustomers}</strong> customer{grandTotalCustomers === 1 ? '' : 's'} across <strong className="text-ink-700">{buckets.length}</strong> {mode === 'country' ? (buckets.length === 1 ? 'country' : 'countries') : (buckets.length === 1 ? 'city' : 'cities')} · <strong className="text-ink-700">{inr(grandTotalSpend)}</strong> total spend
        </div>
        <button
          className="btn-ghost text-sm"
          disabled={!grandTotalCustomers}
          onClick={exportAll}
          title="Download every customer in the current view as CSV"
        >
          <Download size={14} /> Export all
        </button>
      </Card>

      {buckets.length === 0 ? (
        <Card className="p-8 text-center text-sm text-ink-500">No customers found{countryFilter ? ` in ${countryFilter}` : ''}.</Card>
      ) : (
        <div className="space-y-3">
          {buckets.map(({ key, label, sub, rows }) => {
            const isOpen = expanded === key
            const totalSpend = rows.reduce((s, r) => s + r.lifetimeSpend, 0)
            return (
              <Card key={key} className="overflow-hidden">
                <div className="w-full px-4 py-3 flex items-center gap-3">
                  <Globe size={16} className="text-brand-600 shrink-0" />
                  <button onClick={() => setExpanded(isOpen ? null : key)} className="flex-1 text-left">
                    <div className="font-semibold text-ink-900">{label}{sub ? <span className="ml-2 text-xs font-normal text-ink-500">{sub}</span> : null}</div>
                    <div className="text-xs text-ink-500 mt-0.5">{rows.length} customer{rows.length === 1 ? '' : 's'} · {inr(totalSpend)} lifetime spend</div>
                  </button>
                  <button
                    className="chip border border-ink-200 text-ink-600 hover:border-brand-400"
                    onClick={(e) => { e.stopPropagation(); exportBucket(sub ? `${label}-${sub}` : label, rows) }}
                    title="Download marketing list as CSV"
                  >
                    <Download size={11} /> CSV
                  </button>
                  <Chip className="bg-ink-100 text-ink-700">{rows.length}</Chip>
                </div>
                {isOpen && (
                  <div className="border-t border-ink-100">
                    <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400 bg-ink-50">
                      <div className="col-span-3">Customer</div>
                      <div className="col-span-3">Contact</div>
                      <div className="col-span-2">{mode === 'country' ? 'City' : 'Country'}</div>
                      <div className="col-span-2 text-right">Lifetime spend</div>
                      <div className="col-span-2 text-right">Last purchase</div>
                    </div>
                    <div className="divide-y divide-ink-100">
                      {rows.map((r) => (
                        <Link
                          key={r.customerId}
                          to={`/customers/${r.customerId}`}
                          className="grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 text-sm hover:bg-brand-50"
                        >
                          <div className="sm:col-span-3 font-semibold text-ink-800">{r.name}</div>
                          <div className="sm:col-span-3 text-xs text-ink-500"><div>{r.phone}</div>{r.email && <div>{r.email}</div>}</div>
                          <div className="sm:col-span-2 text-xs text-ink-600">{mode === 'country' ? r.city : r.country}</div>
                          <div className="sm:col-span-2 text-right text-xs tabular-nums"><div className="font-semibold text-ink-900">{inr(r.lifetimeSpend)}</div><div className="text-ink-500">{r.invoiceCount} invoice{r.invoiceCount === 1 ? '' : 's'}</div></div>
                          <div className="sm:col-span-2 text-right text-xs text-ink-500 tabular-nums">{r.lastPurchaseAt ? formatDate(r.lastPurchaseAt) : '—'}</div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ============================================================================
// Bead Movements — portfolio-level journey tracker.
// Default view = every non-sold bead. Filter chips narrow by status (In motion /
// Round-tripped / Multi-trip / Settled / Broken & Missing). Each row shows the
// journey breadcrumb (Mumbai → Pune → Mumbai); click to expand for the full
// chronological movement log.
// ============================================================================
const MOVEMENT_TYPE_LABEL: Record<string, string> = {
  inward: 'Inward',
  inspection: 'Visual inspection',
  lab_intake: 'RRTL intake',
  certified: 'Certified',
  productized: 'Productised',
  transfer: 'Transfer',
  custody_change: 'Custody changed',
  dispatch: 'Dispatched',
  accept: 'Accepted',
  state_change: 'State change',
  reserve: 'Reserved',
  sale: 'Sold',
  return: 'Returned',
  conversion: 'Grade converted',
  combine: 'Combined into product',
  break: 'Product broken',
  repack: 'Re-packed',
  discrepancy: 'Discrepancy reported',
  adjustment: 'Adjustment',
}

const STATUS_FILTERS: { id: BeadMovementStatus | 'all_unsold'; label: string }[] = [
  { id: 'all_unsold',    label: 'All non-sold' },
  { id: 'in_motion',     label: 'In motion now' },
  { id: 'round_tripped', label: 'Round-tripped, unsold' },
  { id: 'multi_trip',    label: 'Multi-trip' },
  { id: 'settled',       label: 'Settled at Mumbai' },
  { id: 'broken',        label: 'Broken / Missing' },
]

export function MovementsPanel({ db }: { db: Database }) {
  const [status, setStatus] = useState<BeadMovementStatus | 'all_unsold'>('all_unsold')
  const [mukhi, setMukhi] = useState<number | undefined>(undefined)
  const [currentLocationId, setCurrentLocationId] = useState<string>('')
  const [expanded, setExpanded] = useState<string | null>(null)

  // Special-case 'broken' filter folds in 'missing' too — the user picked a
  // combined "Broken / Missing" chip; the selector still wants either value.
  const report = useMemo(() => beadMovements(db, {
    status: status === 'broken' ? 'all_unsold' : status,
    mukhi,
    currentLocationId: currentLocationId || undefined,
  }), [db, status, mukhi, currentLocationId])

  // If the user picked "Broken / Missing", filter post-selector to include both states.
  const rows = useMemo(() => {
    if (status !== 'broken') return report.rows
    return report.rows.filter((r) => r.status === 'broken' || r.status === 'missing')
  }, [report.rows, status])

  const mukhis = useMemo(() => [...new Set(db.beads.map((b) => b.mukhi))].sort((a, b) => a - b), [db.beads])
  const locations = useMemo(() => db.locations.filter((l) => l.active).sort((a, b) => a.name.localeCompare(b.name)), [db.locations])

  const exportCsv = () => {
    const csv: string[][] = [['Barcode', 'Mukhi', 'Grade', 'Status', 'Hops', 'Outbound trips', 'Current location', 'Days since first dispatch', 'Days since last movement', 'Journey']]
    rows.forEach((r) => csv.push([
      r.bead.barcode,
      String(r.bead.mukhi),
      r.bead.sizeTier,
      BEAD_MOVEMENT_META[r.status].label,
      String(r.hopCount),
      String(r.tripCount),
      locationDisplayName(db, r.currentLocation?.id),
      r.daysSinceFirstDispatch != null ? String(r.daysSinceFirstDispatch) : '',
      String(r.daysSinceLastMovement),
      r.hops.map((h) => locationDisplayName(db, h.location?.id)).join(' → '),
    ]))
    const txt = csv.map((row) => row.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `bead-movements-${status}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => { setStatus(f.id); setExpanded(null) }}
              className={`chip cursor-pointer border ${status === f.id ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600 hover:border-brand-300'}`}
            >
              {f.label}
            </button>
          ))}
          <button onClick={exportCsv} className="chip border border-ink-200 text-ink-600 hover:border-brand-400 ml-auto"><Download size={12} /> CSV</button>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <div className="text-xs text-ink-500 mb-1">Filter by Mukhi</div>
            <select className="input text-sm" value={mukhi ?? ''} onChange={(e) => setMukhi(e.target.value ? Number(e.target.value) : undefined)}>
              <option value="">All Mukhis</option>
              {mukhis.map((m) => <option key={m} value={m}>{m} Mukhi</option>)}
            </select>
          </div>
          <div>
            <div className="text-xs text-ink-500 mb-1">Filter by current location</div>
            <select className="input text-sm" value={currentLocationId} onChange={(e) => setCurrentLocationId(e.target.value)}>
              <option value="">All locations</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        </div>
      </Card>

      {/* Headline tiles — each one is a clickable shortcut to that status filter.
          Mirrors the chip row above, so the tile's coloured count doubles as a
          "jump to these rows" affordance. Active tile is outlined in brand. */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-5 gap-3">
        <MetricButton active={status === 'all_unsold'} onClick={() => { setStatus('all_unsold'); setExpanded(null) }} label="Tracked (non-sold)" value={report.totals.tracked} />
        <MetricButton active={status === 'in_motion'} onClick={() => { setStatus('in_motion'); setExpanded(null) }} label="In motion" value={report.totals.inMotion} sub="At exhibition / store / reserved" />
        <MetricButton active={status === 'round_tripped'} onClick={() => { setStatus('round_tripped'); setExpanded(null) }} label="Round-tripped" value={report.totals.roundTripped} tone="warn" sub="1 trip, back at Mumbai, unsold" />
        <MetricButton active={status === 'multi_trip'} onClick={() => { setStatus('multi_trip'); setExpanded(null) }} label="Multi-trip" value={report.totals.multiTrip} tone="warn" sub="≥2 trips, may indicate pricing issue" />
        <MetricButton active={status === 'broken'} onClick={() => { setStatus('broken'); setExpanded(null) }} label="Broken / Missing" value={report.totals.brokenOrMissing} tone={report.totals.brokenOrMissing > 0 ? 'bad' : undefined} />
      </Card>

      {/* Row list */}
      {rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-ink-500"><RouteIcon size={20} className="mx-auto text-ink-300 mb-2" />No beads match this filter.</Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-ink-100">
            {rows.map((row) => <MovementRow key={row.bead.id} row={row} db={db} expanded={expanded === row.bead.id} onToggle={() => setExpanded(expanded === row.bead.id ? null : row.bead.id)} />)}
          </div>
        </Card>
      )}
    </div>
  )
}

function MovementRow({ row, db, expanded, onToggle }: { row: BeadMovementRow; db: Database; expanded: boolean; onToggle: () => void }) {
  const meta = BEAD_MOVEMENT_META[row.status]
  // Human-readable breadcrumb — exhibition codes (EXH1, EXH2…) auto-expand to
  // their full identifier ("Pune Spiritual Expo · 22 May – 5 Jun 2026") so the
  // journey reads naturally and disambiguates repeated city visits.
  const breadcrumb = row.hops.map((h) => locationDisplayName(db, h.location?.id)).join('  →  ')
  return (
    <div className="px-4 py-3">
      <button onClick={onToggle} className="w-full text-left flex items-start gap-3">
        {expanded ? <ChevronDown size={16} className="mt-0.5 text-ink-400 shrink-0" /> : <ChevronRight size={16} className="mt-0.5 text-ink-400 shrink-0" />}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <code className="text-sm font-semibold text-ink-900">{row.bead.barcode}</code>
            <span className="text-xs text-ink-500">{row.bead.mukhi} Mukhi · {row.bead.sizeTier}</span>
            <Chip className={meta.chip}>{meta.label}</Chip>
            {row.tripCount > 0 && <Chip className="bg-ink-100 text-ink-600">{row.tripCount} trip{row.tripCount === 1 ? '' : 's'}</Chip>}
          </div>
          <div className="text-xs text-ink-600 mt-1 flex items-start gap-1">
            <RouteIcon size={11} className="text-ink-400 mt-0.5 shrink-0" />
            <span>{breadcrumb || 'No movement recorded'}</span>
          </div>
          <div className="text-[11px] text-ink-400 mt-0.5">
            Current: <strong className="text-ink-600">{locationDisplayName(db, row.currentLocation?.id)}</strong>
            {row.daysSinceFirstDispatch != null && <span> · {row.daysSinceFirstDispatch}d since first dispatch</span>}
            <span> · last move {row.daysSinceLastMovement}d ago</span>
          </div>
        </div>
      </button>
      {expanded && (
        <div className="mt-3 ml-7 border-l border-ink-100 pl-4 space-y-2">
          {row.events.map((ev, idx) => {
            const fromName = ev.fromLocationId ? locationDisplayName(db, ev.fromLocationId) : ''
            const toName = ev.toLocationId ? locationDisplayName(db, ev.toLocationId) : ''
            const label = MOVEMENT_TYPE_LABEL[ev.type] ?? ev.type
            const locStr = toName ? (fromName ? `${fromName} → ${toName}` : `to ${toName}`) : (fromName ? `from ${fromName}` : '')
            return (
              <div key={ev.id || idx} className="text-xs flex items-start gap-2">
                <span className="text-ink-400 tabular-nums shrink-0 w-32">{formatDateTime(ev.createdAt)}</span>
                <div className="flex-1">
                  <span className="font-semibold text-ink-700">{label}</span>
                  {locStr && <span className="text-ink-500"> · {locStr}</span>}
                  {ev.toState && <span className="text-ink-400"> · state → {ev.toState}</span>}
                  <span className="text-ink-400"> · by {userName(db, ev.byUserId)}</span>
                  {(ev.note || ev.reason) && <div className="text-ink-500 italic mt-0.5">"{ev.note || ev.reason}"</div>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ============================================================================
// Recommender Performance — per-recommender feedback rollup. Picker on the
// left lists every active recommender (sorted by who has the most awaiting
// reply); the right pane shows their stats + recent feedback comments + a
// link to drill into their full customer ledger.
// ============================================================================
export function RecommenderPerformancePanel({ db }: { db: Database }) {
  const rows = useMemo(() => recommendersWithFeedbackStats(db), [db])
  const [selectedId, setSelectedId] = useState<string>(rows[0]?.user.id ?? '')
  const selected = rows.find((r) => r.user.id === selectedId) ?? rows[0]
  const stats = selected ? feedbackStatsForUser(db, selected.user.id) : undefined

  if (rows.length === 0) {
    return <Card className="p-8 text-center text-sm text-ink-500">No active recommenders yet.</Card>
  }

  return (
    <div className="grid lg:grid-cols-3 gap-4">
      {/* Picker */}
      <Card className="p-3 lg:col-span-1 max-h-[600px] overflow-auto">
        <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-2 px-1">Pick a recommender</div>
        <div className="divide-y divide-ink-100">
          {rows.map((r) => {
            const active = r.user.id === selected?.user.id
            return (
              <button key={r.user.id} onClick={() => setSelectedId(r.user.id)} className={`w-full text-left flex items-center gap-2 px-2 py-2 rounded-lg ${active ? 'bg-brand-50 text-brand-700' : 'hover:bg-ink-50'}`}>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-ink-900">{r.user.name}</div>
                  <div className="text-[11px] text-ink-500">{r.saleCount} bill{r.saleCount === 1 ? '' : 's'} · {r.customerCount} customer{r.customerCount === 1 ? '' : 's'}</div>
                </div>
                {r.stats.awaitingReplyCount > 0 && <Chip className="bg-rose-100 text-rose-700">{r.stats.awaitingReplyCount}</Chip>}
              </button>
            )
          })}
        </div>
      </Card>

      {/* Detail */}
      <div className="lg:col-span-2 space-y-3">
        {selected && stats && (
          <>
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <div className="font-semibold text-ink-900 text-base">{selected.user.name}</div>
                  <div className="text-xs text-ink-500">{selected.user.email}{selected.user.phone ? ` · ${selected.user.phone}` : ''}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Link to="/feedback" className="btn-ghost text-xs"><MessageSquare size={12} /> Open feedback inbox</Link>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <Metric label="Bills" value={selected.saleCount} />
                <Metric label="Customers" value={selected.customerCount} />
                <Metric label="Submitted" value={stats.totalSubmitted} sub="lifetime" />
                <Metric label="Avg rating" value={stats.avgRating != null ? `${stats.avgRating.toFixed(1)} ★` : '—'} />
                <Metric label="Avg response" value={stats.avgResponseHours == null ? '—' : stats.avgResponseHours < 24 ? `${Math.round(stats.avgResponseHours)}h` : `${(stats.avgResponseHours / 24).toFixed(1)}d`} sub="reply time" />
              </div>
            </Card>

            <Card className="p-4 grid grid-cols-3 gap-3 text-center">
              <Metric label="Positive feedback" value={stats.sentimentBreakdown.positive} />
              <Metric label="Negative feedback" value={stats.sentimentBreakdown.negative} tone={stats.sentimentBreakdown.negative > 0 ? 'bad' : undefined} />
              <Metric label="Pending action" value={stats.pendingCount + stats.awaitingReplyCount} tone={stats.awaitingReplyCount > 0 ? 'warn' : undefined} sub={`${stats.pendingCount} to send · ${stats.awaitingReplyCount} to reply`} />
            </Card>

            <Card className="p-4">
              <div className="text-xs font-semibold text-ink-700 mb-2">Recent feedback</div>
              {stats.latest.length === 0 ? (
                <div className="text-xs text-ink-400 italic">No feedback rows for this recommender yet.</div>
              ) : (
                <div className="divide-y divide-ink-100">
                  {stats.latest.map((f) => {
                    const sale = db.sales.find((s) => s.id === f.saleId)
                    const customer = db.customers.find((c) => c.id === f.customerId)
                    return (
                      <div key={f.id} className="py-2.5">
                        <div className="flex items-center gap-2 flex-wrap text-sm">
                          <span className="font-semibold text-ink-900">{customer?.name ?? '—'}</span>
                          {sale && <Link to={`/bills/${sale.id}`} className="text-brand-700 hover:underline text-sm font-medium">{sale.billNo}</Link>}
                          {f.sentiment === 'positive' && <Chip className="bg-emerald-100 text-emerald-700">positive</Chip>}
                          {f.sentiment === 'negative' && <Chip className="bg-rose-100 text-rose-700">negative</Chip>}
                          {f.rating != null && <span className="text-xs tabular-nums text-amber-600">{f.rating} ★</span>}
                          {f.status === 'closed' && <Chip className="bg-ink-100 text-ink-500">resolved</Chip>}
                        </div>
                        {f.comment && <div className="text-xs text-ink-600 italic mt-1">"{f.comment}"</div>}
                        <div className="text-[11px] text-ink-400 mt-0.5">
                          {f.submittedAt ? `Submitted ${formatDate(f.submittedAt)}` : `Sale ${formatDate(sale?.createdAt)}`}
                          {f.responseNote && <span className="ml-1">· replied: "{f.responseNote.slice(0, 80)}{f.responseNote.length > 80 ? '…' : ''}"</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  )
}

function Title({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return <div className="font-semibold text-ink-900 mb-3 flex items-center gap-1.5">{icon}{children}</div>
}
function Metric({ label, value, tone, sub }: { label: string; value: React.ReactNode; tone?: 'bad' | 'warn'; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-ink-50 p-3">
      <div className={`text-xl font-bold tabular-nums ${tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-ink-900'}`}>{value}</div>
      <div className="text-[11px] text-ink-500">{label}</div>
      {sub && <div className="text-[10px] text-ink-400 mt-0.5">{sub}</div>}
    </div>
  )
}

/** Clickable variant of Metric — entire tile becomes a filter shortcut. Active
 *  state outlines the tile in brand colour so the user knows which filter is on.
 *  Keyboard-accessible (native <button> semantics + focus ring). */
function MetricButton({ label, value, tone, sub, active, onClick }: { label: string; value: React.ReactNode; tone?: 'bad' | 'warn'; sub?: React.ReactNode; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-xl p-3 transition border focus:outline-none focus:ring-2 focus:ring-brand-300 ${active ? 'bg-brand-50 border-brand-300 shadow-sm' : 'bg-ink-50 border-transparent hover:bg-ink-100 hover:border-ink-200'}`}
      aria-pressed={active}
    >
      <div className={`text-xl font-bold tabular-nums ${tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-ink-900'}`}>{value}</div>
      <div className="text-[11px] text-ink-500">{label}</div>
      {sub && <div className="text-[10px] text-ink-400 mt-0.5">{sub}</div>}
    </button>
  )
}
