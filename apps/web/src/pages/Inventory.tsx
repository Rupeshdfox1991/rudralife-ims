import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Boxes, Gem, FlaskConical, ArrowRightLeft, PackageSearch, ClipboardCheck, Replace, Send, ArrowDownToLine, AlertTriangle, ScanLine, Users as UsersIcon } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, EmptyState, Tabs, Modal, Field } from '@/components/ui'
import { ReportDiscrepancyModal } from '@/components/ReportDiscrepancyModal'
import { EditStoreTeamModal } from '@/components/EditStoreTeamModal'
import { BeadDetail } from '@/components/BeadDetail'
import { ConvertGradeModal, CONVERTIBLE_STATES } from '@/components/ConvertGrade'
import { beadStateMeta, lotStateMeta, NT_LOT_STATES, PRIORITY_META, priorityRank, COMBINATION_STATE_META } from '@/lib/stateMachine'
import { locationName, locationDisplayName, userName, combinationPrice, exhibitionLabel, vendorLabelOf } from '@/lib/selectors'
import { beadMatches, comboMatches } from '@/lib/search'
import { inr, formatDate } from '@/lib/format'
import type { Bead, Combination, ID, Lot, TestPriority } from '@/lib/types'

const NT_STATES = NT_LOT_STATES

type ReqStatus = 'awaiting' | 'in_testing' | 'completed'
const REQ_STATUS: Record<ReqStatus, { label: string; chip: string; order: number }> = {
  awaiting: { label: 'Awaiting testing', chip: 'bg-purple-100 text-purple-700', order: 0 },
  in_testing: { label: 'In testing', chip: 'bg-indigo-100 text-indigo-700', order: 1 },
  completed: { label: 'Certified ✓', chip: 'bg-emerald-100 text-emerald-700', order: 2 },
}

// Sellable Inventory (Mumbai Main Store by default) — individual certified beads
// and ready products (Bandhs/combinations), shown as separate sub-tabs.
// View Stock — all RRTL-certified stock at the Mumbai Main Store (individual beads + ready products).
export default function Inventory() {
  const [tab, setTab] = useState<'beads' | 'products'>('beads')
  const [reportOpen, setReportOpen] = useState(false)
  const [teamOpen, setTeamOpen] = useState(false)
  const db = useDb()
  const { user, can } = useAuth()
  const mumbai = db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')
  const beadCount = db.beads.filter((b) => b.state === 'sellable' && b.locationId === mumbai?.id).length
  const productCount = db.combinations.filter((c) => c.state === 'sellable' && c.locationId === mumbai?.id).length

  // Same gate the exhibition Report uses, widened: mala makers, warehouse mgr,
  // founder/admin, store team — anyone who actually handles stock at Mumbai.
  const canReport = can('combination.manage') || can('inventory.transition') || can('exhibition.operate') || can('store.operate')
  // Founder/admin can edit the roster (mala makers, store team).
  const canManageTeam = can('users.manage') || can('exhibition.manage')

  // Eligible "responsible team" for the report modal — prefer the location's
  // rostered mala makers when set, else fall back to all active mala makers
  // (so a freshly seeded location without a roster still has options).
  const rosterIds = new Set<string>([
    ...(mumbai?.malaMakerUserIds ?? []),
    ...(mumbai?.recommenderUserIds ?? []),
    ...(mumbai?.accountantUserIds ?? []),
    ...(mumbai?.helperUserIds ?? []),
  ])
  const eligibleResponsible = db.users.filter((u) => u.active && (
    rosterIds.has(u.id) ||
    u.role === 'mala_maker' || u.role === 'warehouse_manager' || u.role === 'store_team' || u.role === 'founder' || u.role === 'admin'
  ))

  return (
    <div>
      <PageHeader
        title="View Stock — Mumbai Main Store"
        subtitle="Sell-ready stock at the Mumbai Main Store only. Assigned / sold / in-transit items are hidden — see Reports for the full inventory across all states & locations."
        actions={mumbai && (
          <div className="flex items-center gap-2">
            {canManageTeam && (
              <button className="btn-ghost" onClick={() => setTeamOpen(true)} title="Assign recommenders / accountants / mala makers / helpers to this store.">
                <UsersIcon size={15} /> Manage team
              </button>
            )}
            {canReport && (
              <button className="btn-ghost text-red-700" onClick={() => setReportOpen(true)} title="Report a bead broken / damaged / missing — typically a mala maker breakage while stringing.">
                <AlertTriangle size={15} /> Report broken / missing
              </button>
            )}
          </div>
        )}
      />
      <Tabs
        tabs={[
          { id: 'beads', label: 'Individual beads', count: beadCount },
          { id: 'products', label: 'Ready products', count: productCount },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'beads' ? <CertifiedView /> : <ReadyProductsView />}
      {reportOpen && mumbai && (
        <ReportDiscrepancyModal
          locationId={mumbai.id}
          locationLabel={mumbai.name}
          eligibleResponsibleUsers={eligibleResponsible}
          actor={user!.id}
          onClose={() => setReportOpen(false)}
        />
      )}
      {teamOpen && mumbai && (
        <EditStoreTeamModal location={mumbai} actor={user!.id} onClose={() => setTeamOpen(false)} />
      )}
    </div>
  )
}

// Transfer Out — the Mumbai Main Store sends certified stock to another location
// (Delhi store or an exhibition). No full stock list: the operator SCANS a barcode
// (auto-adds) or types a barcode / product name and presses Enter to add it.
export function TransferOut({ fromLocationId, title, subtitle }: { fromLocationId?: ID; title?: string; subtitle?: string } = {}) {
  const db = useDb()
  const { user, can } = useAuth()
  const fallback = db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')
  const source = fromLocationId ? db.locations.find((l) => l.id === fromLocationId) : fallback
  const sourceId = source?.id
  const storeDests = db.locations.filter((l) => l.type === 'retail_store' && l.id !== sourceId && l.active)
  // Founder Vault is a valid destination too — gated by `costs.view` so only
  // founder/admin see the option (regular store team can't route rare stock
  // into the vault without supervision). Sent items auto-accept on the API
  // (no recommender code — the founder controls both ends).
  const vaultDests = can('costs.view') ? db.locations.filter((l) => l.type === 'founder_store' && l.id !== sourceId && l.active) : []
  // Only ACTIVE exhibitions can receive a dispatch. Planned exhibitions are
  // hidden until the super admin activates them (prevents accidental dispatch
  // before the event has actually started). Closed exhibitions stay hidden
  // permanently — once wound down, stock recovery happens via Transfer In.
  const exDests = db.exhibitions.filter((e) => e.status === 'active')

  const [destKey, setDestKey] = useState('') // 'loc:<id>' | 'exh:<id>'
  const [sel, setSel] = useState<{ kind: 'bead' | 'combination'; id: ID }[]>([])
  const [scan, setScan] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')

  const beads = db.beads.filter((b) => b.state === 'sellable' && b.locationId === sourceId && !b.combinationId)
  const combos = db.combinations.filter((c) => c.state === 'sellable' && c.locationId === sourceId && c.barcode)
  const has = (kind: string, id: ID) => sel.some((s) => s.kind === kind && s.id === id)
  const add = (kind: 'bead' | 'combination', id: ID) => setSel((s) => (s.some((x) => x.kind === kind && x.id === id) ? s : [...s, { kind, id }]))
  const remove = (kind: string, id: ID) => setSel((s) => s.filter((x) => !(x.kind === kind && x.id === id)))

  const results = useMemo(() => {
    if (!scan.trim()) return [] as { kind: 'bead' | 'combination'; id: ID; label: string; price: number }[]
    const cb = combos
      .filter((c) => comboMatches(db, c, scan))
      .slice(0, 5)
      .map((c) => ({ kind: 'combination' as const, id: c.id, label: `${c.barcode} · ${c.title}`, price: combinationPrice(db, c) }))
    const bd = beads
      .filter((b) => beadMatches(db, b, scan))
      .slice(0, 8)
      .map((b) => ({ kind: 'bead' as const, id: b.id, label: `${b.barcode} · ${b.mukhi}M ${b.sizeTier}`, price: b.price ?? 0 }))
    return [...cb, ...bd]
  }, [scan, beads, combos, db])

  const addTop = () => {
    if (results.length === 0) { if (scan.trim()) setErr(`No free sellable item at ${source?.name ?? 'this location'} matches “${scan}”.`); return }
    const r = results[0]
    add(r.kind, r.id); setScan(''); setErr(''); setDone('')
  }
  const label = (s: { kind: string; id: ID }) => {
    if (s.kind === 'bead') { const b = db.beads.find((x) => x.id === s.id); return `${b?.barcode} · ${b?.mukhi}M` }
    const c = db.combinations.find((x) => x.id === s.id); return `${c?.barcode} · ${c?.title}`
  }

  const destLabel = () => {
    if (!destKey) return ''
    const [t, id] = destKey.split(':')
    return t === 'exh' ? `${exhibitionLabel(db.exhibitions.find((e) => e.id === id))} (exhibition)` : (db.locations.find((l) => l.id === id)?.name ?? '')
  }
  const destIsVault = () => {
    if (!destKey) return false
    const [t, id] = destKey.split(':')
    if (t !== 'loc') return false
    return db.locations.find((l) => l.id === id)?.type === 'founder_store'
  }
  const submit = async () => {
    if (!destKey || sel.length === 0 || !source) return
    const [t, id] = destKey.split(':')
    const dest = t === 'exh' ? { locationId: db.exhibitions.find((e) => e.id === id)!.locationId, exhibitionId: id } : { locationId: id }
    const isVault = destIsVault()
    const r = await repo.createDispatch(source.id, dest, sel, user!.id)
    if ('error' in r) { setErr(r.error ?? 'Dispatch failed.'); return }
    const followUp = t === 'exh'
      ? 'Awaiting the exhibition recommender to accept (with their secret code).'
      : isVault
        ? 'Auto-accepted at the Founder Vault — items are sell-ready there now.'
        : 'Awaiting acceptance via Transfer In at the destination.'
    setDone(`Transferred ${sel.length} item${sel.length !== 1 ? 's' : ''} out to ${destLabel()}. ${followUp}`)
    setSel([]); setScan(''); setErr('')
  }

  const resolvedTitle = title ?? `Transfer Out — ${source?.name ?? 'Source'}`
  const resolvedSubtitle = subtitle ?? `Send certified stock from ${source?.name ?? 'this location'} to another store or an exhibition. Scan a barcode to add it, or type a barcode / product name and press Enter.`

  return (
    <div>
      <PageHeader title={resolvedTitle} subtitle={resolvedSubtitle} />
      <Card className="p-4 max-w-2xl">
        <Field label="Transfer to">
          <select className="input" value={destKey} onChange={(e) => { setDestKey(e.target.value); setDone('') }}>
            <option value="">Select destination…</option>
            {storeDests.length > 0 && <optgroup label="Stores">{storeDests.map((l) => <option key={l.id} value={`loc:${l.id}`}>{l.name}</option>)}</optgroup>}
            {vaultDests.length > 0 && <optgroup label="Founder Vault">{vaultDests.map((l) => <option key={l.id} value={`loc:${l.id}`}>{l.name}</option>)}</optgroup>}
            {exDests.length > 0 && <optgroup label="Exhibitions">{exDests.map((e) => <option key={e.id} value={`exh:${e.id}`}>{exhibitionLabel(e)}</option>)}</optgroup>}
          </select>
          {destIsVault() && <p className="text-xs text-emerald-700 mt-1">Auto-accepted on arrival — no recommender code needed.</p>}
        </Field>

        <Field label="Scan or type to add (barcode or product name)">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input className="input pl-9" placeholder="Scan a barcode, or type a barcode / product name + Enter…" value={scan} onChange={(e) => { setScan(e.target.value); setErr('') }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTop() } }} />
          </div>
          {results.length > 0 && (
            <div className="mt-1 rounded-xl border border-ink-100 divide-y divide-ink-100 max-h-56 overflow-y-auto">
              {results.map((r) => (
                <button key={`${r.kind}:${r.id}`} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-ink-50" onClick={() => { add(r.kind, r.id); setScan(''); setErr(''); setDone('') }}>
                  <Search size={13} className="text-ink-400 shrink-0" />
                  <code className="text-xs">{r.label}</code>
                  {has(r.kind, r.id) && <span className="text-[10px] text-emerald-600 font-semibold">added</span>}
                  <span className="ml-auto tabular-nums text-ink-600">{inr(r.price)}</span>
                </button>
              ))}
            </div>
          )}
        </Field>
        {err && <div className="text-xs text-red-600 -mt-1">{err}</div>}

        {sel.length > 0 && (
          <div className="rounded-xl bg-ink-50 px-3 py-2.5 mb-3">
            <div className="text-xs font-semibold text-ink-600 mb-1.5">Selected ({sel.length})</div>
            <div className="flex flex-wrap gap-1.5">
              {sel.map((s) => (
                <span key={`${s.kind}:${s.id}`} className="chip bg-white border border-ink-200 text-ink-700 flex items-center gap-1">
                  <code className="text-[11px]">{label(s)}</code>
                  <button className="text-ink-400 hover:text-red-600" onClick={() => remove(s.kind, s.id)}>×</button>
                </span>
              ))}
            </div>
          </div>
        )}

        <button className="btn-primary" disabled={!destKey || sel.length === 0} onClick={submit}><Send size={16} /> Transfer out {sel.length || ''} item{sel.length !== 1 ? 's' : ''}</button>
        {done && <div className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-3 py-2">{done}</div>}
      </Card>
    </div>
  )
}

// Transfer In — bring stock BACK into the Mumbai Main Store (e.g. unsold items returning
// from an exhibition or another store). Scan/type the returning items; they become sellable
// at Mumbai again. No full stock list — scan-driven, like Transfer Out.
export function TransferIn() {
  const db = useDb()
  const { user } = useAuth()
  const mumbai = db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')

  // Returnable = stock genuinely OUT from Mumbai — at an exhibition or another retail store
  // (e.g. Delhi). The founder vault / warehouse hold central stock, not Mumbai returns.
  const isReturnableLoc = (locId: ID) => {
    const l = db.locations.find((x) => x.id === locId)
    return !!l && l.id !== mumbai?.id && (l.type === 'exhibition' || l.type === 'retail_store')
  }
  // Also include in-transit items: reserved beads/combos sitting in pending dispatches
  // to a returnable destination. Mumbai can recall them digitally before acceptance.
  const inTransitDest = useMemo(() => {
    const bead = new Map<ID, ID>()
    const combo = new Map<ID, ID>()
    db.dispatches.filter((d) => d.status === 'dispatched').forEach((d) => {
      if (!isReturnableLoc(d.toLocationId)) return
      d.items.forEach((it) => {
        if (it.recalled) return
        if (it.kind === 'bead') bead.set(it.id, d.toLocationId)
        else combo.set(it.id, d.toLocationId)
      })
    })
    return { bead, combo }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.dispatches, db.locations])
  const outBeads = [
    ...db.beads.filter((b) => !b.combinationId && b.state === 'sellable' && isReturnableLoc(b.locationId)),
    ...db.beads.filter((b) => !b.combinationId && b.state === 'reserved' && inTransitDest.bead.has(b.id)),
  ]
  const outCombos = [
    ...db.combinations.filter((c) => c.state === 'sellable' && !!c.barcode && isReturnableLoc(c.locationId)),
    ...db.combinations.filter((c) => c.state === 'reserved' && !!c.barcode && inTransitDest.combo.has(c.id)),
  ]
  const sourceLocOfBead = (b: Bead) => inTransitDest.bead.get(b.id) ?? b.locationId
  const sourceLocOfCombo = (c: Combination) => inTransitDest.combo.get(c.id) ?? c.locationId

  const [fromLoc, setFromLoc] = useState('') // '' = any
  const [sel, setSel] = useState<{ kind: 'bead' | 'combination'; id: ID }[]>([])
  const [scan, setScan] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')

  // Wraps locationDisplayName with a "[CLOSED]" tag for exhibitions whose
  // super admin has wound them down. Stock can still legitimately come back
  // from a closed exhibition (orphan recovery), but the visual cue tells the
  // operator they're handling end-of-event reconciliation, not active stock.
  const labelForReturn = (locId: ID) => {
    const loc = db.locations.find((l) => l.id === locId)
    const ex = loc?.type === 'exhibition' && loc.exhibitionId
      ? db.exhibitions.find((e) => e.id === loc.exhibitionId)
      : null
    const suffix = ex?.status === 'closed' ? ' [CLOSED]' : ''
    return `${locationDisplayName(db, locId)}${suffix}`
  }

  const sourceLocs = useMemo(() => {
    const ids = new Set<string>([...outBeads.map((b) => sourceLocOfBead(b)), ...outCombos.map((c) => sourceLocOfCombo(c))])
    return db.locations.filter((l) => ids.has(l.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outBeads, outCombos, db.locations])

  const beads = outBeads.filter((b) => !fromLoc || sourceLocOfBead(b) === fromLoc)
  const combos = outCombos.filter((c) => !fromLoc || sourceLocOfCombo(c) === fromLoc)
  const has = (kind: string, id: ID) => sel.some((s) => s.kind === kind && s.id === id)
  const add = (kind: 'bead' | 'combination', id: ID) => setSel((s) => (s.some((x) => x.kind === kind && x.id === id) ? s : [...s, { kind, id }]))
  const remove = (kind: string, id: ID) => setSel((s) => s.filter((x) => !(x.kind === kind && x.id === id)))

  const results = useMemo(() => {
    if (!scan.trim()) return [] as { kind: 'bead' | 'combination'; id: ID; label: string }[]
    const cb = combos
      .filter((c) => comboMatches(db, c, scan))
      .slice(0, 5)
      .map((c) => { const inTransit = inTransitDest.combo.has(c.id); return { kind: 'combination' as const, id: c.id, label: `${c.barcode} · ${c.title} — ${inTransit ? 'in transit to' : 'from'} ${labelForReturn(sourceLocOfCombo(c))}` } })
    const bd = beads
      .filter((b) => beadMatches(db, b, scan))
      .slice(0, 8)
      .map((b) => { const inTransit = inTransitDest.bead.has(b.id); return { kind: 'bead' as const, id: b.id, label: `${b.barcode} · ${b.mukhi}M — ${inTransit ? 'in transit to' : 'from'} ${labelForReturn(sourceLocOfBead(b))}` } })
    return [...cb, ...bd]
  }, [scan, beads, combos, db])

  const addTop = () => {
    if (results.length === 0) { if (scan.trim()) setErr(`No out-of-Mumbai item matches “${scan}”.`); return }
    add(results[0].kind, results[0].id); setScan(''); setErr(''); setDone('')
  }
  const label = (s: { kind: string; id: ID }) => {
    if (s.kind === 'bead') { const b = db.beads.find((x) => x.id === s.id); return `${b?.barcode} · ${b?.mukhi}M` }
    const c = db.combinations.find((x) => x.id === s.id); return `${c?.barcode} · ${c?.title}`
  }
  const submit = async () => {
    if (sel.length === 0) return
    const r = await repo.transferIn(sel, user!.id)
    if (!r.ok) { setErr(r.error ?? 'Failed to receive items.'); return }
    setDone(`Received ${sel.length} item${sel.length !== 1 ? 's' : ''} back into the Mumbai Main Store — now sell-ready.`)
    setSel([]); setScan(''); setErr('')
  }

  // Inbound dispatches awaiting acceptance at Mumbai — typically vault →
  // Mumbai moves of premium stock. These don't need a recommender code (the
  // server treats internal-to-Mumbai dispatches as code-exempt), so the UI
  // is a single one-click Accept All per dispatch.
  const inboundToMumbai = useMemo(() => {
    if (!mumbai) return [] as typeof db.dispatches
    return db.dispatches.filter((d) => d.status === 'dispatched' && d.toLocationId === mumbai.id)
  }, [db.dispatches, mumbai])
  const [acceptingId, setAcceptingId] = useState<ID | null>(null)
  const acceptInbound = async (d: typeof db.dispatches[number]) => {
    setAcceptingId(d.id); setErr('')
    const decisions = d.items
      .filter((it) => !it.recalled)
      .map((it) => ({ kind: it.kind, id: it.id, accepted: true }))
    const r = await repo.acceptDispatch(d.id, decisions, 'internal', user!.id)
    setAcceptingId(null)
    if (!r.ok) { setErr(r.error ?? 'Failed to accept the inbound dispatch.'); return }
    setDone(`Received ${decisions.length} item${decisions.length !== 1 ? 's' : ''} from ${locationDisplayName(db, d.fromLocationId)} into the Mumbai Main Store.`)
  }

  // Safety net — when "Coming from" is an exhibition, surface any sellable beads
  // still at that exhibition (and not inside a combination) that AREN'T already in
  // this Transfer In selection. Two outcomes per row: scan it in (it's actually
  // here, just missed), or flag it missing (it's gone). Catches missing items the
  // exhibition team didn't flag on-site — matches the "transfer in difference"
  // check the client described.
  const fromEx = db.exhibitions.find((e) => e.locationId === fromLoc)
  const stillOnSite = useMemo(() => {
    if (!fromEx) return [] as Bead[]
    return db.beads.filter((b) =>
      b.locationId === fromEx.locationId &&
      b.state === 'sellable' &&
      !b.combinationId &&
      !sel.some((s) => s.kind === 'bead' && s.id === b.id),
    )
  }, [db.beads, fromEx, sel])
  const [missingTarget, setMissingTarget] = useState<Bead | null>(null)

  return (
    <div>
      <PageHeader title="Transfer In — Mumbai Main Store" subtitle="Bring stock back into the Mumbai Main Store — e.g. unsold items returning from an exhibition or another store. Scan a barcode, or type a barcode / product name and press Enter." />

      {inboundToMumbai.length > 0 && (
        <Card className="p-4 max-w-2xl mb-4 border-sky-300">
          <div className="flex items-center gap-2 mb-2">
            <ArrowDownToLine size={16} className="text-sky-600" />
            <div className="font-semibold text-ink-900">
              {inboundToMumbai.length} inbound dispatch{inboundToMumbai.length !== 1 ? 'es' : ''} awaiting acceptance
            </div>
            <Chip className="bg-sky-100 text-sky-700 ml-auto">From within</Chip>
          </div>
          <p className="text-sm text-ink-500 mb-3">
            Stock dispatched into the Mumbai Main Store from the Founder Vault or another internal location. One click accepts everything in the dispatch — no recommender code required for internal moves.
          </p>
          <div className="space-y-2">
            {inboundToMumbai.map((d) => {
              const activeItems = d.items.filter((it) => !it.recalled)
              const itemLabels = activeItems.slice(0, 3).map((it) => {
                if (it.kind === 'combination') { const c = db.combinations.find((x) => x.id === it.id); return c ? `${c.title}` : it.id }
                const b = db.beads.find((x) => x.id === it.id); return b ? `${b.varietyName ?? `${b.mukhi}M`} · ${b.barcode}` : it.id
              })
              const extra = activeItems.length - itemLabels.length
              return (
                <div key={d.id} className="rounded-xl border border-ink-100 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-ink-800">{locationDisplayName(db, d.fromLocationId)} → Mumbai Main Store</div>
                    <div className="text-xs text-ink-500 mt-0.5">{activeItems.length} item{activeItems.length !== 1 ? 's' : ''}: {itemLabels.join(', ')}{extra > 0 ? ` + ${extra} more` : ''}</div>
                  </div>
                  <button
                    className="btn-primary shrink-0"
                    disabled={acceptingId === d.id}
                    onClick={() => acceptInbound(d)}
                  >
                    <ArrowDownToLine size={14} /> {acceptingId === d.id ? 'Accepting…' : `Accept all ${activeItems.length}`}
                  </button>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      <Card className="p-4 max-w-2xl">
        <Field label="Coming from (optional filter)">
          <select className="input" value={fromLoc} onChange={(e) => { setFromLoc(e.target.value); setDone('') }}>
            <option value="">Any location with returnable stock</option>
            {sourceLocs.map((l) => <option key={l.id} value={l.id}>{labelForReturn(l.id)}</option>)}
          </select>
        </Field>

        <Field label="Scan or type to add (barcode or product name)">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input className="input pl-9" placeholder="Scan a barcode, or type a barcode / product name + Enter…" value={scan} onChange={(e) => { setScan(e.target.value); setErr('') }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTop() } }} />
          </div>
          {results.length > 0 && (
            <div className="mt-1 rounded-xl border border-ink-100 divide-y divide-ink-100 max-h-56 overflow-y-auto">
              {results.map((r) => (
                <button key={`${r.kind}:${r.id}`} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-ink-50" onClick={() => { add(r.kind, r.id); setScan(''); setErr(''); setDone('') }}>
                  <Search size={13} className="text-ink-400 shrink-0" />
                  <code className="text-xs">{r.label}</code>
                  {has(r.kind, r.id) && <span className="text-[10px] text-emerald-600 font-semibold ml-auto">added</span>}
                </button>
              ))}
            </div>
          )}
        </Field>
        {err && <div className="text-xs text-red-600 -mt-1">{err}</div>}

        {sel.length > 0 && (
          <div className="rounded-xl bg-ink-50 px-3 py-2.5 mb-3">
            <div className="text-xs font-semibold text-ink-600 mb-1.5">Returning ({sel.length})</div>
            <div className="flex flex-wrap gap-1.5">
              {sel.map((s) => (
                <span key={`${s.kind}:${s.id}`} className="chip bg-white border border-ink-200 text-ink-700 flex items-center gap-1">
                  <code className="text-[11px]">{label(s)}</code>
                  <button className="text-ink-400 hover:text-red-600" onClick={() => remove(s.kind, s.id)}>×</button>
                </span>
              ))}
            </div>
          </div>
        )}

        <button className="btn-primary" disabled={sel.length === 0} onClick={submit}><ArrowDownToLine size={16} /> Receive {sel.length || ''} item{sel.length !== 1 ? 's' : ''} into Mumbai</button>
        {done && <div className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-3 py-2">{done}</div>}
      </Card>

      {fromEx && stillOnSite.length > 0 && (
        <Card className="p-4 max-w-2xl mt-4 border-amber-300">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle size={16} className="text-amber-600" />
            <div className="font-semibold text-ink-900">
              {stillOnSite.length} item{stillOnSite.length !== 1 ? 's' : ''} still on-site at {fromEx.name}
            </div>
            <Chip className="bg-amber-100 text-amber-700 ml-auto">Reconcile</Chip>
          </div>
          <p className="text-sm text-ink-500 mb-3">
            These beads were dispatched to {fromEx.name} and never came back through Transfer In or a sale. Either scan them in now, or flag them as missing so the discrepancy is on record.
          </p>
          <div className="rounded-xl border border-ink-100 divide-y divide-ink-100 max-h-72 overflow-y-auto">
            {stillOnSite.map((b) => (
              <div key={b.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <code className="text-xs text-ink-700">{b.barcode}</code>
                <span className="text-ink-500">{b.mukhi}M · {b.sizeTier}</span>
                <div className="ml-auto flex items-center gap-1.5">
                  <button className="btn-ghost text-xs px-2 py-1" onClick={() => add('bead', b.id)}>Receive</button>
                  <button className="btn-danger text-xs px-2 py-1" onClick={() => setMissingTarget(b)}><AlertTriangle size={11} /> Flag missing</button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {missingTarget && fromEx && (
        <FlagMissingModal bead={missingTarget} exhibitionId={fromEx.id} actor={user!.id} onClose={() => setMissingTarget(null)} />
      )}
    </div>
  )
}

// Quick "flag missing" modal used during Transfer In reconciliation — photos optional
// (the bead is gone, can't be photographed). Reason mandatory so the audit log captures
// what the Mumbai team thinks happened.
function FlagMissingModal({ bead, exhibitionId, actor, onClose }: { bead: Bead; exhibitionId: ID; actor: ID; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const submit = async () => {
    if (!reason.trim()) return
    try {
      await repo.reportDiscrepancy({ beadId: bead.id, type: 'missing', reason: reason.trim(), exhibitionId }, actor)
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to flag missing.')
    }
  }
  return (
    <Modal open onClose={onClose} title="Flag bead missing" footer={
      <>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-danger" disabled={!reason.trim()} onClick={submit}><AlertTriangle size={14} /> Flag missing</button>
      </>
    }>
      <div className="rounded-xl bg-ink-50 px-3 py-2 text-sm flex items-center gap-2">
        <code className="font-medium text-ink-800">{bead.barcode}</code>
        <span className="text-ink-500">{bead.mukhi}M · {bead.sizeTier}</span>
      </div>
      <Field label="Reason (required)" hint="What does the Mumbai team think happened?">
        <textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Not found during return scan from Pune expo." />
      </Field>
      <div className="text-[11px] text-ink-400">No photo needed for missing — added to the discrepancy log for super-admin write-off approval.</div>
    </Modal>
  )
}

// Non-tested (NT) bulk stock — its own left-panel section.
export function NonTested() {
  return (
    <div>
      <PageHeader title="RAW - Non-Tested (NT)" subtitle="Raw bulk stock held by Mukhi across Store T / Store S, in inspection, and at RRTL — not yet certified." />
      <NtView />
    </div>
  )
}

// Ready products at the stores — sellable Bandhs / combinations (separate from loose beads).
function ReadyProductsView({ locationId }: { locationId?: ID } = {}) {
  const db = useDb()
  const fallback = db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')
  const scopeId = locationId ?? fallback?.id
  const [q, setQ] = useState('')
  const all = useMemo(() => db.combinations
    .filter((c) => c.state === 'sellable' && c.locationId === scopeId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.combinations, scopeId])
  const products = useMemo(() => all.filter((c) => comboMatches(db, c, q)), [all, q, db])

  if (all.length === 0) {
    return <Card><EmptyState icon={<PackageSearch size={22} />} title="No sell-ready products here" hint="Assemble standalone products (Bandhs) in Products & Combinations. Assigned / sold products are hidden — see Reports." /></Card>
  }
  return (
    <div>
      <Card className="p-3 mb-4">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[180px]">
            <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              className="input pl-9"
              placeholder="Scan or type — barcode, product type (e.g. saraswati bandh)…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
          </div>
          <Chip className="bg-ink-100 text-ink-600 ml-auto">{products.length} of {all.length} sell-ready</Chip>
        </div>
      </Card>

      {products.length === 0 ? (
        <Card><EmptyState icon={<PackageSearch size={22} />} title="No products match" hint="Try a barcode, product name, or clear the search." /></Card>
      ) : (
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {products.map((c) => {
        const meta = COMBINATION_STATE_META[c.state]
        const price = combinationPrice(db, c)
        return (
          <Card key={c.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <code className="text-sm font-semibold text-brand-700">{c.barcode ?? c.code}</code>
              <Chip className={meta.chip}>{meta.label}</Chip>
            </div>
            <div className="font-semibold text-ink-900 mt-1.5">{c.title}</div>
            <div className="text-xs text-ink-500 mt-0.5">{c.componentBeadIds.length} beads · {locationName(db, c.locationId)}</div>
            <div className="text-[11px] text-ink-400">by {userName(db, c.createdByUserId ?? c.makerUserId)} · {formatDate(c.createdAt)}</div>
            <div className="mt-2 flex flex-wrap gap-1">
              {c.componentBeadIds.map((bid) => {
                const b = db.beads.find((x) => x.id === bid)
                const label = !b ? '?' : (b.varietyName ? b.varietyName : `${b.mukhi}M`)
                return <Chip key={bid} className="bg-ink-100 text-ink-600">{label}</Chip>
              })}
            </div>
            <div className="text-lg font-bold tabular-nums mt-3">{inr(price)}</div>
          </Card>
        )
      })}
    </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Certified (unique sellable beads)
// ---------------------------------------------------------------------------
function CertifiedView({ locationId }: { locationId?: ID } = {}) {
  const db = useDb()
  const { user, can } = useAuth()
  const fallback = db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')
  const scopeId = locationId ?? fallback?.id
  const [q, setQ] = useState('')
  const [mukhi, setMukhi] = useState('')
  const [highOnly, setHighOnly] = useState(false)
  const [openId, setOpenId] = useState<ID | null>(null)
  const [convertBead, setConvertBead] = useState<Bead | null>(null)
  const canConvert = can('combination.manage')

  // Sell-ready stock only: sellable beads physically at the scoped location.
  const sellable = useMemo(() => db.beads.filter((b) => b.state === 'sellable' && b.locationId === scopeId), [db.beads, scopeId])
  const mukhis = useMemo(() => [...new Set(sellable.map((b) => b.mukhi))].sort((a, b) => a - b), [sellable])
  const rows = useMemo(() => {
    return sellable
      .filter((b) => beadMatches(db, b, q))
      .filter((b) => (mukhi ? b.mukhi === Number(mukhi) : true))
      .filter((b) => (highOnly ? b.highValue : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [sellable, q, mukhi, highOnly, db])
  const totalValue = rows.reduce((s, b) => s + (b.price ?? b.costValue), 0)

  return (
    <div>
      <Card className="p-3 mb-4">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[180px]">
            <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              className="input pl-9"
              placeholder="Scan or type — barcode, mukhi (e.g. 5 mukhi), grade (e.g. xl), or product type…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
          </div>
          <select className="input w-auto" value={mukhi} onChange={(e) => setMukhi(e.target.value)}>
            <option value="">All Mukhi</option>
            {mukhis.map((m) => <option key={m} value={m}>{m} Mukhi</option>)}
          </select>
          <button onClick={() => setHighOnly((v) => !v)} className={`chip border ${highOnly ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600'}`}>
            <Gem size={13} /> High value
          </button>
          <Chip className="bg-ink-100 text-ink-600 ml-auto">{rows.length} sellable · {inr(totalValue)}</Chip>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState icon={<Boxes size={22} />} title="No beads match" hint="Adjust filters to see inventory." />
        ) : (
          <div className="divide-y divide-ink-100">
            <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <div className="col-span-4">Barcode</div>
              <div className="col-span-2">Mukhi / Size</div>
              <div className="col-span-2">State</div>
              <div className="col-span-2">Location</div>
              <div className="col-span-2 text-right">Price</div>
            </div>
            {rows.map((b) => {
              const meta = beadStateMeta(b.state)
              const showConvert = canConvert && CONVERTIBLE_STATES.includes(b.state)
              return (
                <div key={b.id} className="flex items-center gap-2 px-4 py-3 hover:bg-ink-50">
                  <button onClick={() => setOpenId(b.id)} className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-12 gap-2 text-left items-center">
                    <div className="col-span-2 sm:col-span-4 flex items-center gap-2 min-w-0">
                      <code className="text-sm font-semibold text-ink-900 truncate">{b.barcode}</code>
                      {b.highValue && <Gem size={13} className="text-brand-500 shrink-0" />}
                    </div>
                    <div className="sm:col-span-2 text-sm text-ink-600">{b.mukhi}M · {b.sizeTier}</div>
                    <div className="sm:col-span-2"><Chip className={meta.chip}>{meta.label}</Chip></div>
                    <div className="sm:col-span-2 text-sm text-ink-600 truncate">{locationName(db, b.locationId)}</div>
                    <div className="sm:col-span-2 text-right text-sm font-semibold tabular-nums">{inr(b.price ?? b.costValue)}</div>
                  </button>
                  {showConvert && (
                    <button className="shrink-0 chip border border-brand-200 text-brand-700 hover:bg-brand-50 text-xs flex items-center gap-1" title="Convert grade (same barcode)" onClick={() => setConvertBead(b)}><Replace size={12} /> Convert</button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {openId && <BeadDetail beadId={openId} onClose={() => setOpenId(null)} />}
      {convertBead && <ConvertGradeModal bead={convertBead} actor={user!.id} onClose={() => setConvertBead(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Non-tested (NT) bulk stock — grouped by Mukhi across Store T / Store S / RRTL
// ---------------------------------------------------------------------------
type Bucket = 'all' | 't' | 's' | 'un' | 'insp' | 'lab'

function NtView() {
  const db = useDb()
  const { can, user } = useAuth()
  const [moveLot, setMoveLot] = useState<Lot | null>(null)
  const [bucket, setBucket] = useState<Bucket>('all')
  const [reqOpen, setReqOpen] = useState(false)
  const [inspOpen, setInspOpen] = useState(false)

  const storeT = db.locations.find((l) => l.type === 'founder_store')
  const storeS = db.locations.find((l) => l.type === 'warehouse')
  const lab = db.locations.find((l) => l.type === 'lab')
  const bay = db.locations.find((l) => l.type === 'inspection')

  const bucketOf = (l: Lot): Bucket =>
    l.locationId === storeT?.id ? 't' : l.locationId === storeS?.id ? 's' : l.locationId === lab?.id ? 'lab' : l.locationId === bay?.id ? 'insp' : 'un'

  // Sort puts numbered mukhi rows first (ascending), then named-variety rows
  // (Ganesh / Trijuti / etc.) alphabetically below them — keeps the table
  // scannable for the most common case but never strands varietyName-only lots.
  const gradeSortKey = (l: Lot) => l.mukhi != null ? l.mukhi : 1000 + (l.varietyName ?? 'ZZZ').charCodeAt(0)
  const ntLots = useMemo(
    () => db.lots.filter((l) => NT_STATES.includes(l.state)).sort((a, b) => gradeSortKey(a) - gradeSortKey(b)),
    [db.lots],
  )
  const filteredLots = bucket === 'all' ? ntLots : ntLots.filter((l) => bucketOf(l) === bucket)
  const BUCKET_LABEL: Record<Bucket, string> = { all: 'All locations', t: 'Store T (vault)', s: 'Store S (warehouse)', un: 'Unassigned', insp: 'In inspection', lab: 'At RRTL (testing)' }

  // Group key is the display label — `${mukhi} Mukhi` for numbered grades or
  // the variety name (Trijuti / Ganesh / Gaurishankar / Sawar) for named
  // varieties. Keying by the raw `l.mukhi` (which is undefined for named
  // varieties) collapsed every named-variety lot into the same row and
  // rendered the label as just " Mukhi".
  const grouped = useMemo(() => {
    type Row = { label: string; sortKey: number; t: number; s: number; insp: number; lab: number; un: number; total: number }
    const m = new Map<string, Row>()
    ntLots.forEach((l) => {
      const label = l.varietyName ? l.varietyName : `${l.mukhi} Mukhi`
      const g = m.get(label) ?? { label, sortKey: gradeSortKey(l), t: 0, s: 0, insp: 0, lab: 0, un: 0, total: 0 }
      if (l.locationId === storeT?.id) g.t += l.quantity
      else if (l.locationId === storeS?.id) g.s += l.quantity
      else if (l.locationId === bay?.id) g.insp += l.quantity
      else if (l.locationId === lab?.id) g.lab += l.quantity
      else g.un += l.quantity // no store assigned yet
      g.total += l.quantity
      m.set(label, g)
    })
    return [...m.values()].sort((a, b) => a.sortKey - b.sortKey)
  }, [ntLots, storeT, storeS, lab, bay])

  const totals = grouped.reduce((acc, g) => ({ t: acc.t + g.t, s: acc.s + g.s, insp: acc.insp + g.insp, lab: acc.lab + g.lab, un: acc.un + g.un, total: acc.total + g.total }), { t: 0, s: 0, insp: 0, lab: 0, un: 0, total: 0 })

  // RRTL testing requests grouped by REQ (pending → in testing → certified)
  const requestGroups = useMemo(() => {
    return db.testingRequests
      .map((req) => {
        const lots = db.lots.filter((l) => l.testRequestId === req.id)
        const certified = lots.reduce((s, l) => s + db.beads.filter((b) => b.lotId === l.id).length, 0)
        const pending = lots.reduce((s, l) => s + (['sent_to_lab', 'partially_certified'].includes(l.state) ? l.quantity : 0), 0)
        const status: ReqStatus = pending === 0 ? 'completed' : certified > 0 ? 'in_testing' : 'awaiting'
        return { req, lots, certified, pending, status }
      })
      .filter((g) => g.lots.length > 0)
      .sort((a, b) => REQ_STATUS[a.status].order - REQ_STATUS[b.status].order || priorityRank(a.req.priority) - priorityRank(b.req.priority))
  }, [db.testingRequests, db.lots, db.beads])

  return (
    <div>
      <div className="flex flex-wrap items-start gap-2 mb-4">
        <div className="flex-1 min-w-[260px] rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 flex items-center gap-2">
          <Chip className="bg-amber-200 text-amber-800 font-mono">NT</Chip>
          Every procured bead is <strong>Non-Tested (NT)</strong> until RRTL certifies it. NT stock is held in bulk by Mukhi at Store T / Store S, moves to RRTL for testing, and once tested goes by default to the Mumbai Main Store.
        </div>
        {can('inventory.transition') && (
          <div className="flex gap-2 shrink-0">
            <button className="btn-ghost" onClick={() => setInspOpen(true)}><ClipboardCheck size={15} /> Send for inspection</button>
            <button className="btn-primary" onClick={() => setReqOpen(true)}><FlaskConical size={15} /> Direct RRTL Testing Request</button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-4">
        <Stat label="Total NT beads" value={totals.total} sub={`${ntLots.length} lots`} active={bucket === 'all'} onClick={() => setBucket('all')} />
        <Stat label="Store T (vault)" value={totals.t} active={bucket === 't'} onClick={() => setBucket('t')} />
        <Stat label="Store S (warehouse)" value={totals.s} active={bucket === 's'} onClick={() => setBucket('s')} />
        <Stat label="Unassigned" value={totals.un} tone="unassigned" active={bucket === 'un'} onClick={() => setBucket('un')} />
        <Stat label="In inspection" value={totals.insp} tone="insp" active={bucket === 'insp'} onClick={() => setBucket('insp')} />
        <Stat label="At RRTL (testing)" value={totals.lab} tone="lab" active={bucket === 'lab'} onClick={() => setBucket('lab')} />
      </div>

      {/* Grouped by Mukhi */}
      <Card className="overflow-hidden mb-4">
        {grouped.length === 0 ? (
          <EmptyState icon={<PackageSearch size={22} />} title="No non-tested stock" hint="Procured bulk lots appear here grouped by Mukhi." />
        ) : (
          <div className="divide-y divide-ink-100">
            <div className="grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              <div className="col-span-3">Mukhi</div>
              <div className="col-span-2 text-right">Store T</div>
              <div className="col-span-2 text-right">Store S</div>
              <div className="col-span-1 text-right">Unasgn</div>
              <div className="col-span-2 text-right">Inspecting</div>
              <div className="col-span-1 text-right">RRTL</div>
              <div className="col-span-1 text-right">Total</div>
            </div>
            {grouped.map((g) => (
              <div key={g.label} className="grid grid-cols-12 gap-2 px-4 py-2.5 items-center text-sm">
                <div className="col-span-3 font-semibold text-ink-900 flex items-center gap-2">{g.label} <Chip className="bg-amber-100 text-amber-700 font-mono">NT</Chip></div>
                <div className="col-span-2 text-right tabular-nums">{g.t || '—'}</div>
                <div className="col-span-2 text-right tabular-nums">{g.s || '—'}</div>
                <div className="col-span-1 text-right tabular-nums text-amber-700">{g.un || '—'}</div>
                <div className="col-span-2 text-right tabular-nums text-blue-600">{g.insp || '—'}</div>
                <div className="col-span-1 text-right tabular-nums text-purple-700">{g.lab || '—'}</div>
                <div className="col-span-1 text-right tabular-nums font-bold">{g.total}</div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* RRTL request tracker — grouped by request, with per-lot vendor tags */}
      {requestGroups.length > 0 && (
        <Card className="overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-ink-100 flex items-center gap-2">
            <FlaskConical size={15} className="text-purple-600" />
            <span className="font-semibold text-ink-900">RRTL testing requests — status</span>
            <Chip className="bg-ink-100 text-ink-600">{requestGroups.length}</Chip>
          </div>
          <div className="divide-y divide-ink-100">
            {requestGroups.map(({ req, lots, certified, pending, status }) => {
              const pr = PRIORITY_META[req.priority]
              const st = REQ_STATUS[status]
              return (
                <div key={req.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <code className="font-semibold text-ink-900">{req.code}</code>
                    <Chip className={pr.chip}>{pr.label}</Chip>
                    <span className="text-xs text-ink-400">from {locationName(db, req.sourceLocationId)}</span>
                    <div className="ml-auto flex items-center gap-3">
                      <span className="text-xs text-ink-500 tabular-nums">{certified} certified · {pending} pending</span>
                      <Chip className={st.chip}>{st.label}</Chip>
                    </div>
                  </div>
                  <div className="mt-1.5 grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                    {lots.map((l) => {
                      const vendor = db.vendors.find((v) => v.id === l.vendorId)
                      const cert = db.beads.filter((b) => b.lotId === l.id).length
                      return (
                        <div key={l.id} className="rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs flex items-center justify-between gap-2">
                          <span className="font-medium text-ink-700">{l.varietyName ? l.varietyName : `${l.mukhi} Mukhi`} <span className="text-ink-400">· {vendor?.code}</span></span>
                          <span className="text-ink-500 tabular-nums shrink-0">{cert}✓ · {['sent_to_lab', 'partially_certified'].includes(l.state) ? l.quantity : 0} pend</span>
                        </div>
                      )
                    })}
                  </div>
                  {req.notes && <p className="text-[11px] text-ink-400 italic mt-1">{req.notes}</p>}
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {/* Lot-level detail — drill-down by bucket, with batch + vendor and inline store assignment */}
      {ntLots.length > 0 && (
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="font-semibold text-ink-900">NT lots</span>
            <Chip className={bucket === 'un' ? 'bg-amber-100 text-amber-700' : 'bg-ink-100 text-ink-600'}>{BUCKET_LABEL[bucket]} · {filteredLots.length}</Chip>
            {bucket !== 'all' && <button className="text-xs text-brand-600 hover:underline ml-auto" onClick={() => setBucket('all')}>Show all</button>}
          </div>
          {filteredLots.length === 0 ? (
            <EmptyState icon={<PackageSearch size={20} />} title={`No NT lots in ${BUCKET_LABEL[bucket]}`} hint="Pick another bucket above." />
          ) : (() => {
            // Reusable lot-card renderer so flat and grouped views share markup.
            const renderLotCard = (lot: Lot) => {
              const meta = lotStateMeta(lot.state)
              const vendor = db.vendors.find((v) => v.id === lot.vendorId)
              const batch = db.batches.find((b) => b.id === lot.batchId)
              const pr = lot.testPriority ? PRIORITY_META[lot.testPriority] : null
              const unassigned = !lot.locationId
              return (
                <div key={lot.id} className="rounded-xl border border-ink-100 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink-800">{lot.varietyName ? lot.varietyName : `${lot.mukhi} Mukhi`}</span>
                    <div className="flex items-center gap-1.5">
                      <Chip className="bg-amber-100 text-amber-700 font-mono">NT</Chip>
                      {pr ? <Chip className={pr.chip}>{pr.label}</Chip> : <Chip className={meta.chip}>{meta.label}</Chip>}
                    </div>
                  </div>
                  <div className="text-xs text-ink-500 mt-1">
                    {lot.quantity > 0 ? `${lot.quantity} pcs` : 'Qty not counted'} · {unassigned ? <span className="text-amber-600 font-medium">Unassigned</span> : locationName(db, lot.locationId)}
                  </div>
                  <div className="text-[11px] text-ink-400 mt-0.5">{vendorLabelOf(vendor, can('costs.view'))}</div>
                  <div className="text-[11px] text-ink-400">Batch <code>{batch?.batchCode ?? '—'}</code> · <code>{lot.lotCode}</code></div>
                  {can('inventory.transition') && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {unassigned && storeT && <button className="chip border border-ink-200 text-ink-700 hover:border-brand-400 text-xs" onClick={() => repo.transferLot(lot.id, storeT.id, user!.id)}>→ Store T</button>}
                      {unassigned && storeS && <button className="chip border border-ink-200 text-ink-700 hover:border-brand-400 text-xs" onClick={() => repo.transferLot(lot.id, storeS.id, user!.id)}>→ Store S</button>}
                      <button className="text-xs text-brand-600 hover:underline flex items-center gap-1" onClick={() => setMoveLot(lot)}>
                        <ArrowRightLeft size={12} />
                        {(() => {
                          if (unassigned) return 'Assign / more'
                          const loc = db.locations.find((l) => l.id === lot.locationId)
                          if (loc?.type === 'lab') return 'Recall from RRTL'
                          if (loc?.type === 'inspection') return 'Move lot'
                          return 'Send to RRTL'
                        })()}
                      </button>
                    </div>
                  )}
                </div>
              )
            }
            // On the "All locations" view, group lots into per-location section
            // cards so Store T, Store S, Inspection Bay, RRTL each render as a
            // distinct block. Makes "what's where" obvious at a glance.
            // Specific bucket views stay flat (one grid).
            if (bucket !== 'all') {
              return (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {filteredLots.map(renderLotCard)}
                </div>
              )
            }
            // Order matches the stat-tile order: T → S → unassigned → inspection → RRTL
            const groupOrder: Bucket[] = ['t', 's', 'un', 'insp', 'lab']
            const groups = groupOrder
              .map((key) => ({ key, lots: filteredLots.filter((l) => bucketOf(l) === key) }))
              .filter((g) => g.lots.length > 0)
            return (
              <div className="space-y-4">
                {groups.map(({ key, lots }) => {
                  const totalPcs = lots.reduce((s, l) => s + (l.quantity || 0), 0)
                  return (
                    <div key={key}>
                      <div className="flex items-baseline gap-2 mb-2">
                        <h4 className="text-sm font-semibold text-ink-800">{BUCKET_LABEL[key]}</h4>
                        <span className="text-[11px] text-ink-500">{totalPcs} pcs · {lots.length} lot{lots.length === 1 ? '' : 's'}</span>
                      </div>
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {lots.map(renderLotCard)}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })()}
        </Card>
      )}

      {moveLot && <MoveLotModal lot={moveLot} onClose={() => setMoveLot(null)} />}
      {reqOpen && <NewTestingRequestModal defaultStore={bucket === 't' ? storeT?.id : bucket === 's' ? storeS?.id : undefined} onClose={() => setReqOpen(false)} />}
      {inspOpen && <NewInspectionRequestModal defaultStore={bucket === 't' ? storeT?.id : bucket === 's' ? storeS?.id : undefined} onClose={() => setInspOpen(false)} />}
    </div>
  )
}

// Raise a visual-inspection request: send never-tested NT stock from a store to the inspection bay.
function NewInspectionRequestModal({ onClose, defaultStore }: { onClose: () => void; defaultStore?: string }) {
  const db = useDb()
  const { user, can } = useAuth()
  const storeT = db.locations.find((l) => l.type === 'founder_store')
  const storeS = db.locations.find((l) => l.type === 'warehouse')
  const stores = [storeT, storeS].filter(Boolean) as { id: string; name: string }[]
  const [sourceId, setSourceId] = useState(defaultStore || storeS?.id || storeT?.id || '')
  const [notes, setNotes] = useState('')
  const [sel, setSel] = useState<Record<string, number>>({})
  const [err, setErr] = useState('')

  // Never-tested bulk, or a partially-certified remainder (already been to RRTL), can be sent for inspection.
  const lots = db.lots
    .filter((l) => l.locationId === sourceId && ['uninspected', 'partially_certified'].includes(l.state) && l.quantity > 0)
    .sort((a, b) => a.mukhi - b.mukhi)

  const toggle = (lot: Lot) => setSel((s) => { const n = { ...s }; if (n[lot.id] != null) delete n[lot.id]; else n[lot.id] = lot.quantity; return n })
  const setQty = (lotId: string, q: number, max: number) => setSel((s) => ({ ...s, [lotId]: Math.max(1, Math.min(q || 0, max)) }))
  const lines = Object.entries(sel).filter(([, q]) => q > 0).map(([lotId, quantity]) => ({ lotId, quantity }))
  const totalBeads = lines.reduce((s, l) => s + l.quantity, 0)

  const submit = async () => {
    const r = await repo.createInspectionRequest({ sourceLocationId: sourceId, notes: notes || undefined, lines }, user!.id)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Could not create the request.')
  }

  return (
    <Modal open onClose={onClose} wide title="Send for visual inspection" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={lines.length === 0} onClick={submit}>Send to inspection{lines.length ? ` · ${lines.length} lots · ${totalBeads} beads` : ''}</button>
    </>}>
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 mb-3">{err}</div>}
      <Field label="From store">
        <select className="input" value={sourceId} onChange={(e) => { setSourceId(e.target.value); setSel({}) }}>
          {stores.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>

      <div className="label">Select never-tested lots &amp; quantity to send for inspection</div>
      {lots.length === 0 ? (
        <div className="rounded-xl bg-ink-50 text-ink-500 text-sm px-3 py-4 text-center">No un-inspected NT stock at this store.</div>
      ) : (
        <div className="space-y-1.5 max-h-72 overflow-auto pr-1">
          {lots.map((lot) => {
            const vendor = db.vendors.find((v) => v.id === lot.vendorId)
            const checked = sel[lot.id] != null
            return (
              <div key={lot.id} className={`rounded-xl border p-2.5 flex items-center gap-3 ${checked ? 'border-brand-300 bg-brand-50/40' : 'border-ink-100'}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(lot)} className="size-4 accent-brand-600" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-ink-800 flex items-center gap-1.5">{lot.varietyName ? lot.varietyName : `${lot.mukhi} Mukhi`} <Chip className="bg-amber-100 text-amber-700 font-mono">NT</Chip>{lot.state === 'partially_certified' && <Chip className="bg-indigo-100 text-indigo-700">re-inspect</Chip>}</div>
                  <div className="text-[11px] text-ink-400">{vendorLabelOf(vendor, can('costs.view'))} · <code>{lot.lotCode}</code> · {lot.quantity} available</div>
                </div>
                {checked && (
                  <label className="text-[11px] text-ink-500 shrink-0">Send qty
                    <input type="number" min={1} max={lot.quantity} className="input mt-0.5 w-24" value={sel[lot.id]} onChange={(e) => setQty(lot.id, Number(e.target.value), lot.quantity)} />
                  </label>
                )}
              </div>
            )
          })}
        </div>
      )}

      <Field label="Notes (optional)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. monsoon batch QC" /></Field>
      <p className="text-xs text-ink-400">Selected beads move to the Visual Inspection Bay. The team inspects incrementally; accepted beads go to RRTL, rejected become vendor returns. Lots tagged <span className="text-indigo-700 font-medium">re-inspect</span> have already been to RRTL.</p>
    </Modal>
  )
}

// Raise one RRTL testing request across multiple NT lots (single or many beads, different vendors).
function NewTestingRequestModal({ onClose, defaultStore }: { onClose: () => void; defaultStore?: string }) {
  const db = useDb()
  const { user, can } = useAuth()
  const storeT = db.locations.find((l) => l.type === 'founder_store')
  const storeS = db.locations.find((l) => l.type === 'warehouse')
  const stores = [storeT, storeS].filter(Boolean) as { id: string; name: string }[]
  const [sourceId, setSourceId] = useState(defaultStore || storeT?.id || storeS?.id || '')
  const [priority, setPriority] = useState<TestPriority>('medium')
  const [notes, setNotes] = useState('')
  const [sel, setSel] = useState<Record<string, number>>({})
  const [err, setErr] = useState('')

  // NT bulk physically at the chosen store that can be sent for testing
  // (never-tested or a partially-certified remainder that's back at the store).
  const lots = db.lots
    .filter((l) => l.locationId === sourceId && ['uninspected', 'visually_inspected', 'partially_certified'].includes(l.state) && l.quantity > 0)
    .sort((a, b) => a.mukhi - b.mukhi)

  const toggle = (lot: Lot) => setSel((s) => { const n = { ...s }; if (n[lot.id] != null) delete n[lot.id]; else n[lot.id] = lot.quantity; return n })
  const setQty = (lotId: string, q: number, max: number) => setSel((s) => ({ ...s, [lotId]: Math.max(1, Math.min(q || 0, max)) }))
  const lines = Object.entries(sel).filter(([, q]) => q > 0).map(([lotId, quantity]) => ({ lotId, quantity }))
  const totalBeads = lines.reduce((s, l) => s + l.quantity, 0)

  const submit = async () => {
    const r = await repo.createTestingRequest({ sourceLocationId: sourceId, priority, notes: notes || undefined, lines }, user!.id)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Could not create the request.')
  }

  return (
    <Modal open onClose={onClose} wide title="Direct RRTL Testing Request" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={lines.length === 0} onClick={submit}>Send to RRTL{lines.length ? ` · ${lines.length} lots · ${totalBeads} beads` : ''}</button>
    </>}>
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 mb-3">{err}</div>}
      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <Field label="From store">
          <select className="input" value={sourceId} onChange={(e) => { setSourceId(e.target.value); setSel({}) }}>
            {stores.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="Testing priority" hint="RRTL processes High-priority requests first.">
          <div className="flex gap-2">
            {(['high', 'medium', 'low'] as TestPriority[]).map((p) => (
              <button key={p} type="button" onClick={() => setPriority(p)} className={`flex-1 chip border justify-center ${priority === p ? PRIORITY_META[p].chip + ' border-transparent' : 'border-ink-200 text-ink-600'}`}>{PRIORITY_META[p].label}</button>
            ))}
          </div>
        </Field>
      </div>

      <div className="label">Select lots &amp; quantity to send (a single bead or many, from any vendor)</div>
      {lots.length === 0 ? (
        <div className="rounded-xl bg-ink-50 text-ink-500 text-sm px-3 py-4 text-center">No sendable NT stock at this store.</div>
      ) : (
        <div className="space-y-1.5 max-h-72 overflow-auto pr-1">
          {lots.map((lot) => {
            const vendor = db.vendors.find((v) => v.id === lot.vendorId)
            const checked = sel[lot.id] != null
            return (
              <div key={lot.id} className={`rounded-xl border p-2.5 flex items-center gap-3 ${checked ? 'border-brand-300 bg-brand-50/40' : 'border-ink-100'}`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(lot)} className="size-4 accent-brand-600" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-ink-800">{lot.varietyName ? lot.varietyName : `${lot.mukhi} Mukhi`} <Chip className="bg-amber-100 text-amber-700 font-mono">NT</Chip></div>
                  <div className="text-[11px] text-ink-400">{vendorLabelOf(vendor, can('costs.view'))} · <code>{lot.lotCode}</code> · {lot.quantity} available</div>
                </div>
                {checked && (
                  <label className="text-[11px] text-ink-500 shrink-0">Send qty
                    <input type="number" min={1} max={lot.quantity} className="input mt-0.5 w-24" value={sel[lot.id]} onChange={(e) => setQty(lot.id, Number(e.target.value), lot.quantity)} />
                  </label>
                )}
              </div>
            )
          })}
        </div>
      )}

      <Field label="Notes (optional)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. rare-Mukhi verification" /></Field>
      <p className="text-xs text-ink-400">Sending splits each lot — the chosen quantity goes to RRTL (tagged to this request); the remainder stays at the store.</p>
    </Modal>
  )
}

function Stat({ label, value, sub, tone, onClick, active }: { label: string; value: number; sub?: string; tone?: 'lab' | 'unassigned' | 'insp'; onClick?: () => void; active?: boolean }) {
  const color = tone === 'lab' ? 'text-purple-700' : tone === 'unassigned' ? 'text-amber-600' : tone === 'insp' ? 'text-blue-600' : 'text-ink-900'
  const inner = (
    <>
      <div className="text-xs text-ink-500">{label}</div>
      <div className={`text-2xl font-bold tabular-nums ${color}`}>{value}</div>
      {sub && <div className="text-[11px] text-ink-400">{sub}</div>}
    </>
  )
  if (!onClick) return <Card className="p-3">{inner}</Card>
  return (
    <button onClick={onClick} className={`card p-3 text-left transition hover:border-brand-300 ${active ? 'ring-2 ring-brand-400 border-brand-300' : ''}`}>{inner}</button>
  )
}

function MoveLotModal({ lot, onClose }: { lot: Lot; onClose: () => void }) {
  const db = useDb()
  const { user, can } = useAuth()
  const vendor = db.vendors.find((v) => v.id === lot.vendorId)
  const unassigned = !lot.locationId
  // Unassigned stock must be assigned to a store first — RRTL is not a valid destination yet.
  const allowedTypes = unassigned ? ['founder_store', 'warehouse'] : ['founder_store', 'warehouse', 'lab']
  const destinations = db.locations.filter((l) => allowedTypes.includes(l.type) && l.id !== lot.locationId)
  const [toLocationId, setToLocationId] = useState(destinations[0]?.id ?? '')
  const [priority, setPriority] = useState<TestPriority>('medium')
  // Default to the full lot — but allow Store T / Store S to send just a few
  // beads at a time. Split happens transparently in repo.transferLot when this
  // is less than lot.quantity (new child lot at destination, original keeps the rest).
  const [quantity, setQuantity] = useState<number>(lot.quantity || 1)
  const [err, setErr] = useState('')
  const isLab = db.locations.find((l) => l.id === toLocationId)?.type === 'lab'
  const canSplit = lot.quantity > 1
  const isPartial = quantity > 0 && quantity < lot.quantity
  const validQty = quantity > 0 && quantity <= lot.quantity

  const submit = async () => {
    if (!validQty) { setErr(`Quantity must be between 1 and ${lot.quantity}.`); return }
    const opts: { priority?: TestPriority; quantity?: number } = {}
    if (isLab) opts.priority = priority
    if (isPartial) opts.quantity = quantity
    const r = await repo.transferLot(lot.id, toLocationId, user!.id, opts)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Could not move lot.')
  }

  return (
    <Modal open onClose={onClose} title={`Move ${lot.varietyName ? lot.varietyName : `${lot.mukhi} Mukhi`} · ${lot.lotCode}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!toLocationId || !validQty} onClick={submit}>
        {isLab ? `Send ${isPartial ? `${quantity} of ${lot.quantity}` : 'lot'} to RRTL` : `Move ${isPartial ? `${quantity} of ${lot.quantity}` : 'lot'}`}
      </button>
    </>}>
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 mb-3">{err}</div>}
      <div className="text-sm text-ink-500 mb-3">
        {lot.quantity > 0 ? `${lot.quantity} pcs` : 'Uncounted'} of <strong>{lot.varietyName ? lot.varietyName : `${lot.mukhi} Mukhi`}</strong> from vendor <strong>{vendorLabelOf(vendor, can('costs.view'))}</strong>, currently <strong>{lot.locationId ? `at ${locationName(db, lot.locationId)}` : 'Unassigned'}</strong>.
      </div>
      {unassigned && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 mb-3">
          Unassigned stock must be assigned to <strong>Store T</strong> or <strong>Store S</strong> first. It can be sent to RRTL only after it has a store.
        </div>
      )}
      <Field label="Move to">
        <select className="input" value={toLocationId} onChange={(e) => setToLocationId(e.target.value)}>
          {destinations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.type === 'lab' ? ' (test)' : ''}</option>)}
        </select>
      </Field>
      {canSplit && (
        <Field
          label="Quantity to move"
          hint={isPartial ? `Splits the lot — ${quantity} pc(s) move; ${lot.quantity - quantity} pc(s) stay at ${locationName(db, lot.locationId) || 'source'}. The moved portion becomes a new child lot under ${lot.lotCode}.` : `Moves the whole ${lot.quantity}-piece lot.`}
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={lot.quantity}
              className="input"
              value={quantity}
              onChange={(e) => { setQuantity(Math.max(1, Math.min(lot.quantity, Number(e.target.value) || 0))); setErr('') }}
            />
            <button type="button" onClick={() => setQuantity(lot.quantity)} className="chip border border-ink-200 text-ink-600 hover:bg-ink-50 text-xs whitespace-nowrap">Move all ({lot.quantity})</button>
          </div>
        </Field>
      )}
      {isLab && (
        <Field label="Testing priority" hint="RRTL processes High-priority requests first.">
          <div className="flex gap-2">
            {(['high', 'medium', 'low'] as TestPriority[]).map((p) => (
              <button key={p} type="button" onClick={() => setPriority(p)} className={`flex-1 chip border justify-center ${priority === p ? PRIORITY_META[p].chip + ' border-transparent' : 'border-ink-200 text-ink-600'}`}>
                {PRIORITY_META[p].label}
              </button>
            ))}
          </div>
        </Field>
      )}
      <p className="text-xs text-ink-400">Sending to RRTL marks the lot as "at lab" with your chosen priority and vendor reference, and queues it for certification.</p>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Founder Vault — rare, high-value stock physically held by the founder.
// Mirrors the Mumbai Main Store "View Stock" page but scoped to Store T.
// Gated by `costs.view` so only founder/admin land here from the nav.
// ---------------------------------------------------------------------------
export function FounderVault() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<'beads' | 'products'>('beads')
  const db = useDb()
  const vault = db.locations.find((l) => l.code === 'T') ?? db.locations.find((l) => l.type === 'founder_store')
  const beadCount = db.beads.filter((b) => b.state === 'sellable' && b.locationId === vault?.id).length
  const productCount = db.combinations.filter((c) => c.state === 'sellable' && c.locationId === vault?.id).length

  if (!vault) {
    return (
      <div>
        <PageHeader title="Founder Vault" subtitle="Rare, high-value stock physically held by the founder." />
        <Card><EmptyState icon={<Boxes size={22} />} title="Founder Vault not found" hint="No location of type 'founder_store' is configured." /></Card>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Founder Vault"
        subtitle="Sell-ready rare stock held in the founder's vault (Store T). Use this view to verify pricing on 14M / 1M / other individually-priced beads before they move to a sale or exhibition."
        actions={
          <button className="btn-primary" onClick={() => navigate('/vault/transfer-out')}>
            <Send size={15} /> Transfer Out
          </button>
        }
      />
      <Tabs
        tabs={[
          { id: 'beads', label: 'Individual beads', count: beadCount },
          { id: 'products', label: 'Ready products', count: productCount },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'beads' ? <CertifiedView locationId={vault.id} /> : <ReadyProductsView locationId={vault.id} />}
    </div>
  )
}

// Thin wrapper around <TransferOut/> that pins the source to the Founder Vault.
// Same scan-driven UX as Mumbai → Exhibition transfers, just sourced from the vault.
export function VaultTransferOut() {
  const db = useDb()
  const vault = db.locations.find((l) => l.code === 'T') ?? db.locations.find((l) => l.type === 'founder_store')
  if (!vault) {
    return (
      <div>
        <PageHeader title="Transfer Out — Founder Vault" subtitle="Send rare stock to an exhibition." />
        <Card><EmptyState icon={<Boxes size={22} />} title="Founder Vault not found" hint="No location of type 'founder_store' is configured." /></Card>
      </div>
    )
  }
  return (
    <TransferOut
      fromLocationId={vault.id}
      title="Transfer Out — Founder Vault"
      subtitle="Send rare vault stock to an exhibition or another store. Scan a barcode or type a barcode / product name. The exhibition recommender accepts with their secret code at the other end."
    />
  )
}
