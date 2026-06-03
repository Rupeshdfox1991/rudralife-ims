// ============================================================================
// Retail-store workspace — mirrors the Exhibition workspace for permanent
// outposts (Delhi today; Bangalore, Chennai, … later). Three tabs per store:
// Stock (on-site sellable inventory), Inward (scan-driven dispatch acceptance
// gated by the store recommender's secret code), and POS (locked to that
// store's stock so the recommender + accountant only sell what's actually
// on hand).
//
// Mumbai is intentionally excluded as a "store" here — it's the SOURCE for
// every dispatch, has its own /inventory + /transfer-out pages, and shouldn't
// surface in the per-store list.
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Boxes, ScanLine, Tent, Search, Receipt, Plus, Trash2, Store as StoreIcon, ArrowDownToLine, Check, X, ShieldCheck, AlertTriangle, Users as UsersIcon, Pencil, Combine, Unlink, Replace } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, EmptyState, Tabs, Field, Modal } from '@/components/ui'
import { ReportDiscrepancyModal } from '@/components/ReportDiscrepancyModal'
import { EditStoreTeamModal } from '@/components/EditStoreTeamModal'
import { RecommenderCodeChip } from '@/components/RecommenderCodeChip'
import { Avatar } from '@/components/ui'
import { inr, formatDate, formatDateTime } from '@/lib/format'
import { livePrice, combinationPrice, userName, locationName, customerName, userStores, storeStock, verifyStoreCode, pendingStoreDispatches, billPaymentStatus, BILL_PAYMENT_STATUS_META, standaloneProducts } from '@/lib/selectors'
import { productPrefix, buildProductBarcode } from '@/lib/barcode'
import { ConvertGradeModal, CONVERTIBLE_STATES } from '@/components/ConvertGrade'
import { FindOpenBillButton } from '@/components/FindOpenBill'
import { beadMatches, comboMatches, findBeadByScan } from '@/lib/search'
import { CustomerLookup } from '@/components/CustomerLookup'
import { ChannelTag, CartLineRow, EditBillModal, Row } from './POS'
import type { Bead, Combination, Dispatch, EntityKind, ID, Location as LocationType, PaymentMode, Sale, SaleLine, SKU } from '@/lib/types'

// Shared cart-line shape (mirrors POS / ExhibitionPOS local types).
interface CartLine { refKind: EntityKind | 'sku'; refId: ID; title: string; mukhi?: number; qty: number; unitPrice: number; discount: number; discountMode: 'inr' | 'pct'; discountPct: number }
interface PayRow { mode: PaymentMode; amount: number; chequeNo?: string; chequeDate?: string }

// ----------------------------------------------------------------------------
// Stores list — every retail store the viewer can act on (recommender /
// accountant rostered) + every store visible to admin / founder regardless.
// ----------------------------------------------------------------------------
export default function StoresIndex() {
  const db = useDb()
  const { user, can } = useAuth()
  // Adding a new permanent outpost is a super-admin operation — same gate as
  // batch delete / vendor management. Admins can manage stores, founders can
  // create them. (`exhibition.manage` is the inclusive admin+founder gate; we
  // also let `users.manage` through since that's the org-admin perm.)
  const canCreate = can('exhibition.manage') || can('users.manage')
  const [openCreate, setOpenCreate] = useState(false)

  const stores = useMemo(() => {
    if (can('store.accept') && can('exhibition.manage')) {
      // Admins / founders see every retail store except the source (Mumbai).
      return db.locations.filter((l) => l.type === 'retail_store' && l.id !== 'loc_mum' && l.active)
    }
    return userStores(db, user!.id)
  }, [db, user, can])

  return (
    <div>
      <PageHeader
        title="Stores"
        subtitle="Permanent retail outposts — inward acceptance, on-hand stock, and store POS for each location."
        actions={canCreate ? <button className="btn-primary" onClick={() => setOpenCreate(true)}><Plus size={15} /> New store</button> : undefined}
      />
      {stores.length === 0 ? (
        <Card><EmptyState icon={<StoreIcon size={22} />} title="No stores assigned" hint={canCreate ? 'Click "New store" to add your first retail outpost.' : 'Ask your super admin to add you to a store\'s recommender or accountant roster.'} /></Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {stores.map((s) => <StoreCard key={s.id} store={s} />)}
        </div>
      )}
      {openCreate && <NewStoreModal actor={user!.id} onClose={() => setOpenCreate(false)} />}
    </div>
  )
}

// ----------------------------------------------------------------------------
// New store modal — captures the minimum to spin up a retail outpost. Roster
// + per-recommender PINs are managed afterwards on /stores/:id/team so the
// founder isn't forced to pick a team at creation time. The new store appears
// immediately in the Stores list + is eligible as a Transfer Out destination.
// ----------------------------------------------------------------------------
function NewStoreModal({ actor, onClose }: { actor: string; onClose: () => void }) {
  const db = useDb()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [city, setCity] = useState('')
  const [custodianUserId, setCustodianUserId] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Custodian candidates — anyone active who could plausibly run a store.
  // Includes store_team, recommenders, accountants, warehouse_manager. The
  // founder can change this later from the Team tab.
  const candidates = useMemo(
    () => db.users.filter((u) => u.active && ['store_team', 'recommender', 'accountant', 'warehouse_manager', 'admin'].includes(u.role)),
    [db.users],
  )

  // Auto-derive ID + code from the name as the founder types.
  // "Bangalore Retail Store" → id `loc_blr`, code `BLR`. Editable by hand.
  const autoCode = useMemo(() => {
    if (!name.trim()) return ''
    const seed = name.trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)
    return seed || 'STR'
  }, [name])
  const effectiveCode = (code.trim() || autoCode).toUpperCase()
  const proposedId = `loc_${effectiveCode.toLowerCase()}`
  const idExists = db.locations.some((l) => l.id === proposedId)
  const codeExists = db.locations.some((l) => l.code.toUpperCase() === effectiveCode && !idExists)

  const valid = !!name.trim() && !!effectiveCode && !!city.trim() && !idExists && !codeExists

  const submit = async () => {
    if (!valid) return
    setBusy(true); setErr(null)
    try {
      const loc = await repo.createLocation({
        // Server (Mongoose) auto-generates `loc_<nanoid>` for the _id; we don't
        // try to override that here. The proposedId preview above is just a
        // mock — the actual id returned by the API is what we navigate to.
        code: effectiveCode,
        name: name.trim(),
        type: 'retail_store',
        city: city.trim(),
        custodianUserId: custodianUserId || undefined,
        active: true,
        recommenderUserIds: [],
        accountantUserIds: [],
        recommenderCodes: [],
      } as never, actor)
      // Land on the new store's Team tab so the founder can pick recommenders +
      // PIN them on the spot.
      navigate(`/stores/${loc.id}/team`)
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create store.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title="New store" onClose={onClose}
      footer={<>
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary" onClick={submit} disabled={!valid || busy}>
          {busy ? 'Creating…' : 'Create store'}
        </button>
      </>}
    >
      <div className="space-y-3 text-sm">
        <div className="rounded-xl bg-sky-50 border border-sky-100 p-3 text-xs text-sky-800 flex gap-2">
          <StoreIcon size={14} className="shrink-0 mt-0.5" />
          <div>
            A new retail outpost — e.g. Bangalore / Chennai / Hyderabad. Mumbai stays the source for every Transfer Out. After save, head to the <strong>Team</strong> tab to assign recommenders and set their per-store PINs.
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Store name *">
            <input className="input" placeholder="Bangalore Retail Store" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field label="City *">
            <input className="input" placeholder="Bangalore" value={city} onChange={(e) => setCity(e.target.value)} />
          </Field>
        </div>

        <Field label="Store code">
          <div className="flex items-center gap-2">
            <input className="input flex-1" placeholder={autoCode || 'BLR'} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} />
            <span className="text-xs text-ink-500 shrink-0">URL: <code>/stores/{proposedId}</code></span>
          </div>
        </Field>

        <Field label="Custodian (optional)">
          <select className="input" value={custodianUserId} onChange={(e) => setCustodianUserId(e.target.value)}>
            <option value="">No custodian assigned</option>
            {candidates.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.role}</option>)}
          </select>
          <div className="text-[11px] text-ink-400 mt-1">The store's primary accountable user. Can be changed later.</div>
        </Field>

        {idExists && (
          <div className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2">
            A store with ID <code>{proposedId}</code> already exists. Change the code.
          </div>
        )}
        {codeExists && !idExists && (
          <div className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2">
            Code <code>{effectiveCode}</code> is already in use by another location.
          </div>
        )}
        {err && <div className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2">{err}</div>}
      </div>
    </Modal>
  )
}

function StoreCard({ store }: { store: LocationType }) {
  const db = useDb()
  const pending = pendingStoreDispatches(db, store.id)
  const stock = storeStock(db, store.id)
  return (
    <Link to={`/stores/${store.id}`} className="block">
      <Card className="p-4 hover:border-brand-400 transition">
        <div className="flex items-center gap-2 mb-2">
          <StoreIcon size={16} className="text-brand-600" />
          <div className="font-semibold text-ink-900">{store.name}</div>
        </div>
        <div className="text-xs text-ink-500 mb-3">{store.city ?? '—'}</div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-ink-50 p-2"><div className="text-lg font-bold tabular-nums">{stock.length}</div><div className="text-[10px] text-ink-500">On-site beads</div></div>
          <div className={`rounded-lg p-2 ${pending.length > 0 ? 'bg-amber-50 text-amber-700' : 'bg-ink-50'}`}><div className="text-lg font-bold tabular-nums">{pending.length}</div><div className="text-[10px] text-ink-500">Pending inward</div></div>
          <div className="rounded-lg bg-ink-50 p-2"><div className="text-lg font-bold tabular-nums">{store.recommenderUserIds?.length ?? 0}</div><div className="text-[10px] text-ink-500">Recommenders</div></div>
        </div>
      </Card>
    </Link>
  )
}

// ----------------------------------------------------------------------------
// Store detail — 3 tabs (Stock / Inward / POS), all scoped to a single store.
// Mirrors ExhibitionDetailPage's URL pattern so /stores/:storeId/inward deep-
// links straight to the inward tab.
// ----------------------------------------------------------------------------
const STORE_TABS = ['stock', 'inward', 'products', 'pos', 'team'] as const
type StoreTab = typeof STORE_TABS[number]

export function StoreDetailPage() {
  // All hooks first — Rules of Hooks. Early returns happen after.
  const { storeId, tab } = useParams()
  const navigate = useNavigate()
  const db = useDb()
  const { user, can } = useAuth()
  const [reportOpen, setReportOpen] = useState(false)
  const [teamOpen, setTeamOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const store = db.locations.find((l) => l.id === storeId)
  const isMember = !!user && (
    store?.recommenderUserIds?.includes(user.id)
    || store?.accountantUserIds?.includes(user.id)
    || store?.malaMakerUserIds?.includes(user.id)
    || store?.helperUserIds?.includes(user.id)
  )
  const canManage = can('exhibition.manage') // admin / founder fall-through
  const canSeeWorkspace = isMember || canManage

  const activeTab: StoreTab = (STORE_TABS as readonly string[]).includes(tab ?? '') ? (tab as StoreTab) : 'stock'
  const setTab = (next: StoreTab) => navigate(`/stores/${storeId}/${next}`, { replace: true })

  if (!store || store.type !== 'retail_store' || store.id === 'loc_mum') {
    return <div><PageHeader title="Store not found" subtitle="That location isn't a retail outpost we manage from here." /><Card className="p-4"><Link to="/stores" className="text-brand-700 hover:underline">← Back to stores</Link></Card></div>
  }
  if (!canSeeWorkspace) {
    return <div><PageHeader title={store.name} subtitle="You aren't rostered on this store." /><Card className="p-4"><Link to="/stores" className="text-brand-700 hover:underline">← Back to stores</Link></Card></div>
  }

  const pending = pendingStoreDispatches(db, store.id)
  const stock = storeStock(db, store.id)
  // Mala makers + the store's rostered team + warehouse manager + admin/founder
  // can flag breakage / loss at this outpost. Same gate as the Mumbai variant.
  const canReport = can('combination.manage') || can('store.operate') || can('inventory.transition')
  // Only founder/admin can edit a store's roster (same gate as exhibition team edits).
  const canManageTeam = can('users.manage') || can('exhibition.manage')
  // Eligible "responsible" list — rostered store team (now includes mala makers
  // + helpers) + all active mala makers as a fallback.
  const rosterIds = new Set<string>([
    ...(store.recommenderUserIds ?? []),
    ...(store.accountantUserIds ?? []),
    ...(store.malaMakerUserIds ?? []),
    ...(store.helperUserIds ?? []),
  ])
  const eligibleResponsible = db.users.filter((u) => u.active && (
    rosterIds.has(u.id) || u.role === 'mala_maker' || u.role === 'warehouse_manager' || u.role === 'founder' || u.role === 'admin'
  ))
  return (
    <div>
      <PageHeader
        title={<span className="flex items-center gap-2"><StoreIcon size={20} /> {store.name}</span>}
        subtitle={`${store.city ?? '—'} · ${store.recommenderUserIds?.length ?? 0} recommender${(store.recommenderUserIds?.length ?? 0) === 1 ? '' : 's'} on roster`}
        actions={(
          <div className="flex items-center gap-2">
            {canManageTeam && (
              <button className="btn-ghost" onClick={() => setEditOpen(true)} title="Rename / change city / set custodian.">
                <Pencil size={15} /> Edit
              </button>
            )}
            {canManageTeam && (
              <button className="btn-ghost" onClick={() => setTeamOpen(true)} title="Assign recommenders / accountants / mala makers / helpers to this store.">
                <UsersIcon size={15} /> Manage team
              </button>
            )}
            {canReport && (
              <button className="btn-ghost text-red-700" onClick={() => setReportOpen(true)} title="Report a bead broken / damaged / missing at this store (typical: mala maker breakage while stringing).">
                <AlertTriangle size={15} /> Report broken / missing
              </button>
            )}
            {can('reconciliation.approve') && (
              <button className="btn-ghost text-rose-700" onClick={() => setDeleteOpen(true)} title="Soft-delete this store (refuses if stock or pending dispatches remain).">
                <Trash2 size={15} /> Delete
              </button>
            )}
            <Link to="/stores" className="btn-ghost text-sm">← All stores</Link>
          </div>
        )}
      />
      <Tabs
        tabs={[
          { id: 'stock', label: 'Stock', count: stock.length },
          { id: 'inward', label: 'Inward', count: pending.length },
          { id: 'products', label: 'Products' },
          { id: 'pos', label: 'POS' },
          { id: 'team', label: 'Team', count: (store.recommenderUserIds?.length ?? 0) + (store.accountantUserIds?.length ?? 0) + (store.malaMakerUserIds?.length ?? 0) + (store.helperUserIds?.length ?? 0) },
        ]}
        active={activeTab}
        onChange={(t) => setTab(t as StoreTab)}
      />
      {activeTab === 'stock' && <StoreStock store={store} />}
      {activeTab === 'inward' && <StoreInward store={store} />}
      {activeTab === 'products' && <StoreProducts store={store} actor={user!.id} />}
      {activeTab === 'pos' && <StorePOS store={store} />}
      {activeTab === 'team' && <StoreTeam store={store} canManage={canManageTeam} actor={user!.id} />}
      {reportOpen && (
        <ReportDiscrepancyModal
          locationId={store.id}
          locationLabel={store.name}
          eligibleResponsibleUsers={eligibleResponsible}
          actor={user!.id}
          onClose={() => setReportOpen(false)}
        />
      )}
      {teamOpen && (
        <EditStoreTeamModal location={store} actor={user!.id} onClose={() => setTeamOpen(false)} />
      )}
      {editOpen && (
        <EditStoreModal store={store} actor={user!.id} onClose={() => setEditOpen(false)} />
      )}
      {deleteOpen && (
        <DeleteStoreModal store={store} actor={user!.id} onClose={() => setDeleteOpen(false)} onDeleted={() => navigate('/stores')} />
      )}
    </div>
  )
}

// ----------------------------------------------------------------------------
// Edit store modal — name / city / custodian. Roster + per-rec PINs live on
// the Team tab; this stays focused on the simple identity fields.
// ----------------------------------------------------------------------------
function EditStoreModal({ store, actor, onClose }: { store: LocationType; actor: string; onClose: () => void }) {
  const db = useDb()
  const [name, setName] = useState(store.name)
  const [city, setCity] = useState(store.city ?? '')
  const [custodianUserId, setCustodianUserId] = useState(store.custodianUserId ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const candidates = useMemo(
    () => db.users.filter((u) => u.active && ['store_team', 'recommender', 'accountant', 'warehouse_manager', 'admin'].includes(u.role)),
    [db.users],
  )

  const dirty = name.trim() !== store.name || city.trim() !== (store.city ?? '') || custodianUserId !== (store.custodianUserId ?? '')
  const valid = !!name.trim() && !!city.trim() && dirty

  const submit = async () => {
    setBusy(true); setErr(null)
    const r = await repo.updateLocation(store.id, {
      name: name.trim(),
      city: city.trim(),
      custodianUserId: custodianUserId || undefined,
    }, actor)
    setBusy(false)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Failed to save changes.')
  }

  return (
    <Modal open title={`Edit · ${store.name}`} onClose={onClose}
      footer={<>
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary" onClick={submit} disabled={!valid || busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
      </>}
    >
      <div className="space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Store name *"><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="City *"><input className="input" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        </div>
        <Field label="Custodian">
          <select className="input" value={custodianUserId} onChange={(e) => setCustodianUserId(e.target.value)}>
            <option value="">No custodian assigned</option>
            {candidates.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.role}</option>)}
          </select>
        </Field>
        <div className="text-[11px] text-ink-500">Code <code>{store.code}</code> and store ID stay fixed. To change the team roster, use the <strong>Team</strong> tab.</div>
        {err && <div className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2">{err}</div>}
      </div>
    </Modal>
  )
}

// ----------------------------------------------------------------------------
// Delete store modal — super-admin soft-delete. Shows a live preview of every
// blocker so the founder knows exactly what's stopping a clean removal.
// ----------------------------------------------------------------------------
function DeleteStoreModal({ store, actor, onClose, onDeleted }: { store: LocationType; actor: string; onClose: () => void; onDeleted: () => void }) {
  const db = useDb()
  const stock = useMemo(() => storeStock(db, store.id), [db, store.id])
  const onSiteProducts = useMemo(() => db.combinations.filter((c) => c.locationId === store.id && c.state !== 'sold'), [db.combinations, store.id])
  const pendingDsp = useMemo(() => db.dispatches.filter((d) =>
    (d.fromLocationId === store.id || d.toLocationId === store.id) &&
    ['dispatched', 'in_transit', 'partially_accepted'].includes(d.status),
  ), [db.dispatches, store.id])
  const blockers = [
    stock.length > 0 ? `${stock.length} bead${stock.length === 1 ? '' : 's'} on-site` : null,
    onSiteProducts.length > 0 ? `${onSiteProducts.length} product${onSiteProducts.length === 1 ? '' : 's'} on-site` : null,
    pendingDsp.length > 0 ? `${pendingDsp.length} in-flight dispatch${pendingDsp.length === 1 ? '' : 'es'}` : null,
  ].filter(Boolean) as string[]
  const safe = blockers.length === 0
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true); setErr(null)
    const r = await repo.deleteLocation(store.id, actor)
    setBusy(false)
    if (r.ok) { onDeleted(); onClose() }
    else setErr(r.error ?? 'Failed to delete store.')
  }

  return (
    <Modal open title={`Delete store · ${store.name}`} onClose={onClose}
      footer={<>
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-danger" onClick={submit} disabled={!safe || busy}>
          <Trash2 size={14} /> {busy ? 'Deleting…' : 'Soft-delete store'}
        </button>
      </>}
    >
      <div className="space-y-3 text-sm">
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-100 p-3 text-rose-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold">Soft-delete</div>
            <div className="text-xs mt-0.5">The store will be hidden from every picker + list. Historic sales / dispatches that reference it keep resolving its name. It can be restored by flipping <code>active</code> back on (we'll surface a restore button on the locations admin page in a future update).</div>
          </div>
        </div>
        <div className="rounded-xl bg-ink-50 p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink-900">{store.name}</span>
            <code className="text-xs text-ink-500">{store.code}</code>
          </div>
          <div className="text-xs text-ink-500">{store.city ?? '—'} · {(store.recommenderUserIds?.length ?? 0) + (store.accountantUserIds?.length ?? 0)} on roster</div>
        </div>
        {!safe && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
            <div className="font-semibold mb-1">Cannot delete yet</div>
            <ul className="list-disc list-inside space-y-0.5">
              {blockers.map((b, i) => <li key={i}>{b}</li>)}
            </ul>
            <div className="mt-2">Resolve these first — transfer stock back to Mumbai, accept or recall pending dispatches.</div>
          </div>
        )}
        {safe && (
          <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg p-2">
            Store is empty — safe to remove.
          </div>
        )}
        {err && <div className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2">{err}</div>}
      </div>
    </Modal>
  )
}

// ----------------------------------------------------------------------------
// Stock tab — flat list of on-hand sellable beads at this store. Scan-friendly.
// ----------------------------------------------------------------------------
function StoreStock({ store }: { store: LocationType }) {
  const db = useDb()
  const [q, setQ] = useState('')
  const beads = useMemo(() => storeStock(db, store.id), [db, store.id])
  const filtered = useMemo(() => q.trim() ? beads.filter((b) => beadMatches(db, b, q)) : beads, [beads, q, db])
  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className="relative">
          <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-500" />
          <input className="input pl-9" placeholder="Scan or search on-site stock…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
      </Card>
      {filtered.length === 0 ? (
        <Card><EmptyState icon={<Boxes size={22} />} title="No on-site stock yet" hint="Stock will appear here once an incoming dispatch is accepted at Inward." /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-ink-100">
            {filtered.map((b) => (
              <div key={b.id} className="grid grid-cols-12 gap-2 px-4 py-2.5 text-sm items-center">
                <code className="col-span-5 text-xs font-semibold text-ink-800">{b.barcode}</code>
                <div className="col-span-3 text-xs text-ink-600">{b.mukhi}M · {b.sizeTier}</div>
                <div className="col-span-2 text-xs text-ink-500">{userName(db, b.custodianUserId)}</div>
                <div className="col-span-2 text-right text-xs tabular-nums font-semibold text-ink-700">{inr(livePrice(db, b))}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

// ----------------------------------------------------------------------------
// Inward tab — scan-driven AcceptInline mirror for store dispatches. Each
// pending dispatch is its own card with a scan input + manual-toggle fallback.
// Gated by the store recommender's per-store secret code.
// ----------------------------------------------------------------------------
function StoreInward({ store }: { store: LocationType }) {
  const db = useDb()
  const pending = pendingStoreDispatches(db, store.id)
  if (pending.length === 0) {
    return <Card><EmptyState icon={<ArrowDownToLine size={22} />} title="No pending inward" hint="When Mumbai dispatches stock to this store, it appears here for your scan-and-accept." /></Card>
  }
  return (
    <div className="space-y-3">
      {pending.map((d) => <InwardDispatchCard key={d.id} dsp={d} store={store} />)}
    </div>
  )
}

function InwardDispatchCard({ dsp, store }: { dsp: Dispatch; store: LocationType }) {
  const db = useDb()
  const { user } = useAuth()
  // Active items (excluding any that Mumbai has already recalled via Transfer In).
  const items = useMemo(() => dsp.items.filter((it) => !it.recalled), [dsp])
  const [scanned, setScanned] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  // Auto-match the scan against the dispatch list — barcode exact first (true
  // scanner behavior), then partial. Auto-toggle and clear so the next scan can
  // come right away.
  useEffect(() => {
    const trimmed = q.trim()
    if (!trimmed) return
    const candidates = items.filter((it) => it.kind === 'bead').map((it) => db.beads.find((b) => b.id === it.id)).filter((b): b is Bead => !!b)
    const matched = findBeadByScan(candidates, trimmed) ?? candidates.find((b) => beadMatches(db, b, trimmed))
    if (matched) {
      setScanned((prev) => new Set(prev).add(matched.id))
      setQ('')
    }
  }, [q, items, db])

  const toggle = (id: ID) => setScanned((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  const submit = async () => {
    setErr('')
    if (!verifyStoreCode(db, store.id, code)) {
      setErr('Invalid secret code — ask your store recommender for the current code.')
      return
    }
    setBusy(true)
    const decisions = items.map((it) => ({ kind: it.kind, id: it.id, accepted: scanned.has(it.id) }))
    const r = await repo.acceptDispatch(dsp.id, decisions, code, user!.id)
    setBusy(false)
    if (!r.ok) setErr(r.error ?? 'Could not accept dispatch.')
    // After success the store reactively re-renders and this card drops from the list.
  }

  const allScanned = items.every((it) => scanned.has(it.id))
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <ArrowDownToLine size={16} className="text-amber-600" />
        <code className="font-semibold text-ink-900">{dsp.code}</code>
        <Chip className="bg-amber-100 text-amber-700">Pending inward</Chip>
        <span className="text-xs text-ink-500 ml-auto">Dispatched {formatDateTime(dsp.dispatchedAt)} from {locationName(db, dsp.fromLocationId)}</span>
      </div>
      {dsp.note && <div className="text-xs text-ink-500 mb-3 italic">"{dsp.note}"</div>}

      <Field label={<span>Scan incoming barcode <span className="text-ink-400 text-xs">— matched items auto-tick below</span></span>}>
        <div className="relative">
          <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-500" />
          <input className="input pl-9 font-mono" placeholder="Scan a bead's barcode…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
      </Field>

      <div className="text-xs text-ink-500 mb-2">{scanned.size}/{items.length} matched — tap any row to toggle manually if a scan goes wrong.</div>
      <div className="divide-y divide-ink-100 border border-ink-100 rounded-xl mb-3 max-h-72 overflow-y-auto">
        {items.map((it) => {
          const bead = it.kind === 'bead' ? db.beads.find((b) => b.id === it.id) : undefined
          const combo = it.kind === 'combination' ? db.combinations.find((c) => c.id === it.id) : undefined
          const label = bead ? bead.barcode : (combo?.barcode ?? combo?.code ?? it.id)
          const detail = bead ? `${bead.mukhi}M · ${bead.sizeTier}` : combo?.title
          const isOn = scanned.has(it.id)
          return (
            <button key={`${it.kind}:${it.id}`} onClick={() => toggle(it.id)} className={`w-full flex items-center gap-2 px-3 py-2 text-left text-sm ${isOn ? 'bg-emerald-50' : ''}`}>
              <span className={`grid place-items-center h-6 w-6 rounded-md border ${isOn ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-ink-200 text-transparent'}`}>{isOn ? <Check size={14} /> : <X size={14} />}</span>
              <code className="text-xs font-semibold flex-1">{label}</code>
              <span className="text-xs text-ink-500">{detail}</span>
            </button>
          )
        })}
      </div>

      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
        <ShieldCheck size={14} className="shrink-0 mt-0.5" />
        Acceptance requires the store recommender's secret code. Anything not ticked stays at Mumbai (treated as not-received).
      </div>
      <Field label="Recommender secret code"><input type="password" className="input" placeholder="••••" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      {err && <div className="text-sm text-red-600 mb-2 flex items-center gap-1"><AlertTriangle size={13} /> {err}</div>}
      <button className="btn-primary w-full" disabled={busy || !code || (scanned.size === 0)} onClick={submit}>
        <Check size={15} /> Accept {scanned.size > 0 ? `${scanned.size} item${scanned.size === 1 ? '' : 's'}` : ''}{!allScanned && scanned.size > 0 ? ` (the rest stays at Mumbai)` : ''}
      </button>
    </Card>
  )
}

// ----------------------------------------------------------------------------
// POS tab — mirrors ExhibitionPOS but locked to this store's stock. Recommender
// and accountant come from the store roster (with the same multi-pick picker
// when there's more than one of either).
// ----------------------------------------------------------------------------
function StorePOS({ store }: { store: LocationType }) {
  const db = useDb()
  const [tab, setTab] = useState<'new' | 'bills'>('new')
  const bills = useMemo(() => db.sales.filter((s) => {
    // Store bills = walk_in channel at this store. We don't have an exhibitionId
    // on store bills; instead we infer the store via the linked bead's location
    // at the time of billing. For simplicity, list every walk_in sale where any
    // bead line ties back to this store right now.
    if (s.channel !== 'walk_in') return false
    return s.lines.some((l) => {
      if (l.refKind !== 'bead') return false
      const bead = db.beads.find((b) => b.id === l.refId)
      return bead?.locationId === store.id || bead?.soldSaleId === s.id // sold from here
    })
  }), [db, store.id])
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <Tabs tabs={[{ id: 'new', label: 'New sale' }, { id: 'bills', label: 'Bills', count: bills.length }]} active={tab} onChange={(t) => setTab(t as 'new' | 'bills')} />
        <FindOpenBillButton className="btn-ghost text-sm" />
      </div>
      {tab === 'new' ? <StoreNewSale store={store} onDone={() => setTab('bills')} /> : <StoreBills store={store} bills={bills} />}
    </div>
  )
}

function StoreNewSale({ store, onDone }: { store: LocationType; onDone: () => void }) {
  const db = useDb()
  const { user } = useAuth()
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [lines, setLines] = useState<CartLine[]>([])
  const [q, setQ] = useState('')
  const [pays, setPays] = useState<PayRow[]>([{ mode: 'cash', amount: 0 }])

  const recIds = store.recommenderUserIds ?? []
  const accIds = store.accountantUserIds ?? []
  const multiRec = recIds.length > 1
  const multiAcc = accIds.length > 1
  const [recommenderUserId, setRecommenderUserId] = useState<string>(() => {
    const myId = user?.id ?? ''
    if (recIds.includes(myId)) return myId
    return recIds.length === 1 ? recIds[0] : ''
  })
  const [accountantUserId, setAccountantUserId] = useState<string>(() => {
    const myId = user?.id ?? ''
    if (accIds.includes(myId)) return myId
    return accIds.length === 1 ? accIds[0] : ''
  })

  // Sellable beads + combos AT this store only — Mumbai inventory is invisible here.
  const sellableBeads = useMemo(() => db.beads.filter((b) => b.locationId === store.id && b.state === 'sellable' && !b.combinationId), [db.beads, store.id])
  const sellableCombos = useMemo(() => db.combinations.filter((c) => c.locationId === store.id && c.state === 'sellable'), [db.combinations, store.id])

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0)
  const discountTotal = lines.reduce((s, l) => s + l.discount, 0)
  const grand = subtotal - discountTotal
  const paid = pays.filter((p) => p.mode !== 'credit').reduce((s, p) => s + (p.amount || 0), 0)
  const due = Math.max(0, grand - paid)

  const results = useMemo(() => {
    if (!q.trim()) return []
    const beads = sellableBeads.filter((b) => beadMatches(db, b, q)).slice(0, 6).map((b) => ({ kind: 'bead' as const, id: b.id, title: `${b.mukhi} Mukhi · ${b.sizeTier}`, sub: b.barcode, mukhi: b.mukhi, price: livePrice(db, b) }))
    const combos = sellableCombos.filter((c) => comboMatches(db, c, q)).slice(0, 3).map((c) => ({ kind: 'combination' as const, id: c.id, title: c.title, sub: c.barcode ?? c.code, mukhi: undefined, price: combinationPrice(db, c) }))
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
    const saleLines: Omit<SaleLine, 'id'>[] = lines.map((l) => ({ refKind: l.refKind, refId: l.refId, title: l.title, mukhi: l.mukhi, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, lineTotal: l.unitPrice * l.qty - l.discount }))
    const r = await repo.createSale({
      channel: 'walk_in', customerId,
      recommenderUserId: recommenderUserId || recIds[0] || user!.id,
      accountantUserId: accountantUserId || accIds[0] || user!.id,
      lines: saleLines,
      payments: pays.filter((p) => p.amount > 0 || p.mode === 'credit').map((p) => ({ mode: p.mode, amount: p.amount, status: p.mode === 'cheque' ? 'pending' : 'cleared', chequeNo: p.chequeNo, chequeDate: p.chequeDate ? new Date(p.chequeDate).toISOString() : undefined })),
    }, user!.id)
    if ('error' in r) { alert(r.error); return }
    onDone()
  }

  const noStock = sellableBeads.length === 0 && sellableCombos.length === 0
  return (
    <div className="space-y-4">
      <Card className="p-3 bg-ink-50">
        <div className="flex items-center gap-2 text-sm text-ink-700">
          <StoreIcon size={14} className="text-ink-400" />
          <span className="font-medium">Billing at: {store.name}{store.city ? `, ${store.city}` : ''}</span>
          <span className="text-[11px] text-ink-500 ml-2">Locked — only on-site stock is sellable here.</span>
        </div>
      </Card>
      {multiRec && (
        <Card className="p-3 border-brand-200 bg-brand-50">
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-ink-800">Recommender for this bill</span>
            <span className="text-rose-600">*</span>
            <select className="input ml-auto min-w-[200px]" value={recommenderUserId} onChange={(e) => setRecommenderUserId(e.target.value)}>
              <option value="">— Pick a recommender —</option>
              {recIds.map((id) => <option key={id} value={id}>{userName(db, id)}</option>)}
            </select>
          </label>
          <div className="text-[11px] text-ink-500 mt-1">{recIds.length} recommenders rostered — tag the bill to whoever pitched the customer.</div>
        </Card>
      )}
      {multiAcc && (
        <Card className="p-3 border-ink-200 bg-ink-50">
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-ink-800">Accountant</span>
            <select className="input ml-auto min-w-[200px]" value={accountantUserId} onChange={(e) => setAccountantUserId(e.target.value)}>
              {accIds.map((id) => <option key={id} value={id}>{userName(db, id)}</option>)}
            </select>
          </label>
        </Card>
      )}
      <CustomerLookup value={customerId} onChange={setCustomerId} actor={user!.id} />

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card className="p-4">
            <div className="relative mb-3">
              <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-500" />
              <input className="input pl-9" placeholder="Scan or type — barcode, mukhi, grade…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus disabled={noStock} />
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
              <EmptyState icon={<Boxes size={20} />} title="No on-site stock yet" hint={`Stock will appear here once an incoming dispatch to ${store.name} is accepted at Inward.`} />
            ) : lines.length === 0 ? (
              <EmptyState icon={<Receipt size={20} />} title="Cart is empty" hint="Scan a bead or product barcode to begin billing." />
            ) : (
              <div className="space-y-2">
                {lines.map((l, i) => (<CartLineRow key={l.refId} line={l} onChange={(patch) => setLine(i, patch)} onRemove={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} />))}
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
            <button className="btn-primary w-full mt-3" disabled={lines.length === 0 || !customerId || (multiRec && !recommenderUserId)} onClick={finalize}>
              <Receipt size={16} /> Finalize bill
            </button>
          </Card>
        </div>
      </div>
    </div>
  )
}

function StoreBills({ store, bills }: { store: LocationType; bills: Sale[] }) {
  const db = useDb()
  const [editSale, setEditSale] = useState<Sale | null>(null)
  if (bills.length === 0) {
    return <Card><EmptyState icon={<Receipt size={22} />} title="No bills yet" hint={`Bills rung at ${store.name} will appear here.`} /></Card>
  }
  return (
    <div className="space-y-2">
      {bills.map((s) => (
        <Card key={s.id} className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <code className="font-semibold text-ink-900">{s.billNo}</code>
                <ChannelTag channel={s.channel} />
                {s.status === 'edited' && <Chip className="bg-amber-100 text-amber-700">Revised</Chip>}
                {s.kind === 'credit_note' && <Chip className="bg-rose-100 text-rose-700">Credit Note</Chip>}
                {s.kind !== 'credit_note' && (() => { const m = BILL_PAYMENT_STATUS_META[billPaymentStatus(s)]; return <Chip className={m.chip}>{m.label}{s.dueTotal > 0 ? ` · ${inr(s.dueTotal)} due` : ''}</Chip> })()}
              </div>
              <div className="text-xs text-ink-500 mt-0.5">{s.customerSnapshot?.name ?? customerName(db, s.customerId)} · {formatDate(s.createdAt)} · {userName(db, s.recommenderUserId)}</div>
            </div>
            <div className="text-right">
              <div className={`text-base font-bold tabular-nums ${s.kind === 'credit_note' ? 'text-rose-600' : 'text-ink-900'}`}>{s.kind === 'credit_note' ? '– ' : ''}{inr(s.grandTotal)}</div>
              <div className="flex gap-2 mt-1 justify-end">
                <Link to={`/bills/${s.id}`} className="btn-ghost text-xs">Open invoice</Link>
                <button className="btn-ghost text-xs" onClick={() => setEditSale(s)}>Edit</button>
              </div>
            </div>
          </div>
        </Card>
      ))}
      {editSale && <EditBillModal sale={editSale} onClose={() => setEditSale(null)} />}
    </div>
  )
}

// ============================================================================
// Team tab — show this store's rostered users grouped by role, with inline
// per-recommender PIN set/update controls for super admin. Mirrors the
// Exhibitions RosterTab shape so the founder's mental model stays consistent.
// ============================================================================
function StoreTeam({ store, canManage, actor }: { store: import('@/lib/types').Location; canManage: boolean; actor: string }) {
  const db = useDb()
  const recIds = store.recommenderUserIds ?? []
  const accIds = store.accountantUserIds ?? []
  const makerIds = store.malaMakerUserIds ?? []
  const helperIds = store.helperUserIds ?? []
  const empty = recIds.length + accIds.length + makerIds.length + helperIds.length === 0

  const Group = ({ label, ids, withCode }: { label: string; ids: string[]; withCode?: boolean }) => (
    <div>
      <div className="label">{label} ({ids.length})</div>
      {ids.length === 0 ? <p className="text-xs text-ink-400">None assigned.</p> : (
        <div className="space-y-1.5">
          {ids.map((id) => {
            const u = db.users.find((x) => x.id === id)
            const hasCode = (store.recommenderCodes ?? []).some((c) => c.userId === id)
            return (
              <div key={id} className="flex items-center gap-2.5 rounded-xl border border-ink-100 px-3 py-2">
                <Avatar user={u} size={32} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-ink-800">{u?.name ?? 'Unknown'}</div>
                  {u?.email && <div className="text-[11px] text-ink-500">{u.email}</div>}
                </div>
                {withCode && (
                  <RecommenderCodeChip
                    hasCode={hasCode}
                    canManage={canManage}
                    onSave={async (code) => { await repo.setLocationRecommenderCode(store.id, id, code, actor) }}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )

  return (
    <div className="space-y-4">
      {empty && (
        <Card className="p-4 text-center text-sm text-ink-500">
          No team assigned yet. Click <strong>Manage team</strong> above to add recommenders, accountants, mala makers, and helpers.
        </Card>
      )}
      {canManage && (
        <div className="rounded-xl bg-ink-50 px-3 py-2.5 text-xs text-ink-600">
          <div className="font-semibold text-ink-700 mb-1 flex items-center gap-1">
            <ShieldCheck size={12} /> Per-recommender secret PIN
          </div>
          Set / rotate the PIN each rostered recommender uses to accept inward dispatches and authorise bill edits at this store. PINs here are scoped to <strong>{store.name}</strong> only — different from each rec's walk-in PIN (User profile) and from per-exhibition codes.
        </div>
      )}
      <Group label="Recommenders" ids={recIds} withCode />
      <Group label="Accountants" ids={accIds} />
      <Group label="Mala Makers" ids={makerIds} />
      <Group label="Helpers" ids={helperIds} />
    </div>
  )
}

// ============================================================================
// Store products — mirror of ExhibitionProducts. Free on-site beads can be:
//   • combined into a standalone product (Bandh) that stays at this store
//   • a broken product's components return to this store as sellable
//   • a bead's grade can be converted (Regular → XL, etc.) keeping the
//     barcode but re-pricing via the new SKU
// All actions stay local — Mumbai stock isn't touched.
// ============================================================================
function StoreProducts({ store, actor }: { store: LocationType; actor: ID }) {
  const db = useDb()
  const [tab, setTab] = useState<'products' | 'beads'>('products')
  const [create, setCreate] = useState(false)
  const [breakCombo, setBreakCombo] = useState<Combination | null>(null)
  const [convertBead, setConvertBead] = useState<Bead | null>(null)
  const [q, setQ] = useState('')

  // On-site, free-to-act stock at this store
  const products = db.combinations.filter((c) => c.state === 'sellable' && c.locationId === store.id)
  const beads = db.beads.filter((b) =>
    b.locationId === store.id &&
    b.state === 'sellable' &&
    !b.combinationId,
  )
  const filteredProducts = products.filter((c) => comboMatches(db, c, q))
  const filteredBeads = beads.filter((b) => beadMatches(db, b, q))

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-sm text-ink-500">
          Build, break, or convert products using stock physically on-site at {store.name}.
        </p>
        <button className="btn-primary shrink-0" onClick={() => setCreate(true)} disabled={beads.length === 0}>
          <Plus size={16} /> Create product
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3 max-w-md">
        <div className="rounded-xl bg-ink-50 p-3 text-center">
          <div className="text-lg font-bold tabular-nums">{products.length}</div>
          <div className="text-[10px] text-ink-500 uppercase tracking-wide">Ready products</div>
        </div>
        <div className="rounded-xl bg-ink-50 p-3 text-center">
          <div className="text-lg font-bold tabular-nums">{beads.length}</div>
          <div className="text-[10px] text-ink-500 uppercase tracking-wide">Free beads</div>
        </div>
        <div className="rounded-xl bg-ink-50 p-3 text-center">
          <div className="text-lg font-bold tabular-nums">{inr(
            products.reduce((s, c) => s + combinationPrice(db, c), 0) +
            beads.reduce((s, b) => s + (b.price ?? 0), 0),
          )}</div>
          <div className="text-[10px] text-ink-500 uppercase tracking-wide">Total value</div>
        </div>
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
        <button onClick={() => setTab('products')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${tab === 'products' ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`}>
          Ready products ({filteredProducts.length})
        </button>
        <button onClick={() => setTab('beads')} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${tab === 'beads' ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'}`}>
          Individual beads ({filteredBeads.length})
        </button>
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
                  <button onClick={() => setBreakCombo(c)} className="chip border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs flex items-center gap-1" title="Break product">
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
                      <button onClick={() => setConvertBead(b)} className="chip border border-brand-200 text-brand-700 hover:bg-brand-50 text-xs flex items-center gap-1" title="Convert grade (same barcode)">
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

      {create && <StoreCreateProductModal store={store} freeBeads={beads} actor={actor} onClose={() => setCreate(false)} />}
      {breakCombo && <StoreBreakModal combo={breakCombo} store={store} actor={actor} onClose={() => setBreakCombo(null)} />}
      {convertBead && <ConvertGradeModal bead={convertBead} actor={actor} onClose={() => setConvertBead(null)} />}
    </div>
  )
}

// Create modal — mirror of ExhibitionCreateProductModal but targets a store.
function StoreCreateProductModal({ store, freeBeads, actor, onClose }: { store: LocationType; freeBeads: Bead[]; actor: ID; onClose: () => void }) {
  const db = useDb()
  const skus: SKU[] = standaloneProducts(db)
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
    if (!hit) { setErr(`No free on-site bead matches "${scan}".`); return }
    if (!selected.includes(hit.id)) setSelected((s) => [...s, hit.id])
    setScan(''); setErr('')
  }
  const toggle = (id: ID) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const create = async () => {
    if (!sku) return
    const r = await repo.createStandaloneProduct({ skuId: sku.id, componentBeadIds: selected, toLocationId: store.id }, actor)
    if ('error' in r) { setErr(r.error ?? 'Could not create product.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} wide title={`Create product on-site — ${store.name}`} footer={<>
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

          <Field label={`Scan or type a bead to add — only on-site beads at ${store.name} are visible`}>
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

// Break modal — components return to THIS store as sellable, not to Mumbai.
function StoreBreakModal({ combo, store, actor, onClose }: { combo: Combination; store: LocationType; actor: ID; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true); setErr(null)
    const r = await repo.breakStandaloneProduct(combo.id, actor, reason.trim() || undefined, store.id)
    setBusy(false)
    if ('error' in r) { setErr(r.error ?? 'Could not break product.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={`Break product — ${combo.barcode ?? combo.code}`}
      footer={<>
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-danger" onClick={submit} disabled={busy}>
          <Unlink size={14} /> {busy ? 'Breaking…' : 'Break product'}
        </button>
      </>}
    >
      <div className="space-y-3 text-sm">
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
          The {combo.componentBeadIds.length} components return to <strong>{store.name}</strong> as sellable beads. Their individual cert + history stays intact.
        </div>
        <Field label="Reason (optional)">
          <textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer asked for individual beads / restocking…" />
        </Field>
        {err && <div className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-lg p-2">{err}</div>}
      </div>
    </Modal>
  )
}
