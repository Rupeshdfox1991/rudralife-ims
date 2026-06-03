import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, ArrowRight, BarChart3, ChevronRight, TrendingUp, Boxes, AlertTriangle, Receipt, Sparkles } from 'lucide-react'
import { useDb } from '@/data/store'
import { useAuth } from '@/contexts/AuthContext'
import { Card, Chip } from '@/components/ui'
import { compactInr } from '@/lib/format'
import { inventoryStats, salesStats, riskStats, operationalStats } from '@/lib/selectors'
import { computeInsights } from '@/lib/insights'
import { CATEGORIES, REPORTS, reportsForCategory, searchReports } from './registry'
import InsightsReport from './InsightsReport'

function firstName(full?: string): string {
  if (!full) return 'there'
  const parts = full.trim().split(/\s+/).filter((p) => !/^(dr\.?|mr\.?|mrs\.?|ms\.?|smt\.?|shri)$/i.test(p))
  return parts[0] ?? 'there'
}

export default function ReportsHub() {
  const db = useDb()
  const { user } = useAuth()
  const [q, setQ] = useState('')

  const inv = useMemo(() => inventoryStats(db), [db])
  const sales = useMemo(() => salesStats(db), [db])
  const risk = useMemo(() => riskStats(db), [db])
  const ops = useMemo(() => operationalStats(db), [db])
  const insightCount = useMemo(() => computeInsights(db).length, [db])

  const matches = useMemo(() => searchReports(q), [q])
  const isSearching = !!q.trim()

  return (
    <div>
      {/* Hero */}
      <div className="rounded-2xl bg-gradient-to-br from-brand-50 via-amber-50 to-rose-50 border border-brand-100 px-6 sm:px-10 py-10 mb-6 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/70 border border-brand-100 text-xs font-medium text-brand-700 mb-3">
          <BarChart3 size={13} /> Reports & Intelligence
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-ink-900 tracking-tight">What do you want to know, {firstName(user?.name)}?</h1>
        <p className="text-sm text-ink-600 mt-2 max-w-xl mx-auto">Every report at a glance — sales, inventory, customers, operations, and AI alerts over your live data.</p>
        <div className="relative max-w-2xl mx-auto mt-5">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a report (e.g. recommender, ageing, ltv, broken, refunds…)"
            className="w-full rounded-xl border border-ink-200 bg-white pl-11 pr-4 py-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-300 focus:border-brand-400"
          />
          {isSearching && (
            <div className="mt-2 text-xs text-ink-500">
              <strong className="text-ink-700">{matches.length}</strong> report{matches.length === 1 ? '' : 's'} match "{q}"
              {matches.length === 0 && <span className="ml-2 text-rose-600">No results.</span>}
            </div>
          )}
        </div>
      </div>

      {/* AI insights — always open at the top so the founder sees today's
          anomalies / dues / ageing stock without a click. Empty state still
          renders (the component handles it) so the founder gets visual
          confirmation that the engine is running even on quiet days. */}
      {!isSearching && (
        <div className="mb-6">
          <InsightsReport />
        </div>
      )}

      {/* KPI strip — clickable to the report it drills into */}
      {!isSearching && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          <KpiTile to="/reports/sales" icon={<TrendingUp size={14} />} label="Revenue" value={compactInr(sales.revenue)} sub={`${compactInr(sales.dues)} dues`} tint="emerald" />
          <KpiTile to="/reports/inventory" icon={<Boxes size={14} />} label="Sellable stock" value={compactInr(inv.sellableValue)} sub={`${inv.totalBeads} beads`} tint="sky" />
          <KpiTile to="/reports/risk" icon={<AlertTriangle size={14} />} label="Open risks" value={risk.openDiscrepancies + risk.missingCount + risk.brokenCount} sub={`${compactInr(risk.lossValue)} at risk`} tint="amber" tone={risk.openDiscrepancies + risk.missingCount + risk.brokenCount > 0 ? 'warn' : undefined} />
          <KpiTile to="/reports/operational" icon={<Receipt size={14} />} label="Pending dues" value={ops.pendingDues} sub={`${ops.pendingCheques} cheques to deposit`} tint="violet" tone={ops.pendingDues > 0 ? 'warn' : undefined} />
        </div>
      )}

      {/* When searching, flat list of matches */}
      {isSearching && matches.length > 0 && (
        <Card className="divide-y divide-ink-100 mb-8">
          {matches.map((r) => {
            const cat = CATEGORIES.find((c) => c.id === r.category)!
            return (
              <Link key={r.id} to={`/reports/${r.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-brand-50">
                <span className={`grid place-items-center h-9 w-9 rounded-lg ${cat.tint.bg} ${cat.tint.text} shrink-0`}>{r.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-ink-900">{r.title}</div>
                  <div className="text-[11px] text-ink-500 mt-0.5">{cat.label}</div>
                  <div className="text-xs text-ink-600 mt-0.5">{r.blurb}</div>
                </div>
                <ArrowRight size={15} className="text-ink-400 mt-2 shrink-0" />
              </Link>
            )
          })}
        </Card>
      )}

      {/* Category sections — only when not searching, OR show categories of matched reports */}
      {!isSearching && CATEGORIES.map((cat) => {
        const reports = reportsForCategory(cat.id)
        if (reports.length === 0) return null
        return (
          <section key={cat.id} id={cat.id} className="mb-8 scroll-mt-24">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <div>
                <h2 className="text-base font-semibold text-ink-900">{cat.label}</h2>
                <div className="text-xs text-ink-500 mt-0.5">{cat.blurb}</div>
              </div>
              <Chip className={`${cat.tint.bg} ${cat.tint.text}`}>{reports.length} report{reports.length === 1 ? '' : 's'}</Chip>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {reports.map((r) => (
                <ReportTile key={r.id} report={r} categoryTint={cat.tint} insightCount={r.id === 'insights' ? insightCount : undefined} />
              ))}
            </div>
          </section>
        )
      })}

      {!isSearching && (
        <Card className="p-6 bg-gradient-to-br from-ink-50 to-white border-ink-100 text-sm text-ink-600 flex items-start gap-3">
          <Sparkles size={16} className="text-brand-600 mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold text-ink-900 mb-1">More reports coming</div>
            <div>
              Need a pivot that isn't here yet — per-channel P&L, exhibition profitability, ageing trends over time? Tell DFOX what you'd watch every week and it'll get added to this hub.
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}

function ReportTile({ report, categoryTint, insightCount }: { report: typeof REPORTS[number]; categoryTint: typeof CATEGORIES[number]['tint']; insightCount?: number }) {
  return (
    <Link to={`/reports/${report.id}`} className="group">
      <Card className="p-4 h-full hover:border-brand-400 hover:shadow-lift transition flex flex-col">
        <div className="flex items-start gap-3 mb-2">
          <span className={`grid place-items-center h-10 w-10 rounded-xl ${categoryTint.bg} ${categoryTint.text} shrink-0`}>{report.icon}</span>
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-ink-900 leading-tight">{report.title}</div>
          </div>
          {insightCount != null && insightCount > 0 && (
            <Chip className="bg-brand-100 text-brand-700">{insightCount}</Chip>
          )}
        </div>
        <div className="text-xs text-ink-600 leading-relaxed flex-1">{report.blurb}</div>
        <div className="flex items-center gap-1 text-xs font-semibold text-brand-700 mt-3 group-hover:underline">
          Open <ChevronRight size={12} />
        </div>
      </Card>
    </Link>
  )
}

function KpiTile({ to, icon, label, value, sub, tint, tone }: { to: string; icon: React.ReactNode; label: string; value: React.ReactNode; sub?: string; tint: 'emerald' | 'sky' | 'amber' | 'violet'; tone?: 'warn' }) {
  const TINT: Record<typeof tint, string> = {
    emerald: 'bg-emerald-50 text-emerald-700',
    sky: 'bg-sky-50 text-sky-700',
    amber: 'bg-amber-50 text-amber-700',
    violet: 'bg-violet-50 text-violet-700',
  }
  return (
    <Link to={to} className="group">
      <Card className="p-3 hover:border-brand-400 hover:shadow-lift transition">
        <div className="flex items-center gap-2 mb-1">
          <span className={`grid place-items-center h-7 w-7 rounded-lg ${TINT[tint]}`}>{icon}</span>
          <span className="text-[11px] uppercase tracking-wide text-ink-500 font-semibold">{label}</span>
        </div>
        <div className={`text-xl font-bold tabular-nums ${tone === 'warn' ? 'text-amber-600' : 'text-ink-900'}`}>{value}</div>
        {sub && <div className="text-[10px] text-ink-400 mt-0.5">{sub}</div>}
      </Card>
    </Link>
  )
}
