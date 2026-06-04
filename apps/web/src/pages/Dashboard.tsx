// ============================================================================
// Dashboard — perm-driven widget grid. Each widget below declares which
// permission(s) gate it; the page filters by the signed-in user's perm set
// and renders only the matching widgets. So when an admin tweaks a role in
// rbac.ts, dashboards auto-adapt — no code edit.
//
// Three sections:
//   • KPI       — top-of-page tiles (max 4 visible per user).
//   • Queue     — actionable cards linking to the page where the user acts.
//   • Insights  — charts + leaderboards. Founders see the full executive set;
//                 roles with `reports.view` see a slim "my contribution" chart.
// Sections render only if at least one widget passes the gate.
// ============================================================================

import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import {
  Boxes, Wallet, ShieldAlert, TrendingUp, Gem, Clock, ArrowRight, FlaskConical,
  Send, MessageSquare, Tent, Hourglass, Store as StoreIcon, Award,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useDb } from '@/data/store'
import { PageHeader, StatCard, Card, Chip } from '@/components/ui'
import { BarChartCard, DonutCard } from '@/components/Charts'
import { inr, compactInr, formatDate } from '@/lib/format'
import { BEAD_STATE_META } from '@/lib/stateMachine'
import type { BeadState, Database, Sale, User } from '@/lib/types'
import type { Permission } from '@/lib/rbac'
import {
  inventoryStats, salesStats, riskStats, operationalStats, customerStats, locationStock, userName,
  userExhibitions, userStores, pendingStoreDispatches, billPaymentStatus, BILL_PAYMENT_STATUS_META, agedStockReport,
  feedbackStatsForUser,
} from '@/lib/selectors'

// Context passed to every widget render. Keeping it a single object so adding
// new derived stats later doesn't ripple through every widget signature.
interface Ctx { db: Database; user: User; canAny: (perms: Permission[]) => boolean }

interface Widget {
  id: string
  perms: Permission[]                 // ANY-of match — user gets the widget if they have AT LEAST one perm
  section: 'kpi' | 'queue' | 'insights' | 'insightsSlim'
  render: (ctx: Ctx) => ReactNode
}

// ----------------------------------------------------------------------------
// KPI widgets — top-of-page summary tiles. Order matters: first 4 visible win.
// ----------------------------------------------------------------------------
const kpiWidgets: Widget[] = [
  {
    id: 'kpi-revenue-all',
    perms: ['reports.executive'],
    section: 'kpi',
    render: ({ db }) => {
      const s = salesStats(db)
      return <StatCard label="Revenue (all-time)" tone="good" icon={<TrendingUp size={16} />} value={compactInr(s.revenue)} sub={`${inr(s.dues)} dues outstanding`} />
    },
  },
  {
    id: 'kpi-sellable-value',
    perms: ['inventory.view'],
    section: 'kpi',
    render: ({ db }) => {
      const inv = inventoryStats(db)
      return <StatCard label="Sellable stock value" tone="brand" icon={<Wallet size={16} />} value={compactInr(inv.sellableValue)} sub={`${inv.sellableCount} sellable beads`} />
    },
  },
  {
    id: 'kpi-total-certified',
    perms: ['inventory.view'],
    section: 'kpi',
    render: ({ db }) => {
      const inv = inventoryStats(db)
      return <StatCard label="Total certified beads" tone="default" icon={<Boxes size={16} />} value={inv.totalBeads} sub={`${inv.uncertifiedQty} awaiting certification`} />
    },
  },
  {
    id: 'kpi-open-risks',
    perms: ['reconciliation.manage'],
    section: 'kpi',
    render: ({ db }) => {
      const r = riskStats(db)
      const tot = r.missingCount + r.brokenCount + r.openDiscrepancies
      return <StatCard label="Open risks" tone={tot > 0 ? 'bad' : 'good'} icon={<ShieldAlert size={16} />} value={tot} sub={`${compactInr(r.lossValue)} at risk`} />
    },
  },
  {
    id: 'kpi-aged-stock',
    perms: ['inventory.view'],
    section: 'kpi',
    render: ({ db }) => {
      const r = agedStockReport(db)
      const oldBucket = r.buckets.find((b) => b.key === '180_plus')?.count ?? 0
      return <StatCard label="Aged stock (180+ days)" tone={oldBucket > 0 ? 'warn' : 'default'} icon={<Hourglass size={16} />} value={oldBucket} sub={`Median age ${r.medianDays}d`} />
    },
  },
  // Role-focused KPIs — these fire instead of the executive ones for narrower roles
  {
    id: 'kpi-lab-batches',
    perms: ['lab.manage'],
    section: 'kpi',
    render: ({ db, user }) => {
      const pending = db.labBatches.filter((b) => !b.claimedByUserId).length
      const mine = db.labBatches.filter((b) => b.claimedByUserId === user.id).length
      return <StatCard label="Lab batches" tone={pending > 0 ? 'warn' : 'default'} icon={<FlaskConical size={16} />} value={pending} sub={`${mine} claimed by me`} />
    },
  },
  {
    id: 'kpi-inspection-queue',
    perms: ['inspection.manage'],
    section: 'kpi',
    render: ({ db }) => {
      const ops = operationalStats(db)
      return <StatCard label="Awaiting inspection" tone={ops.uninspected > 0 ? 'warn' : 'default'} icon={<Boxes size={16} />} value={ops.uninspected} sub="lots in queue" />
    },
  },
  {
    id: 'kpi-my-exhibitions',
    perms: ['exhibition.operate'],
    section: 'kpi',
    render: ({ db, user }) => {
      const mine = userExhibitions(db, user.id).filter((e) => e.status !== 'closed')
      return <StatCard label="My exhibitions" icon={<Tent size={16} />} value={mine.length} sub={mine.map((e) => e.name).slice(0, 2).join(' · ') || 'None active'} />
    },
  },
  {
    id: 'kpi-my-stores',
    perms: ['store.accept'],
    section: 'kpi',
    render: ({ db, user }) => {
      const mine = userStores(db, user.id)
      const pending = mine.reduce((s, st) => s + pendingStoreDispatches(db, st.id).length, 0)
      return <StatCard label="My stores · pending inward" tone={pending > 0 ? 'warn' : 'default'} icon={<StoreIcon size={16} />} value={pending} sub={mine.map((s) => s.name.replace(' Retail Store', '')).join(' · ') || 'No stores'} />
    },
  },
  {
    id: 'kpi-open-dues',
    perms: ['pos.edit'],
    section: 'kpi',
    render: ({ db }) => {
      const dueCount = db.sales.filter((s) => s.kind !== 'credit_note' && s.dueTotal > 0).length
      const dueTotal = db.sales.filter((s) => s.kind !== 'credit_note').reduce((s, x) => s + x.dueTotal, 0)
      return <StatCard label="Open dues" tone={dueTotal > 0 ? 'warn' : 'good'} icon={<Wallet size={16} />} value={compactInr(dueTotal)} sub={`${dueCount} bill${dueCount === 1 ? '' : 's'} pending`} />
    },
  },
  {
    id: 'kpi-pending-feedback',
    perms: ['feedback.manage'],
    section: 'kpi',
    render: ({ db }) => {
      const ops = operationalStats(db)
      return <StatCard label="Feedback pending" tone={ops.pendingFeedback > 0 ? 'warn' : 'default'} icon={<MessageSquare size={16} />} value={ops.pendingFeedback} sub="45-day follow-ups" />
    },
  },
]

// ----------------------------------------------------------------------------
// Queue widgets — actionable cards. Each links to the page where the user acts.
// ----------------------------------------------------------------------------
const queueWidgets: Widget[] = [
  {
    id: 'queue-lab-batches',
    perms: ['lab.manage'],
    section: 'queue',
    render: ({ db, user }) => {
      const claimable = db.labBatches.filter((b) => !b.claimedByUserId)
      const mine = db.labBatches.filter((b) => b.claimedByUserId === user.id)
      return (
        <QueueCard title="RRTL Lab" icon={<FlaskConical size={16} />} to="/lab">
          <Row label="Claimable batches" value={<Chip className="bg-amber-100 text-amber-700">{claimable.length}</Chip>} />
          <Row label="Claimed by me" value={<Chip className="bg-brand-100 text-brand-700">{mine.length}</Chip>} />
          <Row label="High-priority lots" value={<Chip className="bg-rose-100 text-rose-700">{db.lots.filter((l) => l.testPriority === 'high' && ['sent_to_lab', 'partially_certified'].includes(l.state)).length}</Chip>} />
        </QueueCard>
      )
    },
  },
  {
    id: 'queue-inspection',
    perms: ['inspection.manage'],
    section: 'queue',
    render: ({ db }) => {
      const inspBay = db.locations.find((l) => l.type === 'inspection')
      const inBay = inspBay ? db.lots.filter((l) => l.locationId === inspBay.id && l.quantity > 0).length : 0
      return (
        <QueueCard title="Visual Inspection" icon={<Boxes size={16} />} to="/inspection">
          <Row label="Lots in the bay" value={<Chip className="bg-amber-100 text-amber-700">{inBay}</Chip>} />
          <Row label="Inspection requests open" value={<Chip className="bg-ink-100 text-ink-700">{db.inspectionRequests.length}</Chip>} />
        </QueueCard>
      )
    },
  },
  {
    id: 'queue-my-stores',
    perms: ['store.accept'],
    section: 'queue',
    render: ({ db, user }) => {
      const mine = userStores(db, user.id)
      if (mine.length === 0) return null
      return (
        <QueueCard title="My stores" icon={<StoreIcon size={16} />} to="/stores">
          {mine.map((s) => {
            const pending = pendingStoreDispatches(db, s.id).length
            return <Row key={s.id} label={s.name} value={pending > 0 ? <Chip className="bg-amber-100 text-amber-700">{pending} inward</Chip> : <Chip className="bg-ink-100 text-ink-500">caught up</Chip>} />
          })}
        </QueueCard>
      )
    },
  },
  {
    id: 'queue-my-exhibitions',
    perms: ['exhibition.operate'],
    section: 'queue',
    render: ({ db, user }) => {
      const mine = userExhibitions(db, user.id).filter((e) => e.status !== 'closed')
      if (mine.length === 0) return null
      return (
        <QueueCard title="My exhibitions" icon={<Tent size={16} />} to="/exhibitions">
          {mine.map((e) => {
            const bills = db.sales.filter((s) => s.exhibitionId === e.id).length
            return <Row key={e.id} label={e.name} value={<Chip className="bg-emerald-100 text-emerald-700">{bills} bill{bills === 1 ? '' : 's'}</Chip>} />
          })}
        </QueueCard>
      )
    },
  },
  {
    id: 'queue-bill-dues',
    perms: ['pos.edit'],
    section: 'queue',
    render: ({ db }) => {
      const ops = operationalStats(db)
      const pendingCheques = db.sales.flatMap((s) => s.payments).filter((p) => p.mode === 'cheque' && p.status === 'pending').length
      const dueCount = db.sales.filter((s) => s.kind !== 'credit_note' && s.dueTotal > 0).length
      return (
        <QueueCard title="Bill follow-ups" icon={<Wallet size={16} />} to="/pos">
          <Row label="Bills with dues" value={<Chip className="bg-amber-100 text-amber-700">{dueCount}</Chip>} />
          <Row label="Pending cheques" value={<Chip className="bg-amber-100 text-amber-700">{pendingCheques}</Chip>} />
          <Row label="Open feedback" value={<Chip className="bg-ink-100 text-ink-700">{ops.pendingFeedback}</Chip>} />
        </QueueCard>
      )
    },
  },
  {
    id: 'queue-transfers',
    perms: ['inventory.transition'],
    section: 'queue',
    render: ({ db }) => {
      const inFlight = db.dispatches.filter((d) => d.status === 'dispatched' || d.status === 'in_transit').length
      const ops = operationalStats(db)
      return (
        <QueueCard title="Transfers & dispatch" icon={<Send size={16} />} to="/transfer-out">
          <Row label="In transit" value={<Chip className="bg-sky-100 text-sky-700">{inFlight}</Chip>} />
          <Row label="Awaiting certification" value={<Chip className="bg-amber-100 text-amber-700">{ops.pendingCert}</Chip>} />
        </QueueCard>
      )
    },
  },
  {
    id: 'queue-risk',
    perms: ['reconciliation.manage'],
    section: 'queue',
    render: ({ db }) => {
      const r = riskStats(db)
      return (
        <QueueCard title="Risk & reconciliation" icon={<ShieldAlert size={16} />} to="/reconciliation">
          <Row label="Missing beads" value={<Chip className="bg-red-100 text-red-700">{r.missingCount}</Chip>} />
          <Row label="Broken / damaged" value={<Chip className="bg-rose-100 text-rose-700">{r.brokenCount}</Chip>} />
          <Row label="Open discrepancies" value={<Chip className="bg-amber-100 text-amber-700">{r.openDiscrepancies}</Chip>} />
          <Row label="Edited bills" value={<Chip className="bg-ink-100 text-ink-600">{r.editedBills}</Chip>} />
        </QueueCard>
      )
    },
  },
  {
    id: 'queue-feedback',
    perms: ['feedback.manage'],
    section: 'queue',
    render: ({ db }) => {
      const c = customerStats(db)
      const ops = operationalStats(db)
      return (
        <QueueCard title="Feedback & customers" icon={<MessageSquare size={16} />} to="/feedback">
          <Row label="Pending follow-up" value={<Chip className="bg-amber-100 text-amber-700">{ops.pendingFeedback}</Chip>} />
          <Row label="Negative sentiment" value={<Chip className="bg-orange-100 text-orange-700">{c.negative}</Chip>} />
          <Row label="VIP customers" value={<Chip className="bg-brand-100 text-brand-700">{c.vip}</Chip>} />
        </QueueCard>
      )
    },
  },
  // Personal feedback card for recommenders — their own response rate, avg
  // rating, sentiment split, latest comment. Lives in the queue section so it
  // shows up alongside their other actionable cards.
  {
    id: 'queue-my-feedback',
    perms: ['feedback.manage'],
    section: 'queue',
    render: ({ db, user }) => {
      // Founder / admin / support see the global Feedback queue tile above;
      // skip this personal one so they don't get duplicates with confusing
      // empty stats (they wouldn't be tagged as a recommender on most sales).
      if (user.role === 'founder' || user.role === 'admin' || user.role === 'support') return null
      const stats = feedbackStatsForUser(db, user.id)
      const latest = stats.latest[0]
      const respHoursLabel = stats.avgResponseHours == null
        ? '—'
        : stats.avgResponseHours < 24
          ? `${Math.round(stats.avgResponseHours)}h`
          : `${(stats.avgResponseHours / 24).toFixed(1)}d`
      return (
        <QueueCard title="My customer feedback" icon={<MessageSquare size={16} />} to="/feedback">
          <Row label="Pending request" value={<Chip className={stats.pendingCount > 0 ? 'bg-amber-100 text-amber-700' : 'bg-ink-100 text-ink-600'}>{stats.pendingCount}</Chip>} />
          <Row label="Awaiting reply" value={<Chip className={stats.awaitingReplyCount > 0 ? 'bg-rose-100 text-rose-700' : 'bg-ink-100 text-ink-600'}>{stats.awaitingReplyCount}</Chip>} />
          <Row label="Avg rating" value={
            <span className="text-sm font-semibold tabular-nums">
              {stats.avgRating != null ? `${stats.avgRating.toFixed(1)} ★` : '—'}
              <span className="text-ink-400 text-xs"> ({stats.totalSubmitted})</span>
            </span>
          } />
          <Row label="Avg response time" value={<span className="text-sm font-semibold tabular-nums">{respHoursLabel}</span>} />
          {(stats.sentimentBreakdown.positive + stats.sentimentBreakdown.negative) > 0 && (
            <Row label="Sentiment" value={(
              <span className="flex items-center gap-1.5 text-xs">
                {stats.sentimentBreakdown.positive > 0 && <Chip className="bg-emerald-100 text-emerald-700">{stats.sentimentBreakdown.positive} positive</Chip>}
                {stats.sentimentBreakdown.negative > 0 && <Chip className="bg-rose-100 text-rose-700">{stats.sentimentBreakdown.negative} negative</Chip>}
              </span>
            )} />
          )}
          {latest?.comment && (
            <div className="text-[11px] text-ink-500 italic mt-2 line-clamp-2">"Latest: {latest.comment}"</div>
          )}
        </QueueCard>
      )
    },
  },
]

// ----------------------------------------------------------------------------
// Insights — full executive set (founder/admin) + a slim per-user contribution
// chart for everyone else with `reports.view`.
// ----------------------------------------------------------------------------
const insightsWidgets: Widget[] = [
  {
    id: 'insights-state-mix',
    perms: ['reports.executive'],
    section: 'insights',
    render: ({ db }) => {
      const inv = inventoryStats(db)
      const stateData = (Object.keys(BEAD_STATE_META) as BeadState[])
        .map((s) => ({ key: BEAD_STATE_META[s].label, value: inv.byState[s] ?? 0 }))
        .filter((d) => d.value > 0)
      return (
        <Card className="p-4 lg:col-span-2">
          <div className="font-semibold text-ink-900 mb-3">Inventory by lifecycle state</div>
          <BarChartCard data={stateData} />
        </Card>
      )
    },
  },
  {
    id: 'insights-location-mix',
    perms: ['reports.executive'],
    section: 'insights',
    render: ({ db }) => {
      const locData = locationStock(db).filter((l) => l.value > 0).map((l) => ({ key: l.location.code, value: l.value }))
      return (
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-3">Stock value by location</div>
          <DonutCard data={locData} money />
        </Card>
      )
    },
  },
  {
    id: 'insights-by-mukhi',
    perms: ['reports.executive'],
    section: 'insights',
    render: ({ db }) => {
      const sales = salesStats(db)
      return (
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-3">Sales by Mukhi</div>
          <BarChartCard data={sales.byMukhi.slice(0, 6)} money height={200} />
        </Card>
      )
    },
  },
  {
    id: 'insights-by-recommender',
    perms: ['reports.executive'],
    section: 'insights',
    render: ({ db }) => {
      const sales = salesStats(db)
      return (
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-3">Sales by recommender</div>
          <BarChartCard data={sales.byRecommender.map((r) => ({ key: userName(db, r.key).split(' ')[0], value: r.value }))} money height={200} />
        </Card>
      )
    },
  },
  {
    id: 'insights-highvalue',
    perms: ['reports.executive'],
    section: 'insights',
    render: ({ db }) => {
      const inv = inventoryStats(db)
      const sales = salesStats(db)
      return (
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-3">High-value holdings</div>
          <div className="flex items-center gap-3 mb-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-brand-50 text-brand-600"><Gem size={22} /></div>
            <div>
              <div className="text-2xl font-bold tabular-nums">{compactInr(inv.highValueAmount)}</div>
              <div className="text-xs text-ink-500">{inv.highValueCount} premium bead{inv.highValueCount === 1 ? '' : 's'} in founder custody — 14 Mukhi+, 1 Mukhi XL, named varieties</div>
            </div>
          </div>
          <div className="text-xs text-ink-500 border-t border-ink-100 pt-2">
            Combo revenue {compactInr(sales.comboRevenue)} · Loose {compactInr(sales.looseRevenue)}
          </div>
        </Card>
      )
    },
  },
  // Top customers by lifetime value — full-width prominent card for founders. Each
  // bar is a click-through to that customer's full ledger. Pairs the existing
  // Reports → Customers LTV chart with a Dashboard-level surface so it's the
  // first thing the founder sees in the insights row.
  {
    id: 'insights-ltv-leaderboard',
    perms: ['reports.executive'],
    section: 'insights',
    render: ({ db }) => {
      const c = customerStats(db)
      const top = c.ltv.filter((x) => x.spend > 0).slice(0, 6)
      return (
        <Card className="p-4 lg:col-span-3">
          <div className="flex items-center justify-between mb-3">
            <div className="font-semibold text-ink-900 flex items-center gap-1.5"><Award size={14} className="text-brand-600" /> Top customers by lifetime value</div>
            <Link to="/customers" className="text-xs text-brand-700 hover:underline">View all customers →</Link>
          </div>
          {top.length === 0 ? (
            <div className="text-sm text-ink-400">No sales yet.</div>
          ) : (
            <div className="grid lg:grid-cols-5 gap-3">
              <div className="lg:col-span-3">
                <BarChartCard data={top.map((x) => ({ key: x.customer.name.split(' ').slice(0, 2).join(' '), value: x.spend }))} money height={200} />
              </div>
              <div className="lg:col-span-2 space-y-1.5">
                {top.map((x, i) => {
                  const dueTotal = db.sales.filter((s) => s.customerId === x.customer.id && s.kind !== 'credit_note').reduce((s, sx) => s + sx.dueTotal, 0)
                  return (
                    <Link key={x.customer.id} to={`/customers/${x.customer.id}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-brand-50">
                      <span className={`grid place-items-center h-6 w-6 rounded-full text-[11px] font-bold ${i === 0 ? 'bg-amber-100 text-amber-700' : i === 1 ? 'bg-ink-100 text-ink-600' : i === 2 ? 'bg-orange-100 text-orange-700' : 'bg-ink-50 text-ink-500'}`}>{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-ink-800 truncate">{x.customer.name}</div>
                        <div className="text-[11px] text-ink-500">{x.orders} order{x.orders === 1 ? '' : 's'}{dueTotal > 0 ? ` · ${inr(dueTotal)} due` : ''}</div>
                      </div>
                      <div className="text-sm font-bold text-ink-900 tabular-nums shrink-0">{compactInr(x.spend)}</div>
                    </Link>
                  )
                })}
              </div>
            </div>
          )}
        </Card>
      )
    },
  },
  // Slim insights — only fires for roles with reports.view but NOT reports.executive.
  // Renders inside the same insights grid but as a single full-width card.
  {
    id: 'insights-slim-my-sales',
    perms: ['reports.view'],
    section: 'insightsSlim',
    render: ({ db, user }) => {
      // Sum the user's contribution this calendar month — as recommender OR as accountant.
      const now = new Date()
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
      const mineThisMonth = db.sales.filter((s) =>
        s.kind !== 'credit_note' &&
        +new Date(s.createdAt) >= monthStart &&
        (s.recommenderUserId === user.id || s.accountantUserId === user.id),
      )
      const total = mineThisMonth.reduce((sum, s) => sum + s.grandTotal, 0)
      const recCount = mineThisMonth.filter((s) => s.recommenderUserId === user.id).length
      const accCount = mineThisMonth.filter((s) => s.accountantUserId === user.id).length
      return (
        <Card className="p-4 lg:col-span-3">
          <div className="font-semibold text-ink-900 mb-2 flex items-center gap-1.5"><Award size={14} /> My contribution this month</div>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-ink-50 p-3"><div className="text-xl font-bold tabular-nums">{compactInr(total)}</div><div className="text-[11px] text-ink-500">Total billed</div></div>
            <div className="rounded-xl bg-ink-50 p-3"><div className="text-xl font-bold tabular-nums">{recCount}</div><div className="text-[11px] text-ink-500">As recommender</div></div>
            <div className="rounded-xl bg-ink-50 p-3"><div className="text-xl font-bold tabular-nums">{accCount}</div><div className="text-[11px] text-ink-500">As accountant</div></div>
          </div>
          {mineThisMonth.length > 0 && (
            <div className="mt-3 text-xs text-ink-500">
              Latest: <code className="font-semibold text-ink-700">{mineThisMonth[0].billNo}</code> · {formatDate(mineThisMonth[0].createdAt)} · {inr(mineThisMonth[0].grandTotal)}
            </div>
          )}
        </Card>
      )
    },
  },
]

// ----------------------------------------------------------------------------
// Main page — filters + renders.
// ----------------------------------------------------------------------------
export default function Dashboard() {
  const { user, can, canAny } = useAuth()
  const db = useDb()
  if (!user) return null
  const ctx: Ctx = { db, user, canAny }

  // Filter by perm + render. The first 4 KPI matches win the top row.
  const kpis = kpiWidgets.filter((w) => canAny(w.perms)).slice(0, 4)
  const queues = queueWidgets.filter((w) => canAny(w.perms))
  const isExecutive = can('reports.executive')
  const insights = isExecutive ? insightsWidgets.filter((w) => w.section === 'insights' && canAny(w.perms)) : []
  const slim = !isExecutive ? insightsWidgets.filter((w) => w.section === 'insightsSlim' && canAny(w.perms)) : []

  return (
    <div>
      <PageHeader
        title={
          <span className="flex flex-col">
            <span>🙏 Namaste {user.name}</span>
            <span className="text-base font-medium text-brand-700 mt-1 tracking-wide">ॐ Om Namah Shivay</span>
          </span>
        }
        subtitle={isExecutive ? 'Executive overview across inventory, sales, risk and operations.' : 'Your workspace at a glance.'}
      />

      {kpis.length > 0 && (
        <div className={`grid gap-3 mb-6 ${kpis.length >= 4 ? 'grid-cols-2 lg:grid-cols-4' : kpis.length === 3 ? 'grid-cols-2 lg:grid-cols-3' : 'grid-cols-2'}`}>
          {kpis.map((w) => <div key={w.id}>{w.render(ctx)}</div>)}
        </div>
      )}

      {insights.length > 0 && (
        <>
          <div className="grid lg:grid-cols-3 gap-4 mb-4">
            {insights.slice(0, 2).map((w) => <div key={w.id} className="contents">{w.render(ctx)}</div>)}
          </div>
          <div className="grid lg:grid-cols-3 gap-4 mb-4">
            {insights.slice(2).map((w) => <div key={w.id} className="contents">{w.render(ctx)}</div>)}
          </div>
        </>
      )}

      {slim.length > 0 && (
        <div className="grid lg:grid-cols-3 gap-4 mb-4">
          {slim.map((w) => <div key={w.id} className="contents">{w.render(ctx)}</div>)}
        </div>
      )}

      {queues.length > 0 && (
        <div className="grid lg:grid-cols-3 gap-4 mb-4">
          {queues.map((w) => <div key={w.id} className="contents">{w.render(ctx)}</div>)}
        </div>
      )}

    </div>
  )
}

// ----------------------------------------------------------------------------
// Tiny building blocks shared across widgets.
// ----------------------------------------------------------------------------
function QueueCard({ title, icon, to, children }: { title: string; icon: ReactNode; to: string; children: ReactNode }) {
  return (
    <Card className="p-4">
      <Link to={to} className="flex items-center justify-between mb-3 group">
        <div className="font-semibold text-ink-900 flex items-center gap-1.5">{icon} {title}</div>
        <ArrowRight size={14} className="text-ink-400 group-hover:text-brand-600" />
      </Link>
      <div className="space-y-2 text-sm">{children}</div>
    </Card>
  )
}
function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-600">{label}</span>
      {value}
    </div>
  )
}
// Silence unused — Sale is referenced in widget types via inference, keep import.
type _unused = Sale
