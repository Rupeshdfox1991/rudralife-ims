import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Users, Star, MapPin, Phone, Crown, Repeat, Pencil, AtSign, Sparkles, UserPlus, Check, ArrowLeft, Tent, Store as StoreIcon, Globe, Award, Receipt } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, EmptyState, Avatar, Field } from '@/components/ui'
import { inr, compactInr, formatDate, formatDateTime } from '@/lib/format'
import { customerStats, userName, findCustomerByContact, netRevenue, customerLedger, billPaymentStatus, BILL_PAYMENT_STATUS_META } from '@/lib/selectors'
import { formatAddressMultiLine, AddressFields } from '@/components/CustomerLookup'
import { PhoneInput, localPhoneDigits } from '@/components/PhoneInput'
import { ChannelTag } from '@/pages/POS'
import type { Address, Customer, ID, SaleChannel } from '@/lib/types'

export default function Customers() {
  const db = useDb()
  const { user, can } = useAuth()
  const stats = customerStats(db)
  const [q, setQ] = useState('')
  const canAdd = can('crm.manage')

  // Search filter is intentionally a free-text input (not a dropdown) — keeps the
  // master page navigable as the customer list grows, but the actual billing
  // surfaces use CustomerLookup which auto-matches and never shows a list.
  const ql = q.trim().toLowerCase()
  const filtered = ql
    ? stats.ltv.filter(({ customer: c }) =>
        c.name.toLowerCase().includes(ql) ||
        c.phone.toLowerCase().includes(ql) ||
        (c.email?.toLowerCase().includes(ql) ?? false) ||
        (c.gotra?.toLowerCase().includes(ql) ?? false))
    : stats.ltv

  return (
    <div>
      <PageHeader title="Customers" subtitle="Customer master — central record updated by admin. Billing surfaces look up customers by phone or email, not from a dropdown." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Card className="p-3"><div className="text-xs text-ink-500">Total customers</div><div className="text-2xl font-bold">{stats.total}</div></Card>
        <Card className="p-3"><div className="text-xs text-ink-500">VIP</div><div className="text-2xl font-bold text-brand-600">{stats.vip}</div></Card>
        <Card className="p-3"><div className="text-xs text-ink-500">Repeat buyers</div><div className="text-2xl font-bold text-emerald-600">{stats.repeat}</div></Card>
        <Card className="p-3"><div className="text-xs text-ink-500">Negative feedback</div><div className="text-2xl font-bold text-orange-600">{stats.negative}</div></Card>
      </div>

      {canAdd && <AddCustomerCard actor={user!.id} />}

      <Card className="p-3 mb-3 mt-4">
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, phone, email, or gotra…" />
      </Card>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? <EmptyState icon={<Users size={22} />} title={ql ? 'No matches' : 'No customers yet'} /> : (
          <div className="divide-y divide-ink-100">
            {filtered.map(({ customer: c, orders, spend }) => (
              <Link key={c.id} to={`/customers/${c.id}`} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-ink-50 text-left">
                <Avatar user={{ name: c.name, avatarColor: '#61708d' }} size={38} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-ink-900 flex items-center gap-1.5">{c.name}
                    {c.tags?.includes('VIP') && <Crown size={13} className="text-brand-500" />}
                    {orders > 1 && <Repeat size={12} className="text-emerald-500" />}
                  </div>
                  <div className="text-xs text-ink-500 flex items-center gap-2 flex-wrap">
                    <span className="flex items-center gap-1"><Phone size={11} />{c.phone}</span>
                    {c.email && <span className="flex items-center gap-1"><AtSign size={11} />{c.email}</span>}
                    {c.city && <span className="flex items-center gap-1"><MapPin size={11} />{c.city}</span>}
                    {c.gotra && <span className="flex items-center gap-1"><Sparkles size={11} />Gotra: {c.gotra}</span>}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-bold tabular-nums">{inr(spend)}</div>
                  <div className="text-[11px] text-ink-400">{orders} order{orders !== 1 ? 's' : ''}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>

    </div>
  )
}

// ============================================================================
// Customer Ledger page — one customer's complete purchase history across every
// channel (walk-in / website / exhibition / store) and every recommender, with
// summary tiles + per-recommender + per-channel breakdowns. Shareable URL so a
// founder can print or send a customer's complete journey for an anniversary
// follow-up. Replaces the old modal-based detail view.
// ============================================================================
const CHANNEL_META: Record<SaleChannel, { label: string; icon: React.ReactNode }> = {
  walk_in: { label: 'Walk-in', icon: <StoreIcon size={13} /> },
  website: { label: 'Website', icon: <Globe size={13} /> },
  exhibition: { label: 'Exhibition', icon: <Tent size={13} /> },
}

export function CustomerDetailPage() {
  const { customerId = '' } = useParams<{ customerId: string }>()
  const navigate = useNavigate()
  const db = useDb()
  const { user, can } = useAuth()
  const [edit, setEdit] = useState(false)

  const ledger = customerLedger(db, customerId)
  if (!ledger) {
    return (
      <div>
        <PageHeader title="Customer not found" actions={<button className="btn-ghost" onClick={() => navigate('/customers')}><ArrowLeft size={15} /> Back</button>} />
      </div>
    )
  }
  const c = ledger.customer
  const canEdit = can('crm.manage')
  const feedback = db.feedback.filter((f) => f.customerId === c.id)
  const mukhis = [...new Set(ledger.bills.flatMap((s) => s.lines.map((l) => l.mukhi).filter(Boolean)))] as number[]

  return (
    <div>
      <PageHeader
        title={<span className="flex items-center gap-2"><Users size={20} /> {c.name}</span>}
        subtitle={(() => {
          // `byRecommender` contains an "Unattributed" bucket for direct sales
          // (useful for the row list below). The caption MUST count only real
          // recommenders — filter on `userId` so a customer with 3 direct + 1
          // recommender-attributed bill reads "1 recommender on record", not 2.
          const recCount = ledger.byRecommender.filter((r) => r.userId).length
          return `Customer master · ${ledger.invoiceCount} purchase${ledger.invoiceCount === 1 ? '' : 's'} · ${recCount} recommender${recCount === 1 ? '' : 's'} on record`
        })()}
        actions={
          <div className="flex items-center gap-2">
            <Link to="/customers" className="btn-ghost text-sm"><ArrowLeft size={14} /> All customers</Link>
            {canEdit && <button className="btn-primary" onClick={() => setEdit(true)}><Pencil size={14} /> Edit details</button>}
          </div>
        }
      />

      {/* Identity chips */}
      <div className="flex flex-wrap gap-2 mb-4">
        {c.tags?.includes('VIP') && <Chip className="bg-brand-100 text-brand-700"><Crown size={12} /> VIP</Chip>}
        <Chip className="bg-ink-100 text-ink-600"><Phone size={11} /> {c.phone}</Chip>
        {c.email && <Chip className="bg-ink-100 text-ink-600"><AtSign size={11} /> {c.email}</Chip>}
        {c.gotra && <Chip className="bg-violet-100 text-violet-700"><Sparkles size={11} /> Gotra: {c.gotra}</Chip>}
        {ledger.primaryRecommenderUserId && <Chip className="bg-emerald-100 text-emerald-700"><Award size={11} /> Primary rec: {userName(db, ledger.primaryRecommenderUserId)}</Chip>}
        {ledger.outstandingDue > 0 && <Chip className="bg-rose-100 text-rose-700">Outstanding {inr(ledger.outstandingDue)}</Chip>}
      </div>

      {/* Summary tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <StatTile label="Lifetime spend" value={compactInr(ledger.lifetimeSpend)} sub={ledger.refundedAmount > 0 ? `Net of ${compactInr(ledger.refundedAmount)} refunds` : undefined} />
        <StatTile label="Purchases" value={ledger.invoiceCount} sub={ledger.averageBill > 0 ? `Avg ${compactInr(ledger.averageBill)}` : undefined} />
        <StatTile label="Last visit" value={ledger.lastVisitAt ? formatDate(ledger.lastVisitAt) : '—'} sub={ledger.daysSinceLastVisit != null ? `${ledger.daysSinceLastVisit} days ago` : undefined} />
        <StatTile label="First visit" value={ledger.firstVisitAt ? formatDate(ledger.firstVisitAt) : '—'} sub={ledger.firstVisitAt && ledger.lastVisitAt ? `Customer for ${Math.max(1, Math.round((new Date(ledger.lastVisitAt).getTime() - new Date(ledger.firstVisitAt).getTime()) / 86400000))} days` : undefined} />
      </div>

      {/* Breakdowns */}
      <div className="grid lg:grid-cols-2 gap-3 mb-4">
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-2 flex items-center gap-1.5"><Award size={14} /> By recommender</div>
          {ledger.byRecommender.length === 0 ? (
            <div className="text-sm text-ink-400">No purchases yet.</div>
          ) : (
            <div className="divide-y divide-ink-100">
              {ledger.byRecommender.map((r, idx) => (
                <div key={(r.userId ?? 'unknown') + idx} className="flex items-center gap-3 py-2 text-sm">
                  <Avatar user={{ name: r.name, avatarColor: '#61708d' }} size={28} />
                  <div className="flex-1">
                    <div className="font-medium text-ink-800 flex items-center gap-1.5">{r.name}{idx === 0 && <Chip className="bg-emerald-100 text-emerald-700">Primary</Chip>}</div>
                    {r.lastSaleAt && <div className="text-[11px] text-ink-400">Last sale {formatDate(r.lastSaleAt)}</div>}
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="font-bold">{inr(r.revenue)}</div>
                    <div className="text-[11px] text-ink-400">{r.bills} bill{r.bills === 1 ? '' : 's'}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-2 flex items-center gap-1.5"><Receipt size={14} /> By channel</div>
          {ledger.byChannel.length === 0 ? (
            <div className="text-sm text-ink-400">No purchases yet.</div>
          ) : (
            <div className="divide-y divide-ink-100">
              {ledger.byChannel.map((ch) => {
                const meta = CHANNEL_META[ch.channel]
                const share = ledger.lifetimeSpend > 0 ? Math.round((ch.revenue / ledger.lifetimeSpend) * 100) : 0
                return (
                  <div key={ch.channel} className="flex items-center gap-3 py-2 text-sm">
                    <span className="grid place-items-center h-7 w-7 rounded-md bg-ink-50">{meta.icon}</span>
                    <div className="flex-1">
                      <div className="font-medium text-ink-800">{meta.label}</div>
                      <div className="text-[11px] text-ink-400">{ch.bills} bill{ch.bills === 1 ? '' : 's'}</div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-bold">{inr(ch.revenue)}</div>
                      <div className="text-[11px] text-ink-400">{share}% of spend</div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Address + spiritual */}
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <AddressBlock label="Billing address" address={c.billingAddress} fallbackCity={c.city} />
        <AddressBlock label="Shipping address" address={c.shippingAddress ?? c.billingAddress} fallbackCity={c.city} shippingFallbackNote={!c.shippingAddress && !!c.billingAddress} />
      </div>
      {c.updatedAt && (
        <div className="text-[11px] text-ink-400 mb-4">Last updated {formatDateTime(c.updatedAt)} by {userName(db, c.updatedByUserId)}</div>
      )}

      {(c.spiritualPreferences?.length || mukhis.length > 0) && (
        <div className="grid sm:grid-cols-2 gap-3 mb-4">
          {c.spiritualPreferences?.length ? (
            <Card className="p-4">
              <div className="label">Spiritual preferences</div>
              <div className="flex flex-wrap gap-1.5">{c.spiritualPreferences.map((p) => <Chip key={p} className="bg-violet-100 text-violet-700 capitalize">{p}</Chip>)}</div>
            </Card>
          ) : <div />}
          {mukhis.length ? (
            <Card className="p-4">
              <div className="label">Mukhi affinity (purchased)</div>
              <div className="flex flex-wrap gap-1.5">{mukhis.map((m) => <Chip key={m} className="bg-brand-50 text-brand-700">{m} Mukhi</Chip>)}</div>
            </Card>
          ) : <div />}
        </div>
      )}

      {/* Bills timeline — every invoice with the channel + recommender + payment chip. */}
      <Card className="overflow-hidden mb-4">
        <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm flex items-center gap-2">
          <Receipt size={14} /> Bills ({ledger.bills.length}) · click any row to open
        </div>
        {ledger.bills.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-ink-400">No purchases yet.</div>
        ) : (
          <div className="divide-y divide-ink-100">
            {ledger.bills.map((s) => {
              const meta = BILL_PAYMENT_STATUS_META[billPaymentStatus(s)]
              const ex = s.exhibitionId ? db.exhibitions.find((e) => e.id === s.exhibitionId) : undefined
              return (
                <Link key={s.id} to={`/bills/${s.id}`} className="block px-4 py-3 hover:bg-brand-50 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <code className="font-semibold text-ink-900">{s.billNo}</code>
                      <ChannelTag channel={s.channel} />
                      {ex && <Chip className="bg-emerald-50 text-emerald-700">{ex.name}</Chip>}
                      <Chip className="bg-ink-100 text-ink-700">Rec: {userName(db, s.recommenderUserId)}</Chip>
                      <Chip className={meta.chip}>{meta.label}{s.dueTotal > 0 ? ` · ${inr(s.dueTotal)} due` : ''}</Chip>
                    </div>
                    <div className="text-right">
                      <div className="text-base font-bold tabular-nums text-ink-900">{inr(s.grandTotal)}</div>
                      <div className="text-[11px] text-ink-400 tabular-nums">{formatDate(s.createdAt)}</div>
                    </div>
                  </div>
                  <div className="text-xs text-ink-500 mt-1">{s.lines.map((l) => `${l.qty}× ${l.title}`).join(' · ')}</div>
                </Link>
              )
            })}
          </div>
        )}
      </Card>

      {/* Linked credit notes — refunds against this customer's bills. */}
      {ledger.creditNotes.length > 0 && (
        <Card className="overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-ink-100 font-semibold text-rose-700 text-sm">
            Refunds ({ledger.creditNotes.length}) · {inr(ledger.refundedAmount)} returned
          </div>
          <div className="divide-y divide-ink-100">
            {ledger.creditNotes.map((cn) => {
              const original = cn.relatedSaleId ? db.sales.find((s) => s.id === cn.relatedSaleId) : undefined
              return (
                <Link key={cn.id} to={`/bills/${cn.id}`} className="block px-4 py-3 hover:bg-rose-50 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <code className="font-semibold text-rose-700">{cn.billNo}</code>
                      <Chip className="bg-rose-100 text-rose-700">Credit Note</Chip>
                      {original && <span className="text-xs text-ink-500">against <code className="font-semibold text-brand-700">{original.billNo}</code></span>}
                    </div>
                    <div className="text-right">
                      <div className="text-base font-bold tabular-nums text-rose-600">– {inr(cn.grandTotal)}</div>
                      <div className="text-[11px] text-ink-400">{formatDate(cn.createdAt)}</div>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        </Card>
      )}

      {/* Feedback */}
      {feedback.length > 0 && (
        <Card className="p-4">
          <div className="label mb-2">Feedback history</div>
          <div className="space-y-2">
            {feedback.map((f) => (
              <div key={f.id} className="rounded-xl border border-ink-100 p-3 flex items-start gap-2">
                <Star size={15} className={f.sentiment === 'positive' ? 'text-emerald-500' : f.sentiment === 'negative' ? 'text-orange-500' : 'text-ink-300'} />
                <div>
                  <div className="text-sm font-medium capitalize">{f.status}{f.rating ? ` · ${f.rating}★` : ''}</div>
                  {f.comment && <div className="text-xs text-ink-500 italic">"{f.comment}"</div>}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {edit && <EditCustomerModal customer={c} actor={user!.id} onClose={() => setEdit(false)} />}
    </div>
  )
}

function StatTile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <Card className="p-3">
      <div className="text-[11px] uppercase tracking-wide text-ink-500">{label}</div>
      <div className="text-2xl font-bold tabular-nums text-ink-900 mt-1">{value}</div>
      {sub && <div className="text-[10px] text-ink-400 mt-0.5">{sub}</div>}
    </Card>
  )
}

function CustomerDetail({ customerId, onClose }: { customerId: ID; onClose: () => void }) {
  const db = useDb()
  const { user, can } = useAuth()
  const [edit, setEdit] = useState(false)
  const c = db.customers.find((x) => x.id === customerId)!
  const sales = db.sales.filter((s) => s.customerId === customerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const feedback = db.feedback.filter((f) => f.customerId === customerId)
  const spend = netRevenue(sales)
  const mukhis = [...new Set(sales.flatMap((s) => s.lines.map((l) => l.mukhi).filter(Boolean)))]
  const canEdit = can('crm.manage')

  return (
    <Modal open onClose={onClose} wide title={c.name} footer={
      canEdit ? <button className="btn-primary" onClick={() => setEdit(true)}><Pencil size={14} /> Edit details</button> : undefined
    }>
      <div className="flex flex-wrap gap-2 mb-3">
        {c.tags?.includes('VIP') && <Chip className="bg-brand-100 text-brand-700"><Crown size={12} /> VIP</Chip>}
        <Chip className="bg-ink-100 text-ink-600"><Phone size={11} /> {c.phone}</Chip>
        {c.email && <Chip className="bg-ink-100 text-ink-600"><AtSign size={11} /> {c.email}</Chip>}
        {c.gotra && <Chip className="bg-violet-100 text-violet-700"><Sparkles size={11} /> Gotra: {c.gotra}</Chip>}
        <Chip className="bg-emerald-100 text-emerald-700">LTV {inr(spend)}</Chip>
        <Chip className="bg-ink-100 text-ink-600">Recommender {userName(db, c.recommenderUserId)}</Chip>
      </div>

      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <AddressBlock label="Billing address" address={c.billingAddress} fallbackCity={c.city} />
        <AddressBlock label="Shipping address" address={c.shippingAddress ?? c.billingAddress} fallbackCity={c.city} shippingFallbackNote={!c.shippingAddress && !!c.billingAddress} />
      </div>

      {c.updatedAt && (
        <div className="text-[11px] text-ink-400 mb-3">Last updated {formatDateTime(c.updatedAt)} by {userName(db, c.updatedByUserId)}</div>
      )}

      {c.spiritualPreferences?.length ? (
        <div className="mb-3">
          <div className="label">Spiritual preferences</div>
          <div className="flex flex-wrap gap-1.5">{c.spiritualPreferences.map((p) => <Chip key={p} className="bg-violet-100 text-violet-700 capitalize">{p}</Chip>)}</div>
        </div>
      ) : null}
      {mukhis.length ? (
        <div className="mb-3">
          <div className="label">Mukhi affinity (purchased)</div>
          <div className="flex flex-wrap gap-1.5">{mukhis.map((m) => <Chip key={m} className="bg-brand-50 text-brand-700">{m} Mukhi</Chip>)}</div>
        </div>
      ) : null}

      <div className="label">Purchase history</div>
      <div className="space-y-2 mb-4">
        {sales.length === 0 && <p className="text-sm text-ink-500">No purchases yet.</p>}
        {sales.map((s) => (
          <div key={s.id} className="rounded-xl border border-ink-100 p-3">
            <div className="flex items-center justify-between">
              <code className="font-semibold">{s.billNo}</code>
              <span className="font-bold tabular-nums">{inr(s.grandTotal)}</span>
            </div>
            <div className="text-xs text-ink-500">{formatDate(s.createdAt)} · {s.lines.map((l) => l.title).join(', ')}</div>
          </div>
        ))}
      </div>

      <div className="label">Feedback history</div>
      <div className="space-y-2">
        {feedback.length === 0 && <p className="text-sm text-ink-500">No feedback recorded.</p>}
        {feedback.map((f) => (
          <div key={f.id} className="rounded-xl border border-ink-100 p-3 flex items-start gap-2">
            <Star size={15} className={f.sentiment === 'positive' ? 'text-emerald-500' : f.sentiment === 'negative' ? 'text-orange-500' : 'text-ink-300'} />
            <div>
              <div className="text-sm font-medium capitalize">{f.status}{f.rating ? ` · ${f.rating}★` : ''}</div>
              {f.comment && <div className="text-xs text-ink-500 italic">"{f.comment}"</div>}
            </div>
          </div>
        ))}
      </div>

      {edit && <EditCustomerModal customer={c} actor={user!.id} onClose={() => setEdit(false)} />}
    </Modal>
  )
}

function AddressBlock({ label, address, fallbackCity, shippingFallbackNote }: { label: string; address?: Address; fallbackCity?: string; shippingFallbackNote?: boolean }) {
  const lines = formatAddressMultiLine(address)
  return (
    <div className="rounded-xl border border-ink-100 p-3">
      <div className="text-[11px] uppercase tracking-wide text-ink-400 mb-1">{label}</div>
      {lines.length > 0 ? (
        <div className="text-sm text-ink-800">{lines.map((l, i) => <div key={i}>{l}</div>)}</div>
      ) : fallbackCity ? (
        <div className="text-sm text-ink-600">{fallbackCity}</div>
      ) : (
        <div className="text-sm text-ink-400">Not on file</div>
      )}
      {shippingFallbackNote && <div className="text-[10px] text-ink-400 mt-1">Same as billing</div>}
    </div>
  )
}

// Admin can update a customer's master record — name, contact, gotra, addresses.
// Spiritual preferences / tags / notes stay on the existing CRM surface for now.
function EditCustomerModal({ customer, actor, onClose }: { customer: Customer; actor: ID; onClose: () => void }) {
  const [name, setName] = useState(customer.name)
  const [phone, setPhone] = useState(customer.phone)
  const [email, setEmail] = useState(customer.email ?? '')
  const [gotra, setGotra] = useState(customer.gotra ?? '')
  const [billing, setBilling] = useState<Address>(customer.billingAddress ?? {})
  const [shipping, setShipping] = useState<Address>(customer.shippingAddress ?? {})
  const [shipSame, setShipSame] = useState(!customer.shippingAddress)
  // VIP is a manual judgment call (relationship + lifetime value, not just spend),
  // so it stays a toggle on the customer record. Other tags (e.g. 'repeat',
  // 'first-time') are preserved verbatim — only the VIP membership is editable here.
  const [isVip, setIsVip] = useState(customer.tags?.includes('VIP') ?? false)
  // Spiritual preferences — multi-select from the 5 canonical intents that the
  // catalog leans on. Used downstream to recommend Mukhi matches and to filter
  // marketing pulls. Stored on the customer record verbatim.
  const [prefs, setPrefs] = useState<Set<string>>(new Set(customer.spiritualPreferences ?? []))
  const togglePref = (p: string) => setPrefs((s) => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n })
  const submit = async () => {
    if (!name.trim() || !phone.trim()) return
    try {
      const otherTags = (customer.tags ?? []).filter((t) => t !== 'VIP')
      const nextTags = isVip ? [...otherTags, 'VIP'] : otherTags
      await repo.updateCustomer(customer.id, {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        gotra: gotra.trim() || undefined,
        billingAddress: anyFilled(billing) ? billing : undefined,
        shippingAddress: shipSame ? undefined : (anyFilled(shipping) ? shipping : undefined),
        city: billing.city || customer.city,
        tags: nextTags,
        spiritualPreferences: [...prefs],
      }, actor)
      onClose()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to save changes.')
    }
  }
  return (
    <Modal open onClose={onClose} wide title={`Edit ${customer.name}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!name.trim() || !phone.trim()} onClick={submit}>Save changes</button>
    </>}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name *"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Gotra"><input className="input" value={gotra} onChange={(e) => setGotra(e.target.value)} /></Field>
        <PhoneInput
          value={phone}
          onChange={setPhone}
          onCountryChange={(country) => {
            setBilling((b) => ({ ...b, country }))
            if (shipSame) setShipping((s) => ({ ...s, country }))
          }}
          required
        />
        <Field label="Email"><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      </div>
      {/* VIP toggle — judgment call, manual. */}
      <button
        type="button"
        onClick={() => setIsVip((v) => !v)}
        className={`mt-3 inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${isVip ? 'bg-brand-50 border-brand-300 text-brand-800' : 'bg-ink-50 border-ink-200 text-ink-600 hover:border-brand-300'}`}
        aria-pressed={isVip}
      >
        <Crown size={15} className={isVip ? 'text-brand-600' : 'text-ink-400'} />
        <span className="font-semibold">{isVip ? 'VIP customer' : 'Mark as VIP'}</span>
        <span className="text-[11px] text-ink-500">— surfaces a Crown chip across Customers, Reports, and the customer ledger.</span>
      </button>

      {/* Spiritual preferences — tag the intents this customer follows so the
          recommender can suggest matching Mukhi and the marketing report can
          pivot by intent. Click to toggle. */}
      <div className="text-[11px] uppercase tracking-wide text-ink-400 mt-3 mb-1.5">Spiritual preferences</div>
      <div className="flex flex-wrap gap-1.5">
        {(['wealth', 'protection', 'career', 'health', 'peace'] as const).map((p) => {
          const on = prefs.has(p)
          return (
            <button
              key={p}
              type="button"
              onClick={() => togglePref(p)}
              className={`chip border capitalize text-xs ${on ? 'bg-violet-100 border-violet-300 text-violet-800' : 'bg-white border-ink-200 text-ink-600 hover:border-violet-300'}`}
              aria-pressed={on}
            >
              {p}
            </button>
          )
        })}
      </div>

      <div className="text-[11px] uppercase tracking-wide text-ink-400 mt-3 mb-1">Billing address</div>
      <AddressFields value={billing} onChange={setBilling} />
      <label className="flex items-center gap-2 text-xs text-ink-600 mt-3 mb-1">
        <input type="checkbox" checked={shipSame} onChange={(e) => setShipSame(e.target.checked)} />
        Shipping address same as billing
      </label>
      {!shipSame && (
        <>
          <div className="text-[11px] uppercase tracking-wide text-ink-400 mt-1 mb-1">Shipping address</div>
          <AddressFields value={shipping} onChange={setShipping} />
        </>
      )}
    </Modal>
  )
}

// AddressFields now lives in components/CustomerLookup.tsx and is imported above —
// single source of truth so the cascading Country/State/City behaviour is identical
// on the POS lookup, the master Add Customer card, and the Edit Customer modal.

function anyFilled(a: Address): boolean {
  return !!(a.line1 || a.line2 || a.city || a.state || a.pincode || a.country)
}

// Always-open Add Customer card at the top of the master page. Admin lands on
// /customers and can type a new customer straight in — no modal, no extra click.
// Detects duplicate phone/email as the admin types (uses the same lookup the
// billing surfaces use) so accidental re-adds are caught before submit.
function AddCustomerCard({ actor }: { actor: ID }) {
  const db = useDb()
  const [name, setName] = useState('')
  // Default to +91 so the operator just types the local number; PhoneInput
  // exposes the country picker and mirrors the choice into the address blocks.
  const [phone, setPhone] = useState('+91 ')
  const [email, setEmail] = useState('')
  const [gotra, setGotra] = useState('')
  const [billing, setBilling] = useState<Address>({})
  const [shipping, setShipping] = useState<Address>({})
  const [shipSame, setShipSame] = useState(true)
  const [prefs, setPrefs] = useState<Set<string>>(new Set())
  const togglePref = (p: string) => setPrefs((s) => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n })
  const [justAdded, setJustAdded] = useState<string | null>(null)

  // Live duplicate detection — surfaces an existing match as soon as enough of a
  // phone/email is typed. Admin can click through to that customer instead of
  // creating a duplicate.
  // Local-digits threshold — see [[CustomerLookup]] for the rationale.
  const phoneMatch = localPhoneDigits(phone).length >= 6 ? findCustomerByContact(db, phone) : undefined
  const emailMatch = email.includes('@') ? findCustomerByContact(db, email) : undefined
  const duplicate = phoneMatch ?? emailMatch

  const canSave = name.trim().length > 0 && phone.trim().length > 0 && !duplicate

  const reset = () => {
    setName(''); setPhone('+91 '); setEmail(''); setGotra('')
    setBilling({}); setShipping({}); setShipSame(true)
    setPrefs(new Set())
  }

  const submit = async () => {
    if (!canSave) return
    try {
      const c = await repo.createCustomer({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        gotra: gotra.trim() || undefined,
        billingAddress: anyFilled(billing) ? billing : undefined,
        shippingAddress: shipSame ? undefined : (anyFilled(shipping) ? shipping : undefined),
        city: billing.city || undefined,
        spiritualPreferences: prefs.size > 0 ? [...prefs] : undefined,
      }, actor)
      setJustAdded(c.name)
      reset()
      // Hide the success banner after a few seconds so it doesn't linger.
      setTimeout(() => setJustAdded(null), 4000)
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to add customer.')
    }
  }

  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 mb-3">
        <div className="grid place-items-center bg-brand-100 text-brand-700 rounded-xl h-9 w-9"><UserPlus size={18} /></div>
        <div>
          <div className="font-semibold text-ink-900">Add new customer</div>
          <div className="text-xs text-ink-500">Master record — used by every billing surface (Walk-in, Website, Exhibition).</div>
        </div>
      </div>

      {justAdded && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-3 py-2 mb-3 flex items-center gap-2">
          <Check size={14} /> Added <strong>{justAdded}</strong> to the customer master.
        </div>
      )}

      <div className="text-[11px] uppercase tracking-wide text-ink-400 mb-1">Contact</div>
      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <Field label="Name *"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer's full name" /></Field>
        <Field label="Gotra (optional)"><input className="input" value={gotra} onChange={(e) => setGotra(e.target.value)} placeholder="e.g. Bharadwaj" /></Field>
        <PhoneInput
          value={phone}
          onChange={setPhone}
          onCountryChange={(country) => {
            setBilling((b) => ({ ...b, country }))
            if (shipSame) setShipping((s) => ({ ...s, country }))
          }}
          required
        />
        <Field label="Email"><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" /></Field>
      </div>

      {duplicate && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-3 py-2 mb-3 flex items-center gap-2">
          <strong>{duplicate.name}</strong> already exists with this {phoneMatch ? 'phone' : 'email'}.
          <button type="button" className="ml-auto text-xs font-semibold underline" onClick={reset}>Clear form</button>
        </div>
      )}

      <div className="text-[11px] uppercase tracking-wide text-ink-400 mb-1">Billing address (optional)</div>
      <AddressFields value={billing} onChange={setBilling} />

      <label className="flex items-center gap-2 text-sm text-ink-700 mt-3 mb-2">
        <input type="checkbox" checked={shipSame} onChange={(e) => setShipSame(e.target.checked)} />
        Shipping address is the same as billing
      </label>

      {!shipSame && (
        <>
          <div className="text-[11px] uppercase tracking-wide text-ink-400 mb-1">Shipping address</div>
          <AddressFields value={shipping} onChange={setShipping} />
        </>
      )}

      <div className="text-[11px] uppercase tracking-wide text-ink-400 mt-3 mb-1.5">Spiritual preferences (optional)</div>
      <div className="flex flex-wrap gap-1.5">
        {(['wealth', 'protection', 'career', 'health', 'peace'] as const).map((p) => {
          const on = prefs.has(p)
          return (
            <button
              key={p}
              type="button"
              onClick={() => togglePref(p)}
              className={`chip border capitalize text-xs ${on ? 'bg-violet-100 border-violet-300 text-violet-800' : 'bg-white border-ink-200 text-ink-600 hover:border-violet-300'}`}
              aria-pressed={on}
            >
              {p}
            </button>
          )
        })}
      </div>

      <div className="flex justify-end gap-2 mt-4">
        <button className="btn-ghost" onClick={reset} disabled={!name && !phone && !email && !gotra && !anyFilled(billing) && !anyFilled(shipping) && prefs.size === 0}>Clear</button>
        <button className="btn-primary" disabled={!canSave} onClick={submit}>
          <UserPlus size={14} /> Add customer
        </button>
      </div>
    </Card>
  )
}
