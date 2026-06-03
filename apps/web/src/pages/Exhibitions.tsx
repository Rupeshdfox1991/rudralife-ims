import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Tent, Plus, PackageCheck, MapPin, Calendar, Lock, CheckCircle2, KeyRound, Pencil, Trash2, ScanLine, ChevronRight, Receipt, ArrowLeft } from 'lucide-react'
import { RecommenderCodeChip } from '@/components/RecommenderCodeChip'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState, Tabs, Avatar } from '@/components/ui'
import { inr, formatDate, formatDateRange, cn } from '@/lib/format'
import { exhibitionStock, exhibitionProducts, combinationPrice, userName, userExhibitions, exhibitionExpenses as selectExpenses, exhibitionExpenseTotals, netRevenue, userHasRole } from '@/lib/selectors'
import { beadMatches, comboMatches } from '@/lib/search'
import { ReceivedInventory, ExhibitionProducts, ExhibitionPOS } from './Exhibition'
import type { ReconStatus } from '@/lib/selectors'
import type { Exhibition, ExhibitionExpense, ExhibitionExpenseCategory, User, Dispatch, ID } from '@/lib/types'

// Pick one or many users (chips toggle on/off).
export function UserMultiSelect({ users, selected, onChange }: { users: User[]; selected: ID[]; onChange: (ids: ID[]) => void }) {
  const toggle = (id: ID) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  if (users.length === 0) return <span className="text-xs text-ink-400">No users available</span>
  return (
    <div className="flex flex-wrap gap-1.5">
      {users.map((u) => (
        <button key={u.id} type="button" onClick={() => toggle(u.id)} className={cn('chip border text-sm', selected.includes(u.id) ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600')}>{u.name}</button>
      ))}
    </div>
  )
}

const STATUS_META: Record<Exhibition['status'], string> = {
  planned: 'bg-ink-100 text-ink-600',
  active: 'bg-emerald-100 text-emerald-700',
  closing: 'bg-amber-100 text-amber-700',
  closed: 'bg-ink-200 text-ink-700',
}

export default function Exhibitions() {
  const db = useDb()
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const [create, setCreate] = useState(false)
  const [showClosed, setShowClosed] = useState(false)
  const myExhibitionIds = new Set(userExhibitions(db, user!.id).map((e) => e.id))
  const isRosteredOn = (exId: ID) => myExhibitionIds.has(exId)
  // Card body → default tab; POS shortcut → directly to /pos.
  // Routing to a full-page detail (not a modal) means accidental clicks outside
  // CAN'T discard a half-filled bill or photo upload — there is no backdrop.
  const open = (exId: ID, tab: DetailTab = 'stock') => navigate(`/exhibitions/${exId}/${tab}`)

  const list = [...db.exhibitions]
    .filter((e) => showClosed || e.status !== 'closed')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const closedCount = db.exhibitions.filter((e) => e.status === 'closed').length

  return (
    <div>
      <PageHeader
        title="Exhibitions"
        subtitle="Active exhibitions — add, edit, manage the team, accept stock, and reconcile."
        actions={<div className="flex items-center gap-2">
          {closedCount > 0 && <button onClick={() => setShowClosed((v) => !v)} className={`chip border ${showClosed ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600'}`}>{showClosed ? 'Hide' : 'Show'} closed ({closedCount})</button>}
          {can('exhibition.manage') && <button className="btn-primary" onClick={() => setCreate(true)}><Plus size={16} /> New exhibition</button>}
        </div>}
      />

      {list.length === 0 ? (
        <Card><EmptyState icon={<Tent size={22} />} title="No active exhibitions" hint={can('exhibition.manage') ? 'Add one to get started.' : undefined} /></Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {list.map((ex) => {
            const stockCount = exhibitionStock(db, ex.id).length + exhibitionProducts(db, ex.id).length
            const revenue = netRevenue(db.sales.filter((s) => s.exhibitionId === ex.id))
            const disc = db.discrepancies.filter((d) => d.exhibitionId === ex.id)
            const missing = disc.filter((d) => d.type === 'missing').length
            const broken = disc.filter((d) => d.type === 'broken' || d.type === 'damaged').length
            const pendingDsp = db.dispatches.filter((d) => d.toExhibitionId === ex.id && d.status === 'dispatched').length
            // POS shortcut is only relevant for people who can actually operate this exhibition:
            // someone rostered on it with `exhibition.operate`, or a super admin / admin via `exhibition.manage`.
            // A closed exhibition shows a "Locked" hint instead — bills can't be created until the super admin re-opens.
            const canOperateThis = (can('exhibition.operate') && isRosteredOn(ex.id)) || can('exhibition.manage')
            const openHere = (tab: DetailTab) => open(ex.id, tab)
            const billsCount = db.sales.filter((s) => s.exhibitionId === ex.id).length
            return (
              <div key={ex.id} className="card p-4 hover:shadow-lift transition-all flex flex-col">
                <button onClick={() => openHere('stock')} className="text-left">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-ink-900">{ex.name}</div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {pendingDsp > 0 && <Chip className="bg-amber-100 text-amber-700">{pendingDsp} to accept</Chip>}
                      <Chip className={STATUS_META[ex.status]}>{ex.status}</Chip>
                    </div>
                  </div>
                  <div className="text-xs text-ink-500 mt-1 flex items-center gap-3 flex-wrap">
                    <span className="flex items-center gap-1"><MapPin size={12} />{ex.city}</span>
                    <span className="flex items-center gap-1"><Calendar size={12} />{formatDateRange(ex.startDate, ex.endDate)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-3 text-center">
                    <Mini label="Stock count" value={stockCount} />
                    <Mini label="Sales" value={inr(revenue)} />
                    <Mini label="Missing beads" value={missing} warn={missing > 0} />
                    <Mini label="Broken beads" value={broken} warn={broken > 0} />
                  </div>
                </button>
                {canOperateThis && (() => {
                  // POS is open ONLY while the exhibition is active. Planned
                  // exhibitions have no stock yet (Transfer Out is gated to
                  // active too) and closed exhibitions are wound down. The
                  // label tells the operator which state is blocking them
                  // and which super admin action will unblock.
                  const posLocked = ex.status !== 'active'
                  const lockReason = ex.status === 'planned'
                    ? 'POS locked (planned)'
                    : ex.status === 'closed'
                      ? 'POS locked (closed)'
                      : `POS locked (${ex.status})`
                  const lockHint = ex.status === 'planned'
                    ? 'Locked — ask super admin to activate the exhibition first.'
                    : 'Locked — ask super admin to re-open.'
                  return (
                    <button
                      onClick={() => openHere('pos')}
                      disabled={posLocked}
                      className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold py-2 px-3 transition disabled:bg-ink-200 disabled:text-ink-500 disabled:cursor-not-allowed"
                      title={posLocked ? lockHint : `Bill at ${ex.name}`}
                    >
                      <Receipt size={15} />
                      {posLocked ? lockReason : `Open POS${billsCount > 0 ? ` · ${billsCount} bills` : ''}`}
                    </button>
                  )
                })()}
              </div>
            )
          })}
        </div>
      )}

      {create && <CreateModal onClose={() => setCreate(false)} actor={user!.id} />}
    </div>
  )
}

function Mini({ label, value, warn }: { label: string; value: React.ReactNode; warn?: boolean }) {
  return (
    <div className="rounded-lg bg-ink-50 py-1.5">
      <div className={`text-sm font-bold tabular-nums ${warn ? 'text-amber-600' : 'text-ink-900'}`}>{value}</div>
      <div className="text-[10px] text-ink-400 leading-tight">{label}</div>
    </div>
  )
}

type DetailTab = 'stock' | 'dispatch' | 'reconcile' | 'products' | 'pos' | 'expenses' | 'roster'
const DETAIL_TABS = new Set<DetailTab>(['stock', 'dispatch', 'reconcile', 'products', 'pos', 'expenses', 'roster'])
// 'lifecycle' was the team-facing name for the same data — accept the old slug so
// any external link / browser-history entry that used it still resolves cleanly.
const TAB_ALIASES: Record<string, DetailTab> = { lifecycle: 'reconcile' }

// Full-page route: /exhibitions/:exId/:tab?
// Replaces the previous modal so accidental clicks outside CAN'T destroy a
// half-filled bill or photo upload — there is no backdrop, the browser back
// button works, and the URL is deep-linkable (the POS shortcut on the card
// jumps straight to /exhibitions/:id/pos).
export function ExhibitionDetailPage() {
  const navigate = useNavigate()
  const { exId = '', tab: urlTab } = useParams<{ exId: string; tab?: string }>()
  const db = useDb()
  const { user, can } = useAuth()
  const resolvedTab = urlTab ? (TAB_ALIASES[urlTab] ?? urlTab) : 'stock'
  const initialTab: DetailTab = DETAIL_TABS.has(resolvedTab as DetailTab) ? (resolvedTab as DetailTab) : 'stock'
  const [tab, setTabState] = useState<DetailTab>(initialTab)
  const setTab = (next: DetailTab) => { setTabState(next); navigate(`/exhibitions/${exId}/${next}`, { replace: true }) }
  const ex = db.exhibitions.find((e) => e.id === exId)
  const goBack = () => navigate('/exhibitions')
  if (!ex) {
    return (
      <div>
        <PageHeader title="Exhibition not found" actions={<button className="btn-ghost" onClick={goBack}><ArrowLeft size={15} /> Back to exhibitions</button>} />
      </div>
    )
  }
  const stock = exhibitionStock(db, exId)
  const products = exhibitionProducts(db, exId)
  const dispatches = db.dispatches.filter((d) => d.toExhibitionId === exId)
  const sales = db.sales.filter((s) => s.exhibitionId === exId)
  const openDisc = db.discrepancies.filter((d) => d.exhibitionId === exId && d.status === 'open')

  // Workspace tabs (Lifecycle / Products / POS) are restricted to:
  //   • users actually rostered on THIS exhibition (recommender / accountant / mala maker / helper / other roles), or
  //   • super admins / admins via `exhibition.manage`.
  // Keeps stock actions visible only to people who'd actually act on this exhibition.
  const isRostered = userExhibitions(db, user!.id).some((e) => e.id === exId)
  const canOperate = (can('exhibition.operate') && isRostered) || can('exhibition.manage')
  const isClosed = ex.status === 'closed'
  // POS / billing is open ONLY while the exhibition is active. Planned and
  // closed both block billing, but with different messaging so the operator
  // knows which super-admin action will unblock them.
  const posLocked = ex.status !== 'active'
  const posLockedLabel = ex.status === 'planned'
    ? 'POS locked — exhibition is planned'
    : ex.status === 'closed'
      ? 'POS locked — exhibition is closed'
      : `POS locked — exhibition is ${ex.status}`
  const posLockedHint = ex.status === 'planned'
    ? 'Ask super admin to activate before billing.'
    : 'Ask super admin to re-open before billing.'

  const [editOpen, setEditOpen] = useState(false)
  const tryClose = async () => {
    const r = await repo.closeExhibition(exId, user!.id)
    if (!r.ok) alert(r.error)
  }
  const tryReopen = async () => {
    const r = await repo.reopenExhibition(exId, user!.id)
    if (!r.ok) alert(r.error)
  }
  // Manual status transitions between planned ↔ active. Closing is its own gated
  // action with reconciliation checks; this pair handles the "go live" + "step
  // back" flow that was previously missing — a new exhibition was stuck at
  // 'planned' forever with no UI to mark it open for business.
  const tryActivate = async () => {
    try {
      await repo.updateExhibition(exId, { status: 'active' }, user!.id)
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not activate.')
    }
  }
  const tryMoveToPlanned = async () => {
    if (!confirm(`Move “${ex.name}” back to PLANNED? Stock transfers will be blocked until it's activated again.`)) return
    try {
      await repo.updateExhibition(exId, { status: 'planned' }, user!.id)
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not move to planned.')
    }
  }
  const tryDelete = async () => {
    if (!confirm(`Delete “${ex.name}”? This cannot be undone.`)) return
    const r = await repo.deleteExhibition(exId, user!.id)
    if (r.ok) goBack()
    else alert(r.error)
  }

  const showActions = can('exhibition.manage') || (can('reconciliation.manage'))

  return (
    <div>
      <PageHeader
        title={ex.name}
        subtitle={`${ex.venue ? `${ex.venue}, ` : ''}${ex.city} · ${formatDateRange(ex.startDate, ex.endDate)}`}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button className="btn-ghost" onClick={goBack}><ArrowLeft size={15} /> All exhibitions</button>
            {showActions && (
              <>
                {can('exhibition.manage') && <button className="btn-ghost" onClick={() => setEditOpen(true)}><Pencil size={15} /> Edit</button>}
                {can('exhibition.manage') && <button className="btn-ghost text-red-600" onClick={tryDelete}><Trash2 size={15} /> Delete</button>}
                {can('reconciliation.manage') && ex.status === 'planned' && <button className="btn-primary" onClick={tryActivate} title="Mark this exhibition as live — required before stock can be dispatched to it."><CheckCircle2 size={15} /> Activate</button>}
                {can('reconciliation.manage') && ex.status === 'active' && <button className="btn-ghost" onClick={tryMoveToPlanned} title="Move back to planned (e.g. event postponed). Blocks new dispatches until re-activated."><ArrowLeft size={15} /> Move to planned</button>}
                {can('reconciliation.manage') && !isClosed && <button className="btn-primary" onClick={tryClose}><Lock size={15} /> Close exhibition</button>}
                {can('reconciliation.manage') && isClosed && <button className="btn-primary" onClick={tryReopen}><CheckCircle2 size={15} /> Re-open exhibition</button>}
              </>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-3 mb-3 text-sm">
        <Chip className={STATUS_META[ex.status]}>{ex.status}</Chip>
        <span className="text-ink-500 flex items-center gap-1"><Calendar size={13} />{formatDate(ex.startDate)} – {formatDate(ex.endDate)}</span>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4 max-w-xl">
        <Mini label="On-site stock" value={stock.length + products.length} />
        <Mini label="Revenue" value={inr(netRevenue(sales))} />
        <Mini label="Open discrepancies" value={openDisc.length} warn={openDisc.length > 0} />
      </div>

      {/* POS lives OUTSIDE the tab strip — it's the most-used action for the on-site
          team and an accountant lands on the page expecting to bill, not to hunt for
          a tab. When the user is already in POS mode (URL .../pos) the CTA is hidden
          and the POS UI takes the full content area below; a back link returns to the
          tabbed overview. Visible only to people who can actually bill against this
          exhibition. */}
      {tab !== 'pos' && canOperate && (
        <button
          onClick={() => setTab('pos')}
          disabled={posLocked}
          className="w-full flex items-center justify-between gap-3 mb-4 rounded-2xl bg-gradient-to-r from-brand-600 to-brand-700 text-white px-5 py-4 hover:from-brand-700 hover:to-brand-800 transition disabled:from-ink-300 disabled:to-ink-400 disabled:cursor-not-allowed text-left shadow-lift"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="grid place-items-center bg-white/20 rounded-xl h-11 w-11 shrink-0"><Receipt size={22} /></div>
            <div className="min-w-0">
              <div className="font-semibold text-base leading-tight">{posLocked ? posLockedLabel : 'Open Point of Sale'}</div>
              <div className="text-xs text-white/80 mt-0.5">
                {posLocked ? posLockedHint : `Bill customers at ${ex.name} · ${sales.length} bill${sales.length === 1 ? '' : 's'} · ${inr(netRevenue(sales))} revenue`}
              </div>
            </div>
          </div>
          {!posLocked && <ChevronRight size={20} className="shrink-0" />}
        </button>
      )}

      {tab === 'pos' && (
        <div className="mb-3">
          <button onClick={() => setTab('stock')} className="btn-ghost text-sm"><ArrowLeft size={14} /> Back to exhibition overview</button>
        </div>
      )}

      {tab !== 'pos' && (
        <Tabs
          tabs={[
            { id: 'stock', label: 'On-site stock', count: stock.length + products.length },
            { id: 'dispatch', label: 'Dispatches', count: dispatches.length },
            // Reconciliation = the per-item lifecycle view (on-site/sold/returned/in-product/split/missing/broken/converted)
            // PLUS the balance message and the team's "Report broken / missing" action. Anyone with detail access can
            // VIEW it; the report button inside is gated separately.
            { id: 'reconcile', label: 'Reconciliation' },
            ...(canOperate ? [
              { id: 'products', label: 'Products' },
            ] as { id: DetailTab; label: string; count?: number }[] : []),
            // Expenses visible to anyone with detail access; the Add / Edit / Delete actions
            // inside are gated to rostered team members and admins.
            { id: 'expenses', label: 'Expenses' },
            { id: 'roster', label: 'Team' },
          ]}
          active={tab}
          onChange={(id) => setTab(id as DetailTab)}
        />
      )}

      {tab === 'stock' && (
        <>
          <p className="text-xs text-ink-400 mb-3">Stock is assigned from the <strong>Mumbai Main Store</strong> and appears here once the recommender accepts the dispatch.</p>
          {stock.length === 0 && products.length === 0 ? <p className="text-sm text-ink-500">No accepted stock on-site yet. Dispatched inventory must be physically accepted by the recommender before it appears here.</p> : (
            <div className="space-y-3">
              {products.length > 0 && (
                <div>
                  <div className="label">Ready products ({products.length})</div>
                  <div className="grid sm:grid-cols-2 gap-1.5">
                    {products.map((c) => (
                      <div key={c.id} className="flex items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 text-sm">
                        <code className="font-medium">{c.barcode ?? c.code}</code>
                        <span className="text-ink-500 truncate">{c.title}</span>
                        <span className="ml-auto tabular-nums">{inr(combinationPrice(db, c))}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {stock.length > 0 && (
                <div>
                  <div className="label">Individual beads ({stock.length})</div>
                  <div className="grid sm:grid-cols-2 gap-1.5">
                    {stock.map((b) => (
                      <div key={b.id} className="flex items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 text-sm">
                        <code className="font-medium">{b.barcode}</code>
                        <span className="text-ink-500">{b.mukhi}M</span>
                        <span className="ml-auto tabular-nums">{inr(b.price)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'dispatch' && (
        <div className="space-y-2">
          {dispatches.length === 0 && <p className="text-sm text-ink-500">No dispatches to this exhibition.</p>}
          {dispatches.map((d) => (
            <DispatchRow key={d.id} dispatch={d} actor={user!.id} canAccept={can('exhibition.accept')} />
          ))}
        </div>
      )}

      {tab === 'reconcile' && <ReceivedInventory ex={ex} />}
      {tab === 'products' && canOperate && <ExhibitionProducts ex={ex} />}
      {tab === 'pos' && canOperate && <ExhibitionPOS ex={ex} />}
      {tab === 'expenses' && <ExpensesTab ex={ex} actor={user!.id} canEnter={canOperate} isAdmin={can('exhibition.manage')} />}

      {tab === 'roster' && <RosterTab ex={ex} actor={user!.id} canManage={can('exhibition.manage')} />}

      {editOpen && <EditModal ex={ex} actor={user!.id} onClose={() => setEditOpen(false)} />}
    </div>
  )
}

// Edit an exhibition's details + team (passwords are managed in the Team tab).
function EditModal({ ex, actor, onClose }: { ex: Exhibition; actor: string; onClose: () => void }) {
  const db = useDb()
  // Match the same predicate used everywhere else (Reports / POS / store team)
  // so users with `additionalRoles` (e.g. founder w/ recommender) show up here too.
  const recs = db.users.filter((u) => u.active && userHasRole(u, 'recommender'))
  const accs = db.users.filter((u) => u.active && userHasRole(u, 'accountant'))
  const makers = db.users.filter((u) => u.active && userHasRole(u, 'mala_maker'))
  const everyone = db.users.filter((u) => u.active)
  // Helpers list is strictly NON-team — anyone whose primary role isn't
  // recommender / accountant / mala_maker (and who doesn't carry it as an
  // additional role). Keeps the picker focused on warehouse / inspection /
  // support / store team / admin staff who might pitch in at the expo.
  const helperCandidates = everyone.filter((u) =>
    !userHasRole(u, 'recommender') && !userHasRole(u, 'accountant') && !userHasRole(u, 'mala_maker'),
  )

  const [name, setName] = useState(ex.name)
  const [city, setCity] = useState(ex.city)
  const [venue, setVenue] = useState(ex.venue ?? '')
  const [startDate, setStartDate] = useState(ex.startDate.slice(0, 10))
  const [endDate, setEndDate] = useState(ex.endDate.slice(0, 10))
  const [recIds, setRecIds] = useState<ID[]>(ex.recommenderUserIds)
  const [accIds, setAccIds] = useState<ID[]>(ex.accountantUserIds)
  const [makerIds, setMakerIds] = useState<ID[]>(ex.malaMakerUserIds)
  const [helperIds, setHelperIds] = useState<ID[]>(ex.helperUserIds)

  const submit = async () => {
    try {
      await repo.updateExhibition(ex.id, {
        name, city, venue, startDate: new Date(startDate).toISOString(), endDate: new Date(endDate).toISOString(),
        recommenderUserIds: recIds, accountantUserIds: accIds, malaMakerUserIds: makerIds, helperUserIds: helperIds,
      }, actor)
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to update exhibition.')
    }
  }

  return (
    <Modal open onClose={onClose} wide title={`Edit — ${ex.name}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!name || !city} onClick={submit}>Save changes</button>
    </>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="City"><input className="input" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        <Field label="Venue"><input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Start"><input type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
          <Field label="End"><input type="date" className="input" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
        </div>
      </div>
      <div className="label mt-2">Team — assign one or many per role</div>
      <Field label="Recommenders"><UserMultiSelect users={recs} selected={recIds} onChange={setRecIds} /></Field>
      <Field label="Accountants"><UserMultiSelect users={accs} selected={accIds} onChange={setAccIds} /></Field>
      <Field label="Mala Makers"><UserMultiSelect users={makers} selected={makerIds} onChange={setMakerIds} /></Field>
      <Field label="Helpers"><UserMultiSelect users={helperCandidates} selected={helperIds} onChange={setHelperIds} /></Field>
      <p className="text-[11px] text-ink-400 mt-1">Per-recommender secret passwords are managed in the <strong>Team</strong> tab.</p>
    </Modal>
  )
}

// Reconciliation — match what was transferred OUT to the exhibition against Sold /
// Returned / On-site / Missing / Broken / In product, so nothing goes unaccounted.
export const RECON_META: Record<ReconStatus, [string, string]> = {
  sold: ['Sold', 'bg-ink-200 text-ink-700'],
  returned: ['Returned', 'bg-emerald-100 text-emerald-700'],
  on_site: ['On-site', 'bg-sky-100 text-sky-700'],
  missing: ['Missing', 'bg-red-100 text-red-700'],
  broken: ['Broken', 'bg-orange-100 text-orange-700'],
  in_product: ['In product', 'bg-violet-100 text-violet-700'],
  split: ['Split', 'bg-fuchsia-100 text-fuchsia-700'],
  unaccounted: ['Unaccounted', 'bg-red-100 text-red-700'],
}
// Note: the previous `ReconcileTab` + `ReconRow` were a duplicate of `ReceivedInventory`
// from `./Exhibition` — both rendered `exhibitionReconciliation()` with the same buckets
// and same nested rows. Merged into a single Reconciliation tab driven by
// `ReceivedInventory`, which adds clickable filter tiles + the team's "Report broken /
// missing" action on top of the same data. `RECON_META` stays exported because the
// shared `LifecycleRow` over in Exhibition.tsx still consumes it.

// ============================================================================
// Expenses tab — track every category of spend for an exhibition.
//
// Categories (locked list, supplied by the client): Online Marketing, Offline
// Marketing, Pandit's Dakshina, Decoration, Travelling, Food, Miscellaneous.
// Entry surface follows the "always-open form" convention used elsewhere
// (Customers master, POS) — no modal/popup gate.
//
// Permissions:
//   • View   — anyone with detail-page access
//   • Add    — exhibition.operate (rostered team) OR exhibition.manage (admin)
//   • Edit / Delete — entry owner OR exhibition.manage (admin)
// ============================================================================
const EXPENSE_CATEGORIES: { id: ExhibitionExpenseCategory; label: string; emoji: string }[] = [
  { id: 'online_marketing', label: 'Online Marketing', emoji: '🌐' },
  { id: 'offline_marketing', label: 'Offline Marketing', emoji: '📰' },
  { id: 'pandit_dakshina', label: "Pandit's Dakshina", emoji: '🪔' },
  { id: 'decoration', label: 'Decoration', emoji: '🎨' },
  { id: 'travelling', label: 'Travelling', emoji: '✈️' },
  { id: 'hotel_stay', label: 'Hotel Stay', emoji: '🏨' },
  { id: 'food', label: 'Food', emoji: '🍽️' },
  { id: 'miscellaneous', label: 'Miscellaneous', emoji: '📌' },
]
const CATEGORY_META = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.id, c])) as Record<ExhibitionExpenseCategory, { id: ExhibitionExpenseCategory; label: string; emoji: string }>

function ExpensesTab({ ex, actor, canEnter, isAdmin }: { ex: Exhibition; actor: ID; canEnter: boolean; isAdmin: boolean }) {
  const db = useDb()
  const entries = selectExpenses(db, ex.id)
  const totals = exhibitionExpenseTotals(db, ex.id)
  const [editing, setEditing] = useState<ExhibitionExpense | null>(null)

  return (
    <div className="space-y-4">
      {/* Per-category tiles + grand total — at-a-glance breakdown */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {EXPENSE_CATEGORIES.map((c) => (
          <div key={c.id} className="rounded-xl bg-ink-50 p-2.5">
            <div className="text-[11px] text-ink-500 truncate" title={c.label}>{c.emoji} {c.label}</div>
            <div className="text-base font-bold tabular-nums text-ink-900 mt-0.5">{inr(totals.byCategory[c.id] ?? 0)}</div>
          </div>
        ))}
        <div className="rounded-xl bg-brand-50 border border-brand-200 p-2.5">
          <div className="text-[11px] text-brand-700">Total spend</div>
          <div className="text-base font-bold tabular-nums text-brand-800 mt-0.5">{inr(totals.total)}</div>
          <div className="text-[10px] text-brand-700 mt-0.5">{totals.count} entr{totals.count === 1 ? 'y' : 'ies'}</div>
        </div>
      </div>

      {canEnter && <AddExpenseForm ex={ex} actor={actor} />}

      {/* Entries — most recent first; edit/delete per ownership */}
      {entries.length === 0 ? (
        <Card className="p-6 text-center text-sm text-ink-500">No expenses recorded yet for {ex.name}.</Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-ink-100">
            {entries.map((e) => {
              const cat = CATEGORY_META[e.category]
              const canMutate = isAdmin || e.enteredByUserId === actor
              return (
                <div key={e.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="text-xl shrink-0 leading-none mt-0.5">{cat.emoji}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-ink-900 tabular-nums">{inr(e.amount)}</span>
                      <Chip className="bg-ink-100 text-ink-600">{cat.label}</Chip>
                      {e.updatedAt && <Chip className="bg-amber-50 text-amber-700">edited</Chip>}
                    </div>
                    {e.comment ? (
                      <div className="text-sm text-ink-700 mt-1">{e.comment}</div>
                    ) : (
                      <div className="text-xs text-ink-400 mt-1 italic">No comment</div>
                    )}
                    <div className="text-[11px] text-ink-500 mt-1">
                      {userName(db, e.enteredByUserId)} · {formatDate(e.createdAt)}
                      {e.updatedAt && <> · updated by {userName(db, e.updatedByUserId)} {formatDate(e.updatedAt)}</>}
                    </div>
                  </div>
                  {canMutate && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => setEditing(e)} className="btn-ghost text-xs px-2 py-1"><Pencil size={11} /> Edit</button>
                      <button
                        onClick={async () => {
                          if (!confirm(`Delete this ${cat.label.toLowerCase()} expense of ${inr(e.amount)}?`)) return
                          const r = await repo.deleteExhibitionExpense(e.id, actor)
                          if (!r.ok) alert(r.error)
                        }}
                        className="btn-ghost text-xs px-2 py-1 text-red-600"
                      ><Trash2 size={11} /> Delete</button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {editing && <EditExpenseModal expense={editing} actor={actor} onClose={() => setEditing(null)} />}
    </div>
  )
}

// Always-open add form. Category default = Online Marketing (most common at the
// start of an exhibition). Submit clears the form so the team can rip through
// multiple entries in one go.
function AddExpenseForm({ ex, actor }: { ex: Exhibition; actor: ID }) {
  const [category, setCategory] = useState<ExhibitionExpenseCategory>('online_marketing')
  const [amount, setAmount] = useState<string>('')
  const [comment, setComment] = useState('')
  const [err, setErr] = useState('')

  const submit = async () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt <= 0) { setErr('Enter an amount greater than zero.'); return }
    const r = await repo.addExhibitionExpense({ exhibitionId: ex.id, category, amount: amt, comment }, actor)
    if ('error' in r) { setErr(r.error ?? 'Could not add expense.'); return }
    setAmount(''); setComment(''); setErr('')
  }
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 mb-3">
        <div className="grid place-items-center bg-brand-100 text-brand-700 rounded-lg h-9 w-9 shrink-0">+</div>
        <div>
          <div className="font-semibold text-ink-900 text-sm leading-tight">Add expense</div>
          <div className="text-[11px] text-ink-500 leading-tight mt-0.5">Comment is optional — useful for context like "Meta Ads", "Flight ticket Dr. Tanay Seetha".</div>
        </div>
      </div>
      <div className="grid sm:grid-cols-12 gap-2">
        <div className="sm:col-span-3">
          <Field label="Category">
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value as ExhibitionExpenseCategory)}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>)}
            </select>
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Amount (₹)">
            <input type="number" min={1} className="input" value={amount} onChange={(e) => { setAmount(e.target.value); setErr('') }} placeholder="0" />
          </Field>
        </div>
        <div className="sm:col-span-5">
          <Field label="Comment (optional)">
            <input className="input" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="e.g. Meta Ads · Lookalike 25-45 · Pune" />
          </Field>
        </div>
        <div className="sm:col-span-2 flex items-end">
          <button className="btn-primary w-full" disabled={!amount || Number(amount) <= 0} onClick={submit}>Add</button>
        </div>
      </div>
      {err && <div className="text-xs text-red-600 mt-2">{err}</div>}
    </Card>
  )
}

function EditExpenseModal({ expense, actor, onClose }: { expense: ExhibitionExpense; actor: ID; onClose: () => void }) {
  const [category, setCategory] = useState<ExhibitionExpenseCategory>(expense.category)
  const [amount, setAmount] = useState(String(expense.amount))
  const [comment, setComment] = useState(expense.comment ?? '')
  const [err, setErr] = useState('')
  const submit = async () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt <= 0) { setErr('Enter an amount greater than zero.'); return }
    const r = await repo.updateExhibitionExpense(expense.id, { category, amount: amt, comment }, actor)
    if (!r.ok) { setErr(r.error ?? 'Could not save'); return }
    onClose()
  }
  return (
    <Modal open onClose={onClose} title="Edit expense" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" onClick={submit}>Save changes</button>
    </>}>
      <Field label="Category">
        <select className="input" value={category} onChange={(e) => setCategory(e.target.value as ExhibitionExpenseCategory)}>
          {EXPENSE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>)}
        </select>
      </Field>
      <Field label="Amount (₹)">
        <input type="number" min={1} className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="Comment (optional)">
        <input className="input" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      {err && <div className="text-xs text-red-600 mt-1">{err}</div>}
    </Modal>
  )
}

function RosterTab({ ex, actor, canManage }: { ex: Exhibition; actor: ID; canManage: boolean }) {
  return (
    <div className="space-y-4">
      <RosterGroup label="Recommenders" ids={ex.recommenderUserIds} renderExtra={(uid) => <RecommenderCode ex={ex} userId={uid} actor={actor} canManage={canManage} />} />
      <RosterGroup label="Accountants" ids={ex.accountantUserIds} />
      <RosterGroup label="Mala Makers" ids={ex.malaMakerUserIds} />
      <RosterGroup label="Helpers" ids={ex.helperUserIds} />
      {ex.otherRoles?.map((r) => <RosterGroup key={r.role} label={r.role} ids={r.userIds} />)}
    </div>
  )
}

function RosterGroup({ label, ids, renderExtra }: { label: string; ids: ID[]; renderExtra?: (id: ID) => React.ReactNode }) {
  const db = useDb()
  return (
    <div>
      <div className="label">{label} ({ids.length})</div>
      {ids.length === 0 ? <p className="text-xs text-ink-400">None assigned.</p> : (
        <div className="space-y-1.5">
          {ids.map((id) => {
            const u = db.users.find((x) => x.id === id)
            return (
              <div key={id} className="flex items-center gap-2.5 rounded-xl border border-ink-100 px-3 py-2">
                <Avatar user={u} size={32} />
                <div className="text-sm font-medium text-ink-800">{u?.name ?? 'Unknown'}</div>
                {renderExtra && <div className="ml-auto">{renderExtra(id)}</div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Per-recommender secret password for this exhibition — super admin sets/updates it.
// Thin wrapper around the shared RecommenderCodeChip that hits the exhibition endpoint.
function RecommenderCode({ ex, userId, actor, canManage }: { ex: Exhibition; userId: ID; actor: ID; canManage: boolean }) {
  const hasCode = (ex.recommenderCodes ?? []).some((c) => c.userId === userId)
  return (
    <RecommenderCodeChip
      hasCode={hasCode}
      canManage={canManage}
      onSave={async (code) => { await repo.setRecommenderCode(ex.id, userId, code, actor) }}
    />
  )
}

// A dispatch row in the Dispatches tab — collapsible. Pending dispatches default OPEN
// (so the recommender immediately sees the scan inward); accepted/closed default CLOSED
// — tap to expand and see the items + their status.
function DispatchRow({ dispatch: d, actor, canAccept }: { dispatch: Dispatch; actor: ID; canAccept: boolean }) {
  const db = useDb()
  const isPending = d.status === 'dispatched'
  const [open, setOpen] = useState(isPending)
  const chip = d.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' : d.status === 'dispatched' ? 'bg-amber-100 text-amber-700' : 'bg-ink-100 text-ink-600'

  return (
    <div className="rounded-xl border border-ink-100">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-2 p-3 text-left hover:bg-ink-50 rounded-xl">
        <ChevronRight size={15} className={`text-ink-400 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
        <code className="font-semibold">{d.code}</code>
        <Chip className={chip}>{d.status.replace('_', ' ')}</Chip>
        <div className="ml-auto text-xs text-ink-500 text-right">{d.items.length} item{d.items.length !== 1 ? 's' : ''} · {userName(db, d.dispatchedByUserId)}</div>
      </button>
      {open && (
        <div className="px-3 pb-3 border-t border-ink-100">
          {isPending && canAccept ? (
            <AcceptInline dispatchId={d.id} actor={actor} />
          ) : (
            <DispatchItems dispatch={d} />
          )}
        </div>
      )}
    </div>
  )
}

const ITEM_STATUS_META: Record<string, [string, string]> = {
  on_site: ['On-site', 'bg-sky-100 text-sky-700'],
  sold: ['Sold', 'bg-ink-200 text-ink-700'],
  returned: ['Returned', 'bg-emerald-100 text-emerald-700'],
  missing: ['Missing', 'bg-red-100 text-red-700'],
  broken: ['Broken', 'bg-orange-100 text-orange-700'],
  recalled: ['Recalled', 'bg-ink-200 text-ink-700'],
  not_received: ['Not received', 'bg-red-100 text-red-700'],
  accepted: ['Accepted', 'bg-emerald-100 text-emerald-700'],
  pending: ['Pending', 'bg-amber-100 text-amber-700'],
}

// Read-only list of items in a dispatch with each item's CURRENT status — matches the
// reconciliation view so the two stay consistent. After acceptance, a bead's status
// reflects what actually happened to it (sold / missing / on-site / returned / broken).
function DispatchItems({ dispatch: d }: { dispatch: Dispatch }) {
  const db = useDb()
  const ex = db.exhibitions.find((e) => e.id === d.toExhibitionId)
  const mumbai = db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')
  const info = (it: { kind: string; id: ID }) => {
    if (it.kind === 'bead') {
      const b = db.beads.find((x) => x.id === it.id)
      return { tag: b?.barcode ?? it.id, sub: `${b?.mukhi}M${b?.sizeTier ? ` · ${b.sizeTier}` : ''}`, state: b?.state, locId: b?.locationId }
    }
    const c = db.combinations.find((x) => x.id === it.id)
    return { tag: c?.barcode ?? c?.code ?? it.id, sub: c?.title ?? 'product', state: c?.state, locId: c?.locationId }
  }
  const statusFor = (it: { recalled?: boolean; accepted?: boolean }, e: { state?: string; locId?: ID }) => {
    if (it.recalled) return 'recalled'
    if (it.accepted === false) return 'not_received'
    if (it.accepted === true) {
      if (e.state === 'sold') return 'sold'
      if (e.state === 'missing') return 'missing'
      if (e.state === 'broken') return 'broken'
      if (e.locId === ex?.locationId) return 'on_site'
      if (e.locId === mumbai?.id) return 'returned'
      return 'accepted'
    }
    return 'pending'
  }
  return (
    <div className="mt-2 space-y-1">
      {d.items.map((it) => {
        const l = info(it)
        const status = statusFor(it, l)
        const meta = ITEM_STATUS_META[status]
        return (
          <div key={`${it.kind}:${it.id}`} className="flex items-center gap-2 text-sm">
            <code className="text-xs">{l.tag}</code>
            <span className="text-ink-500 truncate">{l.sub}</span>
            <Chip className={`ml-auto ${meta[1]}`}>{meta[0]}</Chip>
          </div>
        )
      })}
    </div>
  )
}

// Inward: the team SCANS each incoming product; the system matches it against what the
// Mumbai store dispatched. Unscanned items are treated as not-received (stay in Mumbai).
// The recommender then accepts the dispatch with their secret code.
function AcceptInline({ dispatchId, actor }: { dispatchId: ID; actor: string }) {
  const db = useDb()
  const dsp = db.dispatches.find((d) => d.id === dispatchId)!
  const [matched, setMatched] = useState<Record<string, boolean>>({})
  const [scan, setScan] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')

  const info = (it: { kind: string; id: ID }) => {
    if (it.kind === 'bead') { const b = db.beads.find((x) => x.id === it.id); return { tag: b?.barcode ?? it.id, sub: `${b?.mukhi}M`, barcode: b?.barcode ?? '' } }
    const c = db.combinations.find((x) => x.id === it.id); return { tag: c?.barcode ?? c?.code ?? it.id, sub: c?.title ?? 'product', barcode: c?.barcode ?? c?.code ?? '' }
  }

  const liveItems = dsp.items.filter((it) => !it.recalled)
  const scanItem = () => {
    if (!scan.trim()) return
    // Accept exact barcode (scanner output), partial barcode, mukhi, grade, or product title/type.
    const item = liveItems.find((it) => {
      if (it.kind === 'bead') {
        const b = db.beads.find((x) => x.id === it.id)
        return !!b && beadMatches(db, b, scan)
      }
      const c = db.combinations.find((x) => x.id === it.id)
      return !!c && comboMatches(db, c, scan)
    })
    if (!item) { setErr(`“${scan}” isn't part of this dispatch.`); return }
    if (matched[item.id]) { setErr('Already scanned.'); setScan(''); return }
    setMatched((m) => ({ ...m, [item.id]: true })); setScan(''); setErr('')
  }
  const matchedCount = liveItems.filter((it) => matched[it.id]).length
  const allMatched = liveItems.length > 0 && matchedCount === liveItems.length

  const submit = async () => {
    const r = await repo.acceptDispatch(dispatchId, liveItems.map((it) => ({ kind: it.kind, id: it.id, accepted: !!matched[it.id] })), code, actor)
    if (!r.ok) setErr(r.error ?? 'Failed')
  }

  return (
    <div className="mt-2 border-t border-ink-100 pt-2">
      <div className="text-xs font-semibold text-ink-600 mb-1.5 flex items-center gap-1"><ScanLine size={13} /> Inward — scan each item to match it against the Mumbai dispatch</div>
      <div className="flex gap-2 mb-2">
        <div className="relative flex-1">
          <ScanLine size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input className="input pl-8 text-sm" placeholder="Scan / type a barcode + Enter…" value={scan} onChange={(e) => { setScan(e.target.value); setErr('') }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); scanItem() } }} />
        </div>
        <Chip className={allMatched ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}>{matchedCount}/{liveItems.length} matched</Chip>
      </div>
      <div className="space-y-1">
        {dsp.items.map((it) => {
          const l = info(it)
          if (it.recalled) {
            return (
              <div key={it.id} className="w-full flex items-center gap-2 text-sm rounded-lg px-1 py-0.5 opacity-70">
                <code>{l.tag}</code><span className="text-ink-400 truncate line-through">{l.sub}</span>
                <span className="ml-auto text-[11px] text-ink-500 shrink-0">recalled to Mumbai</span>
              </div>
            )
          }
          const ok = !!matched[it.id]
          return (
            <button key={it.id} onClick={() => setMatched((m) => ({ ...m, [it.id]: !m[it.id] }))} className="w-full flex items-center gap-2 text-sm text-left rounded-lg px-1 py-0.5 hover:bg-ink-50">
              <code>{l.tag}</code><span className="text-ink-500 truncate">{l.sub}</span>
              {ok ? <span className="ml-auto flex items-center gap-1 text-emerald-600 text-xs shrink-0"><CheckCircle2 size={14} /> matched</span> : <span className="ml-auto text-xs text-amber-600 shrink-0">awaiting scan</span>}
            </button>
          )
        })}
      </div>
      <div className="flex items-center gap-2 mt-2">
        <input type="password" className="input text-sm w-44" placeholder="recommender secret code" value={code} onChange={(e) => { setCode(e.target.value); setErr('') }} />
        <button className="btn-primary text-sm" disabled={!code} onClick={submit}><Lock size={13} /> Accept dispatch</button>
      </div>
      {err && <div className="text-xs text-red-600 mt-1">{err}</div>}
      <p className="text-[11px] text-ink-400 mt-1">Scan to match; tap a row to toggle manually if a scan won't read. Unmatched items stay in the Mumbai Main Store. Requires the recommender's secret password.</p>
    </div>
  )
}

function CreateModal({ onClose, actor }: { onClose: () => void; actor: string }) {
  const db = useDb()
  const { can } = useAuth()
  const canSetCodes = can('exhibition.manage')
  // Match the same predicate used everywhere else (Reports / POS / store team)
  // so users with `additionalRoles` (e.g. founder w/ recommender) show up here too.
  const recs = db.users.filter((u) => u.active && userHasRole(u, 'recommender'))
  const accs = db.users.filter((u) => u.active && userHasRole(u, 'accountant'))
  const makers = db.users.filter((u) => u.active && userHasRole(u, 'mala_maker'))
  const everyone = db.users.filter((u) => u.active)
  // Helpers list is strictly NON-team — anyone whose primary role isn't
  // recommender / accountant / mala_maker (and who doesn't carry it as an
  // additional role). Keeps the picker focused on warehouse / inspection /
  // support / store team / admin staff who might pitch in at the expo.
  const helperCandidates = everyone.filter((u) =>
    !userHasRole(u, 'recommender') && !userHasRole(u, 'accountant') && !userHasRole(u, 'mala_maker'),
  )

  const [name, setName] = useState('')
  const [city, setCity] = useState('')
  const [venue, setVenue] = useState('')
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10))
  const [endDate, setEndDate] = useState(new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10))
  const [recIds, setRecIds] = useState<ID[]>([])
  const [accIds, setAccIds] = useState<ID[]>([])
  const [makerIds, setMakerIds] = useState<ID[]>([])
  const [helperIds, setHelperIds] = useState<ID[]>([])
  const [otherRoles, setOtherRoles] = useState<{ role: string; userIds: ID[] }[]>([])
  const [otherRoleName, setOtherRoleName] = useState('')
  const [codes, setCodes] = useState<Record<ID, string>>({})

  const addOtherRole = () => {
    const r = otherRoleName.trim()
    if (!r || otherRoles.some((x) => x.role.toLowerCase() === r.toLowerCase())) return
    setOtherRoles((s) => [...s, { role: r, userIds: [] }])
    setOtherRoleName('')
  }
  const setOtherRoleUsers = (idx: number, ids: ID[]) => setOtherRoles((s) => s.map((r, i) => (i === idx ? { ...r, userIds: ids } : r)))

  const submit = async () => {
    try {
      const loc = await repo.createLocation({ code: `EXH-${city.slice(0, 3).toUpperCase()}`, name: `${name} — Store`, type: 'exhibition', city, custodianUserId: recIds[0], active: true }, actor)
      const recommenderCodes = recIds.filter((id) => codes[id]?.trim()).map((id) => ({ userId: id, code: codes[id].trim() }))
      await repo.createExhibition({
        name, city, venue, startDate: new Date(startDate).toISOString(), endDate: new Date(endDate).toISOString(), locationId: loc.id,
        recommenderUserIds: recIds, accountantUserIds: accIds, malaMakerUserIds: makerIds, helperUserIds: helperIds,
        otherRoles: otherRoles.filter((r) => r.userIds.length > 0),
        recommenderCodes, status: 'planned',
      }, actor)
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not create exhibition.')
      return
    }
  }

  return (
    <Modal open onClose={onClose} wide title="New exhibition" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!name || !city} onClick={submit}>Create exhibition</button>
    </>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Pune Spiritual Expo" /></Field>
        <Field label="City"><input className="input" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        <Field label="Venue"><input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Start"><input type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
          <Field label="End"><input type="date" className="input" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
        </div>
      </div>

      <div className="label mt-2">Team — assign one or many per role</div>
      <Field label="Recommenders"><UserMultiSelect users={recs} selected={recIds} onChange={setRecIds} /></Field>

      {/* Per-recommender secret password (super admin) */}
      {canSetCodes && recIds.length > 0 && (
        <div className="rounded-xl bg-ink-50 px-3 py-2.5 mb-2">
          <div className="text-xs font-semibold text-ink-600 mb-1.5 flex items-center gap-1"><KeyRound size={12} /> Secret password per recommender (shared with them; gates stock acceptance &amp; bill edits/returns)</div>
          <div className="space-y-1.5">
            {recIds.map((id) => (
              <div key={id} className="flex items-center gap-2">
                <span className="text-sm text-ink-700 w-40 truncate">{userName(db, id)}</span>
                <input className="input text-sm" placeholder="set a secret code" value={codes[id] ?? ''} onChange={(e) => setCodes((c) => ({ ...c, [id]: e.target.value }))} />
              </div>
            ))}
          </div>
        </div>
      )}

      <Field label="Accountants"><UserMultiSelect users={accs} selected={accIds} onChange={setAccIds} /></Field>
      <Field label="Mala Makers"><UserMultiSelect users={makers} selected={makerIds} onChange={setMakerIds} /></Field>
      <Field label="Helpers"><UserMultiSelect users={helperCandidates} selected={helperIds} onChange={setHelperIds} /></Field>

      <div className="label mt-2">Other roles</div>
      {otherRoles.map((r, i) => (
        <Field key={r.role} label={r.role}><UserMultiSelect users={everyone} selected={r.userIds} onChange={(ids) => setOtherRoleUsers(i, ids)} /></Field>
      ))}
      <div className="flex gap-2">
        <input className="input" placeholder="Add a role (e.g. Cashier, Security)" value={otherRoleName} onChange={(e) => setOtherRoleName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOtherRole() } }} />
        <button className="btn-ghost shrink-0" onClick={addOtherRole}><Plus size={15} /> Add role</button>
      </div>
    </Modal>
  )
}
