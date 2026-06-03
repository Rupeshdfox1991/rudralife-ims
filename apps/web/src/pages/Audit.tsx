import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { History, Search, ShieldCheck, FlaskConical, Download, Filter, X, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import { useDb } from '@/data/store'
import { PageHeader, Card, Chip, EmptyState, Avatar } from '@/components/ui'
import { formatDateTime, formatDate } from '@/lib/format'
import { userName } from '@/lib/selectors'
import type { AuditLog } from '@/lib/types'

// ─── Action families ────────────────────────────────────────────────────────
// Group raw action names into operational families so the founder can filter
// "show me everything sales-related" without picking 6 individual sale.* rows.
// Prefixes are matched in order; first match wins. The catch-all "other"
// family picks up anything not explicitly mapped — important so a NEW action
// added by a future feature still shows up under "All" + "Other".
interface ActionFamily {
  id: string
  label: string
  tint: string
  prefixes: string[]
}
const ACTION_FAMILIES: ActionFamily[] = [
  { id: 'sales',          label: 'Sales & POS',       tint: 'bg-emerald-100 text-emerald-700', prefixes: ['sale.', 'payment.', 'shipment.', 'notification.'] },
  { id: 'inventory',      label: 'Inventory',         tint: 'bg-sky-100 text-sky-700',         prefixes: ['bead.', 'transfer.'] },
  { id: 'procurement',    label: 'Procurement',       tint: 'bg-amber-100 text-amber-700',     prefixes: ['batch.'] },
  { id: 'inspection',     label: 'Visual inspection', tint: 'bg-orange-100 text-orange-700',   prefixes: ['inspection_request.', 'lot.inspect_session'] },
  { id: 'lab',            label: 'RRTL lab',          tint: 'bg-violet-100 text-violet-700',   prefixes: ['lab_batch.', 'lot.certify', 'lot.reject_rrtl', 'lot.reject_request'] },
  { id: 'lots_misc',      label: 'Lot lifecycle',     tint: 'bg-amber-50 text-amber-700',      prefixes: ['lot.transfer', 'lot.remove'] },
  { id: 'products',       label: 'Products',          tint: 'bg-fuchsia-100 text-fuchsia-700', prefixes: ['product.', 'combination.', 'sku.'] },
  { id: 'exhibitions',    label: 'Exhibitions',       tint: 'bg-teal-100 text-teal-700',       prefixes: ['exhibition.', 'dispatch.'] },
  { id: 'reconciliation', label: 'Risk & recon',      tint: 'bg-rose-100 text-rose-700',       prefixes: ['discrepancy.'] },
  { id: 'customers',      label: 'Customers & CRM',   tint: 'bg-blue-100 text-blue-700',       prefixes: ['customer.', 'feedback.'] },
  { id: 'admin',          label: 'Admin / users',     tint: 'bg-ink-200 text-ink-700',         prefixes: ['user.', 'location.', 'import.'] },
]

function familyFor(action: string): ActionFamily | undefined {
  return ACTION_FAMILIES.find((f) => f.prefixes.some((p) => action === p || action.startsWith(p)))
}

const ENTITY_KINDS = ['bead', 'lot', 'batch', 'sale', 'combination', 'exhibition', 'dispatch', 'discrepancy', 'feedback', 'lab_batch', 'location', 'sku', 'user', 'import_batch']

// ─── Drill targets ──────────────────────────────────────────────────────────
// For the entity kinds with a true detail page, return the deep URL so each
// audit row gets a one-click jump to the underlying entity. Page-level only
// kinds (e.g. batch, lot, dispatch, lab_batch) return null — the entityId
// still renders as code so the founder can search it elsewhere.
function entityHref(kind: string, id: string): string | null {
  if (kind === 'sale') return `/bills/${id}`
  if (kind === 'exhibition') return `/exhibitions/${id}`
  if (kind === 'user') return `/users`
  return null
}

const todayIso = () => new Date().toISOString().slice(0, 10)
const daysAgoIso = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10) }

export default function Audit() {
  const db = useDb()

  // ─── Filter state ─────────────────────────────────────────────────────────
  // Defaults to last 30 days because the most common audit-pull is "what
  // happened recently" — older history surfaces via "All time" preset.
  const [from, setFrom] = useState(() => daysAgoIso(30))
  const [to, setTo] = useState(() => todayIso())
  const [q, setQ] = useState('')
  const [actorUserId, setActorUserId] = useState('')
  const [family, setFamily] = useState('')
  const [entityKind, setEntityKind] = useState('')
  const [entityId, setEntityId] = useState('')
  const [approvalOnly, setApprovalOnly] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())

  // Sort once. Filters apply downstream so even a 100k-row audit table stays
  // interactive — the heaviest predicate is the free-text scan.
  const allRows = useMemo(() => [...db.audit].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db.audit])

  const rows = useMemo(() => {
    const lo = from ? +new Date(`${from}T00:00:00`) : -Infinity
    const hi = to ? +new Date(`${to}T23:59:59.999`) : Infinity
    const ql = q.trim().toLowerCase()
    const eidl = entityId.trim().toLowerCase()
    return allRows.filter((a) => {
      const t = +new Date(a.createdAt)
      if (t < lo || t > hi) return false
      if (actorUserId && a.actorUserId !== actorUserId) return false
      if (family) {
        const fam = familyFor(a.action)
        if (fam?.id !== family) return false
      }
      if (entityKind && a.entityKind !== entityKind) return false
      if (eidl && !a.entityId.toLowerCase().includes(eidl)) return false
      if (approvalOnly && !a.approvalUsed) return false
      if (ql) {
        const hay = `${a.action} ${a.entityKind} ${userName(db, a.actorUserId)} ${a.reason ?? ''}`.toLowerCase()
        if (!hay.includes(ql)) return false
      }
      return true
    })
  }, [allRows, from, to, q, actorUserId, family, entityKind, entityId, approvalOnly, db])

  // ─── Summary — distinct actors + approval-gated count in current slice ────
  const summary = useMemo(() => {
    const actors = new Set<string>()
    let approvalCount = 0
    for (const r of rows) { actors.add(r.actorUserId); if (r.approvalUsed) approvalCount++ }
    return { actors: actors.size, approvalCount }
  }, [rows])

  // ─── Day groups for visual scannability ───────────────────────────────────
  // Groups by YYYY-MM-DD so even a long log gets natural anchors as the
  // founder scrolls. Cheap (Map insert per row).
  const groups = useMemo(() => {
    const m = new Map<string, AuditLog[]>()
    for (const r of rows) {
      const k = r.createdAt.slice(0, 10)
      const arr = m.get(k) ?? []
      arr.push(r)
      m.set(k, arr)
    }
    return [...m.entries()]
  }, [rows])

  // ─── Actor list — only people who have actually written a row, sorted by name ──
  const actorChoices = useMemo(() => {
    const ids = new Set(allRows.map((r) => r.actorUserId))
    return db.users
      .filter((u) => ids.has(u.id))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [allRows, db.users])

  const hasFilters = from !== daysAgoIso(30) || to !== todayIso() || !!q.trim() || !!actorUserId || !!family || !!entityKind || !!entityId.trim() || approvalOnly
  const reset = () => { setFrom(daysAgoIso(30)); setTo(todayIso()); setQ(''); setActorUserId(''); setFamily(''); setEntityKind(''); setEntityId(''); setApprovalOnly(false) }
  const setRange = (n: number) => { setFrom(daysAgoIso(n)); setTo(todayIso()) }
  const thisMonth = () => { const d = new Date(); setFrom(new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10)); setTo(todayIso()) }
  const allTime = () => { setFrom(''); setTo('') }

  // CSV — includes a `meta` column rendered as compact JSON so the export
  // captures the full context that the expand row shows in the UI.
  const exportCsv = () => {
    const head = ['Date', 'User', 'Action', 'Family', 'Entity', 'Entity ID', 'Approval', 'Reason', 'Meta']
    const out: string[][] = [head]
    rows.forEach((a) => {
      out.push([
        formatDateTime(a.createdAt),
        userName(db, a.actorUserId),
        a.action,
        familyFor(a.action)?.label ?? 'Other',
        a.entityKind,
        a.entityId,
        a.approvalUsed ? 'yes' : '',
        a.reason ?? '',
        a.meta ? JSON.stringify(a.meta) : '',
      ])
    })
    const csv = out.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const el = document.createElement('a')
    el.href = url
    el.download = `audit_${from || 'all'}_${to || todayIso()}.csv`
    el.click()
    URL.revokeObjectURL(url)
  }

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }

  return (
    <div>
      <PageHeader
        title="Audit Log"
        subtitle="Immutable record of every consequential action — search, filter, drill into any entity, export the slice as CSV."
        actions={<Chip className="bg-ink-100 text-ink-600">{allRows.length} total</Chip>}
      />

      {/* Filter strip */}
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
            <span className="block text-xs text-ink-500 mb-1">Actor</span>
            <select className="input" value={actorUserId} onChange={(e) => setActorUserId(e.target.value)}>
              <option value="">All users</option>
              {actorChoices.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Action family</span>
            <select className="input" value={family} onChange={(e) => setFamily(e.target.value)}>
              <option value="">All families</option>
              {ACTION_FAMILIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Entity kind</span>
            <select className="input" value={entityKind} onChange={(e) => setEntityKind(e.target.value)}>
              <option value="">All kinds</option>
              {ENTITY_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs text-ink-500 mb-1">Entity ID</span>
            <input className="input" placeholder="sale_xyz / bead id…" value={entityId} onChange={(e) => setEntityId(e.target.value)} />
          </label>
          <label className="text-sm flex-1 min-w-[200px]">
            <span className="block text-xs text-ink-500 mb-1">Free-text search</span>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
              <input className="input pl-7 w-full" placeholder="Action, reason, user name…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => setRange(7)}>Last 7 days</button>
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => setRange(30)}>Last 30 days</button>
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={() => setRange(90)}>Last 90 days</button>
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={thisMonth}>This month</button>
          <button className="chip border border-ink-200 text-ink-600 hover:border-brand-400" onClick={allTime}>All time</button>
          <button
            className={`chip border inline-flex items-center gap-1 ${approvalOnly ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-ink-200 text-ink-600 hover:border-amber-300'}`}
            onClick={() => setApprovalOnly((v) => !v)}
            title="Show only actions that required a recommender / approver code"
          >
            <ShieldCheck size={11} /> Approval-gated only
          </button>
          {hasFilters && (
            <button className="chip border border-rose-200 text-rose-600 hover:border-rose-400 inline-flex items-center gap-1" onClick={reset}>
              <X size={11} /> Clear filters
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-1.5 text-xs">
            <Chip className="bg-brand-50 text-brand-700 font-semibold">{rows.length} entries</Chip>
            <Chip className="bg-ink-100 text-ink-600">{summary.actors} actor{summary.actors === 1 ? '' : 's'}</Chip>
            {summary.approvalCount > 0 && <Chip className="bg-amber-100 text-amber-700">{summary.approvalCount} approval-gated</Chip>}
            <button className="btn-ghost ml-1 inline-flex items-center gap-1" disabled={rows.length === 0} onClick={exportCsv}>
              <Download size={13} /> Export CSV
            </button>
          </div>
        </div>
      </Card>

      {/* Rows — grouped by day */}
      {rows.length === 0 ? (
        <Card><EmptyState icon={<History size={22} />} title="No matching audit entries" hint="Adjust the date range or filters to see recorded actions." /></Card>
      ) : (
        <div className="space-y-5">
          {groups.map(([day, dayRows]) => (
            <section key={day}>
              <div className="flex items-baseline gap-2 mb-2 sticky top-0 z-10 bg-white/85 backdrop-blur-sm py-1 -mx-1 px-1 rounded">
                <h3 className="text-[11px] font-bold tracking-widest text-ink-500">{formatDate(day).toUpperCase()}</h3>
                <span className="text-[11px] text-ink-400">· {dayRows.length} entr{dayRows.length === 1 ? 'y' : 'ies'}</span>
              </div>
              <Card className="overflow-hidden">
                <div className="divide-y divide-ink-100">
                  {dayRows.map((a) => (
                    <AuditRow key={a.id} row={a} expanded={expanded.has(a.id)} onToggle={() => toggleExpand(a.id)} />
                  ))}
                </div>
              </Card>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function AuditRow({ row, expanded, onToggle }: { row: AuditLog; expanded: boolean; onToggle: () => void }) {
  const db = useDb()
  const u = db.users.find((x) => x.id === row.actorUserId)
  const fam = familyFor(row.action)
  const drill = entityHref(row.entityKind, row.entityId)
  const hasDetail = !!row.meta && Object.keys(row.meta).length > 0

  return (
    <div>
      <div
        className={`flex items-center gap-3 px-4 py-2.5 ${hasDetail ? 'hover:bg-ink-50 cursor-pointer' : ''}`}
        onClick={hasDetail ? onToggle : undefined}
        role={hasDetail ? 'button' : undefined}
        aria-expanded={hasDetail ? expanded : undefined}
      >
        <Avatar user={u} size={30} />
        <div className="flex-1 min-w-0">
          <div className="text-sm flex items-center gap-2 flex-wrap">
            <span className="font-medium text-ink-900">{u?.name ?? 'System'}</span>
            <span className="text-ink-400 text-xs">·</span>
            <code className="text-xs text-brand-700 font-semibold">{row.action}</code>
            {fam && <Chip className={fam.tint}>{fam.label}</Chip>}
            <span className="text-ink-400 text-xs">on</span>
            <span className="text-ink-600 text-xs">{row.entityKind}</span>
            {row.entityId && (
              drill
                ? <Link to={drill} onClick={(e) => e.stopPropagation()} className="text-xs text-brand-700 hover:underline inline-flex items-center gap-0.5"><code>{row.entityId}</code> <ExternalLink size={10} /></Link>
                : <code className="text-[11px] text-ink-500">{row.entityId}</code>
            )}
            {row.approvalUsed && <Chip className="bg-amber-100 text-amber-700 inline-flex items-center gap-1"><ShieldCheck size={11} /> approval</Chip>}
          </div>
          {row.reason && <div className="text-xs text-ink-500 italic truncate mt-0.5">"{row.reason}"</div>}
        </div>
        <div className="text-xs text-ink-400 whitespace-nowrap">{formatDateTime(row.createdAt)}</div>
        {hasDetail && (
          <span className="text-ink-400 shrink-0">
            {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </span>
        )}
      </div>
      {expanded && hasDetail && (
        <div className="bg-ink-50 px-4 py-3 border-t border-ink-100">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-ink-500 mb-1.5">Meta</div>
          <pre className="text-xs text-ink-700 font-mono whitespace-pre-wrap break-words">{JSON.stringify(row.meta, null, 2)}</pre>
        </div>
      )}
    </div>
  )
}

// ─── Expose action-family taxonomy for use elsewhere (Reports, Inspection
// detail, future Activity-by-entity surfaces). Avoids drift if anyone adds
// a new action prefix — they update it here, every consumer picks it up.
// ────────────────────────────────────────────────────────────────────────────
export { ACTION_FAMILIES, familyFor, entityHref }
