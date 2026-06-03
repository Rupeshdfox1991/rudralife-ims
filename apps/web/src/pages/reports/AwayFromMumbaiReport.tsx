import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Send, Tent, Store as StoreIcon, FlaskConical, AlertTriangle, MapPin, Download, ChevronDown, ChevronRight } from 'lucide-react'
import { useDb } from '@/data/store'
import { Card, Chip } from '@/components/ui'
import { inr, compactInr, formatDate } from '@/lib/format'
import { awayFromMumbai, type AwayBucket, type AwayBucketKind } from '@/lib/selectors'
import { Metric } from './widgets'

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((c) => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

const KIND_META: Record<AwayBucketKind, { label: string; icon: React.ReactNode; tint: string; chip: string }> = {
  in_transit:     { label: 'In transit',     icon: <Send size={14} />,           tint: 'border-amber-200 bg-amber-50',     chip: 'bg-amber-100 text-amber-800' },
  at_exhibition:  { label: 'At exhibition',  icon: <Tent size={14} />,           tint: 'border-emerald-200 bg-emerald-50', chip: 'bg-emerald-100 text-emerald-800' },
  at_store:       { label: 'At store',       icon: <StoreIcon size={14} />,      tint: 'border-sky-200 bg-sky-50',         chip: 'bg-sky-100 text-sky-800' },
  in_process:     { label: 'In process',     icon: <FlaskConical size={14} />,   tint: 'border-violet-200 bg-violet-50',   chip: 'bg-violet-100 text-violet-800' },
  flagged:        { label: 'Flagged',        icon: <AlertTriangle size={14} />,  tint: 'border-rose-200 bg-rose-50',       chip: 'bg-rose-100 text-rose-800' },
}

export default function AwayFromMumbaiReport() {
  const db = useDb()
  const report = useMemo(() => awayFromMumbai(db), [db])
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(report.buckets.slice(0, 3).map((b) => b.key)))
  const [filter, setFilter] = useState<AwayBucketKind | 'all'>('all')

  const visible = filter === 'all' ? report.buckets : report.buckets.filter((b) => b.kind === filter)

  const exportCsv = () => {
    const rows: string[][] = [['Bucket', 'Bucket label', 'Barcode', 'Mukhi', 'Grade', 'State', 'Price', 'Days away (in transit)']]
    for (const b of report.buckets) {
      const meta = KIND_META[b.kind]
      for (const bd of b.beads) {
        rows.push([
          meta.label,
          b.label,
          bd.barcode,
          String(bd.mukhi),
          bd.sizeTier,
          bd.state,
          String(bd.price ?? 0),
          b.kind === 'in_transit' ? (b.sublabel?.match(/(\d+) day/)?.[1] ?? '') : '',
        ])
      }
    }
    downloadCsv(`stock-away-from-mumbai-${new Date().toISOString().slice(0, 10)}.csv`, rows)
  }

  const toggleAll = (kind: AwayBucketKind | 'all') => {
    setFilter(kind)
    setExpanded(new Set(report.buckets.filter((b) => kind === 'all' || b.kind === kind).map((b) => b.key)))
  }
  const toggleOne = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }

  if (report.totalAway === 0) {
    return (
      <Card className="p-8 text-center text-sm text-ink-500">
        Every certified bead is at Mumbai Main Store right now. Nothing dispatched, nothing on-site at any expo or retail outpost, no flagged stock.
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Summary stats — clickable to scope the list to one bucket kind */}
      <Card className="p-4 grid grid-cols-2 sm:grid-cols-5 gap-3">
        <MetricButton kind="all" active={filter === 'all'} label="Total away" value={report.totalAway} sub={compactInr(report.totalValue)} onClick={() => toggleAll('all')} />
        <MetricButton kind="in_transit" active={filter === 'in_transit'} label="In transit" value={report.inTransitCount} icon={<Send size={11} />} onClick={() => toggleAll('in_transit')} />
        <MetricButton kind="at_exhibition" active={filter === 'at_exhibition'} label="At exhibitions" value={report.atExhibitionCount} icon={<Tent size={11} />} onClick={() => toggleAll('at_exhibition')} />
        <MetricButton kind="at_store" active={filter === 'at_store'} label="At stores" value={report.atStoreCount} icon={<StoreIcon size={11} />} onClick={() => toggleAll('at_store')} />
        <MetricButton kind="flagged" active={filter === 'flagged'} label="Flagged" value={report.flaggedCount} icon={<AlertTriangle size={11} />} onClick={() => toggleAll('flagged')} tone={report.flaggedCount > 0 ? 'bad' : undefined} />
      </Card>

      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-ink-500">
          {visible.length} location{visible.length === 1 ? '' : 's'} · {visible.reduce((s, b) => s + b.beads.length, 0)} bead{visible.reduce((s, b) => s + b.beads.length, 0) === 1 ? '' : 's'}
        </div>
        <button className="btn-ghost text-xs inline-flex items-center gap-1" onClick={exportCsv}>
          <Download size={12} /> Export CSV
        </button>
      </div>

      {visible.length === 0 ? (
        <Card className="p-8 text-center text-sm text-ink-400">No beads in this category.</Card>
      ) : (
        <div className="space-y-3">
          {visible.map((b) => <BucketCard key={b.key} bucket={b} expanded={expanded.has(b.key)} onToggle={() => toggleOne(b.key)} />)}
        </div>
      )}

      <div className="text-xs text-ink-400 italic flex items-start gap-1.5 mt-2">
        <MapPin size={12} className="mt-0.5 shrink-0" />
        <span>Sold beads + items at Mumbai Main Store are excluded. Drill into any barcode via the Bead Passport report for the full lifecycle.</span>
      </div>
    </div>
  )
}

function MetricButton({ kind, label, value, sub, icon, onClick, active, tone }: { kind: AwayBucketKind | 'all'; label: string; value: number | string; sub?: string; icon?: React.ReactNode; onClick: () => void; active: boolean; tone?: 'bad' }) {
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-xl p-3 transition border ${active ? 'bg-brand-50 border-brand-300 shadow-sm' : 'bg-ink-50 border-transparent hover:bg-ink-100 hover:border-ink-200'}`}
    >
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-500 font-semibold mb-0.5">
        {icon}{label}
      </div>
      <div className={`text-xl font-bold tabular-nums ${tone === 'bad' && Number(value) > 0 ? 'text-rose-600' : 'text-ink-900'}`}>{value}</div>
      {sub && <div className="text-[10px] text-ink-400">{sub}</div>}
    </button>
  )
}

function BucketCard({ bucket, expanded, onToggle }: { bucket: AwayBucket; expanded: boolean; onToggle: () => void }) {
  const meta = KIND_META[bucket.kind]
  return (
    <Card className={`overflow-hidden border ${meta.tint}`}>
      <button onClick={onToggle} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-white/40">
        <span className={`grid place-items-center h-8 w-8 rounded-lg ${meta.chip}`}>{meta.icon}</span>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-ink-900 truncate">{bucket.label}</div>
          {bucket.sublabel && <div className="text-[11px] text-ink-500 truncate">{bucket.sublabel}</div>}
        </div>
        <div className="text-right shrink-0">
          <div className="text-base font-bold tabular-nums text-ink-900">{bucket.beads.length}</div>
          <div className="text-[10px] text-ink-500">{compactInr(bucket.totalValue)}</div>
        </div>
        <span className="text-ink-400 shrink-0">
          {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </span>
      </button>
      {expanded && (
        <div className="bg-white/60 border-t border-white/80">
          <div className="divide-y divide-white/80">
            {bucket.beads.map((b) => (
              <div key={b.id} className="px-4 py-2 flex items-center gap-2 text-xs">
                <code className="font-semibold text-ink-800">{b.barcode}</code>
                <Chip className="bg-white/70 text-ink-600">{b.mukhi}M · {b.sizeTier}</Chip>
                {b.highValue && <Chip className="bg-amber-100 text-amber-800">High value</Chip>}
                <span className="ml-auto tabular-nums font-medium text-ink-800">{inr(b.price ?? 0)}</span>
                <Link to={`/reports/passport?q=${encodeURIComponent(b.barcode)}`} className="text-brand-700 hover:underline">Passport →</Link>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}
