import { useMemo, useState } from 'react'
import { ClipboardCheck, Download, Filter, X, ChevronRight, Building2 } from 'lucide-react'
import { useDb } from '@/data/store'
import { Card, Chip } from '@/components/ui'
import { formatDate, formatDateTime } from '@/lib/format'
import { inspectionActivity, locationName, userName, userHasRole } from '@/lib/selectors'
import { useAuth } from '@/contexts/AuthContext'
import { Metric } from './widgets'

const isoToday = () => new Date().toISOString().slice(0, 10)
const daysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toISOString().slice(0, 10)
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((c) => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function InspectionActivityReport() {
  const db = useDb()
  const { can } = useAuth()
  const canSeeVendor = can('costs.view')
  const [from, setFrom] = useState(() => daysAgo(90))
  const [to, setTo] = useState(() => isoToday())
  const [inspectorUserId, setInspectorUserId] = useState('')
  const [sourceLocationId, setSourceLocationId] = useState('')

  const inspectors = useMemo(
    () => db.users.filter((u) => u.role === 'inspection_team' || userHasRole(u, 'inspection_team')),
    [db.users],
  )
  const sourceStores = useMemo(
    () => db.locations.filter((l) => l.type === 'founder_store' || l.type === 'warehouse'),
    [db.locations],
  )

  const activity = useMemo(
    () => inspectionActivity(db, {
      from: from || undefined,
      to: to || undefined,
      inspectorUserId: inspectorUserId || undefined,
      sourceLocationId: sourceLocationId || undefined,
    }),
    [db, from, to, inspectorUserId, sourceLocationId],
  )

  const hasFilters = from !== daysAgo(90) || to !== isoToday() || !!inspectorUserId || !!sourceLocationId
  const reset = () => { setFrom(daysAgo(90)); setTo(isoToday()); setInspectorUserId(''); setSourceLocationId('') }

  const exportCsv = () => {
    const rows: string[][] = [['Request', 'Source store', 'Created', 'Intake', 'Accepted → RRTL', 'Vendor return', 'Certified', 'RRTL rejected', 'Inspectors', 'Status']]
    for (const r of activity.rows) {
      rows.push([
        r.request.code,
        locationName(db, r.request.sourceLocationId),
        formatDate(r.request.createdAt),
        String(r.totalIntake),
        String(r.acceptedCount),
        String(r.vendorReturnedCount),
        String(r.certifiedCount),
        String(r.rrtlRejectedCount),
        r.inspectors.map((u) => u.name).join('; '),
        r.done ? 'Done' : [r.pending && `${r.pending} pending`, r.awaitingTransferCount && `${r.awaitingTransferCount} awaiting transfer`].filter(Boolean).join('; '),
      ])
    }
    downloadCsv(`inspection-activity-${from || 'all'}-${to || 'now'}.csv`, rows)
  }

  return (
    <div className="space-y-4">
      {/* Filter strip */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-ink-500 font-semibold"><Filter size={13} /> Narrow by</div>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">From</span>
            <input type="date" className="input" value={from} max={to || isoToday()} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">To</span>
            <input type="date" className="input" value={to} min={from} max={isoToday()} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Inspector</span>
            <select className="input" value={inspectorUserId} onChange={(e) => setInspectorUserId(e.target.value)}>
              <option value="">All inspectors</option>
              {inspectors.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Source store</span>
            <select className="input" value={sourceLocationId} onChange={(e) => setSourceLocationId(e.target.value)}>
              <option value="">All stores</option>
              {sourceStores.map((l) => <option key={l.id} value={l.id}>{l.code === 'T' || l.code === 'S' ? `Store ${l.code} · ${l.name}` : l.name}</option>)}
            </select>
          </label>
          <button className="btn-ghost ml-auto inline-flex items-center gap-1" onClick={exportCsv}><Download size={14} /> Export CSV</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(daysAgo(30)); setTo(isoToday()) }}>Last 30 days</button>
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(daysAgo(90)); setTo(isoToday()) }}>Last 90 days</button>
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(`${new Date().getFullYear()}-01-01`); setTo(isoToday()) }}>This year</button>
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => { setFrom(''); setTo('') }}>Show all</button>
          {hasFilters && <button className="chip border border-rose-200 text-rose-600 hover:border-rose-400 inline-flex items-center gap-1" onClick={reset}><X size={11} /> Clear</button>}
        </div>
      </Card>

      {/* Summary stats */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Requests in range" value={activity.totalRequests} />
        <Metric label="Accepted → RRTL" value={activity.totalAccepted} sub={activity.totalAccepted + activity.totalRejected > 0 ? `${Math.round((activity.totalAccepted / (activity.totalAccepted + activity.totalRejected)) * 100)}% accept rate` : undefined} />
        <Metric label="Vendor returned" value={activity.totalRejected} tone={activity.totalRejected > 0 ? 'warn' : undefined} />
        <Metric label="Certified by RRTL" value={activity.totalCertified} />
      </Card>

      {/* Per-inspector throughput */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm flex items-center gap-2">
          <ClipboardCheck size={14} className="text-ink-500" /> Per-inspector throughput
        </div>
        {activity.inspectors.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-ink-400">No inspection sessions in this range.</div>
        ) : (
          <div className="divide-y divide-ink-100">
            {activity.inspectors.map((row) => (
              <div key={row.user.id} className="px-4 py-3 flex items-center gap-3">
                <div className="grid place-items-center h-8 w-8 rounded-full bg-brand-100 text-brand-700 text-xs font-semibold">{row.user.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-ink-900">{row.user.name}</div>
                  <div className="text-[11px] text-ink-500">{row.sessions} request{row.sessions === 1 ? '' : 's'} · {Math.round(row.acceptRate * 100)}% accept rate</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold tabular-nums text-emerald-700">{row.accepted} accepted</div>
                  <div className="text-[11px] text-orange-600 tabular-nums">{row.rejected} rejected</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Top vendors by rejection */}
      {activity.topVendorsByRejection.length > 0 && (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm">
            Vendors by rejection rate
            <span className="ml-2 text-xs font-normal text-ink-500">— quality signal; ≥10% reject rate is worth a conversation</span>
          </div>
          <div className="divide-y divide-ink-100">
            {activity.topVendorsByRejection.slice(0, 10).map((row) => {
              const pct = Math.round(row.rejectRate * 100)
              const tone = pct >= 20 ? 'bg-rose-100 text-rose-700' : pct >= 10 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-700'
              return (
                <div key={row.vendor.id} className="px-4 py-2.5 flex items-center gap-3">
                  <code className="text-xs font-semibold text-ink-700 shrink-0">{row.vendor.code}</code>
                  <div className="flex-1 min-w-0 text-sm text-ink-800 truncate">{canSeeVendor ? (row.vendor.name || <span className="italic text-ink-400">Unnamed</span>) : <span className="italic text-ink-300">Vendor name restricted</span>}</div>
                  <Chip className="bg-ink-100 text-ink-600">{row.intake} inspected</Chip>
                  <Chip className={tone}>{row.rejected} rejected · {pct}%</Chip>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {/* Requests in range */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm">{activity.rows.length} request{activity.rows.length === 1 ? '' : 's'}</div>
        {activity.rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-ink-400">No inspection requests match the current filter.</div>
        ) : (
          <div className="divide-y divide-ink-100">
            {activity.rows.map((row) => (
              <div key={row.request.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <code className="font-semibold text-ink-900">{row.request.code}</code>
                  <Chip className="bg-ink-100 text-ink-600 inline-flex items-center gap-1"><Building2 size={11} /> {locationName(db, row.request.sourceLocationId)}</Chip>
                  <span className="text-ink-500">{formatDate(row.request.createdAt)}</span>
                  <Chip className="bg-emerald-100 text-emerald-700">{row.acceptedCount} → RRTL</Chip>
                  <Chip className="bg-orange-100 text-orange-700">{row.vendorReturnedCount} vendor return</Chip>
                  {row.certifiedCount > 0 && <Chip className="bg-violet-100 text-violet-700">{row.certifiedCount} certified</Chip>}
                  {row.awaitingTransferCount > 0 && <Chip className="bg-sky-100 text-sky-700">{row.awaitingTransferCount} awaiting transfer</Chip>}
                  <Chip className={row.done ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}>{row.done ? 'Done ✓' : `${row.pending} pending`}</Chip>
                  <a href="/inspection" className="ml-auto inline-flex items-center gap-1 text-brand-700 hover:underline font-medium">Open request <ChevronRight size={12} /></a>
                </div>
                {row.inspectors.length > 0 && (
                  <div className="text-[11px] text-ink-500 mt-1">Inspectors: {row.inspectors.map((u) => u.name).join(', ')}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="text-xs text-ink-400 italic flex items-start gap-1.5">
        <ClipboardCheck size={12} className="text-ink-400 mt-0.5 shrink-0" />
        <span>Data is recomputed live from the audit log + lot lineage on every page load. The Open request link opens the full inspection workspace where founder can drill into the per-session timeline.</span>
      </div>
    </div>
  )
}
