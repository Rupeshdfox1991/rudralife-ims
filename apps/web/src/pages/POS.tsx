import { useEffect, useMemo, useState } from 'react'
import { ScanLine, Plus, Trash2, Search, Receipt, ShieldCheck, Wallet, FileText } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState, Tabs } from '@/components/ui'
import { inr, formatDate } from '@/lib/format'
import { customerName, userName, userHasRole, livePrice, combinationPrice, billPaymentStatus, exhibitionLabel, BILL_PAYMENT_STATUS_META } from '@/lib/selectors'
import { FindOpenBillButton } from '@/components/FindOpenBill'
import { beadMatches, comboMatches } from '@/lib/search'
import { CustomerLookup } from '@/components/CustomerLookup'
import { LOGISTICS_PROVIDERS, OTHER_PROVIDER } from '@/lib/logistics'
import { PhoneInput } from '@/components/PhoneInput'
import type { SaleLine, SaleChannel, PaymentMode, ID, Sale, EntityKind } from '@/lib/types'
import { Store, Globe, Tent } from 'lucide-react'

// UI-only cart line. `discount` is ALWAYS the absolute INR value (matches the
// stored SaleLine shape — no schema change). The `discountMode` + `discountPct`
// fields are local UI state that lets the billing person enter discount either
// as an absolute INR amount or as a percentage of the line subtotal. Switching
// modes preserves the absolute INR discount; typing in % recomputes the INR.
type DiscountMode = 'inr' | 'pct'
interface CartLine { refKind: EntityKind | 'sku'; refId: ID; title: string; mukhi?: number; qty: number; unitPrice: number; discount: number; discountMode: DiscountMode; discountPct: number }
interface PayRow { mode: PaymentMode; amount: number; chequeNo?: string; chequeDate?: string; gatewayRef?: string }

// Per-channel payment-mode lists. Walk-in / exhibition keep the in-person set;
// website surfaces the three online gateways the client uses.
const OFFICE_MODES: PaymentMode[] = ['cash', 'upi', 'cheque', 'card', 'credit']
const WEBSITE_MODES: PaymentMode[] = ['razorpay', 'paypal', 'bank_transfer']
const MODE_LABEL: Record<PaymentMode, string> = {
  cash: 'CASH', upi: 'UPI', cheque: 'CHEQUE', card: 'CARD', credit: 'CREDIT',
  razorpay: 'RAZORPAY', paypal: 'PAYPAL', bank_transfer: 'BANK TRANSFER',
}
const isWebsiteGateway = (m: PaymentMode) => m === 'razorpay' || m === 'paypal' || m === 'bank_transfer'

export default function POS() {
  const [tab, setTab] = useState<'new' | 'bills'>('new')
  const db = useDb()
  return (
    <div>
      <PageHeader
        title="Point of Sale"
        subtitle="Scan-to-bill, discounts, split payments, dues & secure edits."
        actions={<FindOpenBillButton className="btn-ghost" />}
      />
      <Tabs tabs={[{ id: 'new', label: 'New sale' }, { id: 'bills', label: 'Bills', count: db.sales.length }]} active={tab} onChange={setTab} />
      {tab === 'new' ? <NewSale onDone={() => setTab('bills')} /> : <Bills />}
    </div>
  )
}

function NewSale({ onDone }: { onDone: () => void }) {
  const db = useDb()
  const { user } = useAuth()
  // Channel — drives the bill-number prefix (BILL-MUM / BILL-WEB / BILL-<exh>)
  // and the downstream reports. Defaults to walk_in (the most common path
  // for an in-person office bill). Picking 'exhibition' reveals the exhibition picker.
  const [channel, setChannel] = useState<SaleChannel>('walk_in')
  const [exhibitionId, setExhibitionId] = useState<string>(user?.exhibitionIds?.[0] ?? '')
  // Website-only fields. websiteOrderId is REQUIRED when channel === 'website' so
  // support can cross-reference the customer's online-platform order id. Each
  // Payment row also gets a `gatewayRef` when its mode is a website gateway —
  // captured per-payment in the PayRow.gatewayRef field below.
  const [websiteOrderId, setWebsiteOrderId] = useState('')
  // Logistics provider is OPTIONAL at POS time — the team may decide the courier
  // later when actually packing. Required-gate lives at "Mark Shipped" in
  // BillDetail. Empty string means "not set yet"; "Other" means custom.
  const [logisticsProvider, setLogisticsProvider] = useState('')
  const [logisticsProviderCustom, setLogisticsProviderCustom] = useState('')
  // Shipping fee billed to the customer on website orders. Default domestic —
  // most online orders ship inside India. Zero cost ⇒ scope is meaningless and
  // gets dropped server-side.
  const [shippingCost, setShippingCost] = useState<number>(0)
  const [shippingScope, setShippingScope] = useState<'domestic' | 'international'>('domestic')
  // Customer is null until the billing person looks them up (or creates a new one).
  // The legacy "first customer in dropdown" auto-selection is intentionally gone —
  // every bill must explicitly resolve to a known customer record.
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [lines, setLines] = useState<CartLine[]>([])
  const [q, setQ] = useState('')
  const [pays, setPays] = useState<PayRow[]>([{ mode: 'cash', amount: 0 }])
  // Picker state for the bill's recommender — semantics differ per channel:
  //   • Walk-in    — REQUIRED. Every walk-in is recommender-driven by client rule;
  //                  the office only sells through a recommender. Picker lists
  //                  every active recommender. Block Finalize until picked.
  //   • Website    — OPTIONAL. Some web orders come in cold (direct sale), some
  //                  carry recommender attribution from a referral link. Picker
  //                  defaults to "Direct sale (no recommender)" but lets the
  //                  biller attribute it to any active recommender.
  //   • Exhibition — Rostered recommenders only (existing logic). Multi-rec
  //                  exhibitions force a pick; single-rec auto-pick.
  const ex = useMemo(() => db.exhibitions.find((e) => e.id === exhibitionId), [db.exhibitions, exhibitionId])
  const multiRec = !!ex && ex.recommenderUserIds.length > 1
  const allRecommenders = useMemo(() => db.users.filter((u) => userHasRole(u, 'recommender') && u.active), [db.users])
  const [recommenderUserId, setRecommenderUserId] = useState<string>('')
  // Reset / re-default the picker when the channel or chosen exhibition changes.
  //   • Walk-in    → prefer self if the biller is a recommender (zero friction),
  //                  else blank and Finalize button gates until picked.
  //   • Website    → always blank (the empty value MEANS "direct sale" — no
  //                  recommender on the bill).
  //   • Exhibition → existing roster-driven logic.
  useEffect(() => {
    const myId = user?.id ?? ''
    if (channel === 'exhibition') {
      if (!ex) { setRecommenderUserId(''); return }
      if (ex.recommenderUserIds.includes(myId)) { setRecommenderUserId(myId); return }
      setRecommenderUserId(ex.recommenderUserIds.length === 1 ? ex.recommenderUserIds[0] : '')
      return
    }
    if (channel === 'walk_in') {
      const isRec = allRecommenders.some((u) => u.id === myId)
      setRecommenderUserId(isRec ? myId : '')
      return
    }
    // website — default to direct sale; operator picks a rec only if attribution is known.
    setRecommenderUserId('')
  }, [channel, ex, user?.id, allRecommenders])

  // Reset the payment row + website-only fields when channel switches between
  // the office set and the website set — keeps modes valid for the channel and
  // avoids a leftover Razorpay row appearing on a walk-in bill.
  useEffect(() => {
    if (channel === 'website') {
      setPays((ps) => ps.map((p) => isWebsiteGateway(p.mode) ? p : { mode: 'razorpay', amount: p.amount }))
    } else {
      setWebsiteOrderId('')
      setLogisticsProvider('')
      setLogisticsProviderCustom('')
      setShippingCost(0)
      setShippingScope('domestic')
      setPays((ps) => ps.map((p) => isWebsiteGateway(p.mode) ? { mode: 'cash', amount: p.amount } : p))
    }
  }, [channel])

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0)
  const discountTotal = lines.reduce((s, l) => s + l.discount, 0)
  // Shipping only applies on website bills; the input is hidden otherwise so
  // `effectiveShipping` mirrors what the server will store + invoice render.
  const effectiveShipping = channel === 'website' ? Math.max(0, shippingCost || 0) : 0
  const grand = subtotal - discountTotal + effectiveShipping
  const paid = pays.filter((p) => p.mode !== 'credit').reduce((s, p) => s + (p.amount || 0), 0)
  const due = Math.max(0, grand - paid)

  const results = useMemo(() => {
    if (!q) return []
    const beads = db.beads.filter((b) => b.state === 'sellable' && !b.combinationId && beadMatches(db, b, q)).slice(0, 6)
      .map((b) => ({ kind: 'bead' as const, id: b.id, title: `${b.mukhi} Mukhi · ${b.sizeTier}`, sub: b.barcode, mukhi: b.mukhi, price: livePrice(db, b) }))
    const combos = db.combinations.filter((c) => c.state === 'sellable' && comboMatches(db, c, q)).slice(0, 3)
      .map((c) => ({ kind: 'combination' as const, id: c.id, title: c.title, sub: c.barcode ?? c.code, mukhi: undefined, price: combinationPrice(db, c) }))
    return [...beads, ...combos]
  }, [q, db.beads, db.combinations, db])

  const addLine = (r: { kind: EntityKind | 'sku'; id: ID; title: string; mukhi?: number; price: number }) => {
    if (lines.some((l) => l.refId === r.id)) return
    setLines((ls) => [...ls, { refKind: r.kind, refId: r.id, title: r.title, mukhi: r.mukhi, qty: 1, unitPrice: r.price, discount: 0, discountMode: 'inr', discountPct: 0 }])
    setQ('')
  }
  const setLine = (i: number, patch: Partial<CartLine>) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)))
  const setPay = (i: number, patch: Partial<PayRow>) => setPays((ps) => ps.map((p, idx) => (idx === i ? { ...p, ...patch } : p)))

  const finalize = async () => {
    if (!customerId) { alert('Pick or add a customer first.'); return }
    if (channel === 'exhibition' && !exhibitionId) { alert('Pick an exhibition for this bill, or switch to Walk-in / Website.'); return }
    if (channel === 'walk_in' && !recommenderUserId) { alert('Walk-in sales are recommender-driven — pick the recommender for this bill.'); return }
    if (channel === 'website' && !websiteOrderId.trim()) { alert('Enter the website order id — required for every web sale.'); return }
    if (multiRec && !recommenderUserId) { alert('Pick the recommender for this bill — multiple recommenders are rostered.'); return }
    // Resolve the recommender to tag on the bill:
    //   • exhibition → picker value, with the single-rec fallback already baked in
    //   • walk_in    → picker value (required, validated above)
    //   • website    → picker value if set, else undefined ("Direct sale")
    const billRecommenderUserId = channel === 'exhibition'
      ? (recommenderUserId || ex?.recommenderUserIds?.[0])
      : channel === 'walk_in'
        ? recommenderUserId
        : (recommenderUserId || undefined)
    const saleLines: Omit<SaleLine, 'id'>[] = lines.map((l) => ({ refKind: l.refKind, refId: l.refId, title: l.title, mukhi: l.mukhi, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, lineTotal: l.unitPrice * l.qty - l.discount }))
    // Resolve the logistics provider only for website orders: prefer the custom
    // text when "Other" is picked, fall back to the dropdown value, else empty.
    const resolvedProvider = channel === 'website'
      ? (logisticsProvider === OTHER_PROVIDER ? logisticsProviderCustom.trim() : logisticsProvider) || undefined
      : undefined
    const r = await repo.createSale({
      channel, exhibitionId: exhibitionId || undefined, customerId, recommenderUserId: billRecommenderUserId, accountantUserId: user?.id,
      websiteOrderId: channel === 'website' ? websiteOrderId.trim() : undefined,
      logisticsProvider: resolvedProvider,
      shippingCost: channel === 'website' ? effectiveShipping : undefined,
      shippingScope: channel === 'website' && effectiveShipping > 0 ? shippingScope : undefined,
      lines: saleLines,
      payments: pays.filter((p) => p.amount > 0 || p.mode === 'credit').map((p) => ({
        mode: p.mode, amount: p.amount,
        // Cheques start pending; website gateways start cleared (charge already settled
        // online when the operator records the order); cash/upi/card always cleared.
        status: p.mode === 'cheque' ? 'pending' : 'cleared',
        chequeNo: p.chequeNo,
        chequeDate: p.chequeDate ? new Date(p.chequeDate).toISOString() : undefined,
        gatewayRef: isWebsiteGateway(p.mode) ? (p.gatewayRef?.trim() || undefined) : undefined,
      })),
    }, user!.id)
    if ('error' in r) { alert(r.error); return }
    onDone()
  }

  return (
    <div className="space-y-4">
      {/* Channel sits at the very top — it drives the recommender picker
          (walk-in required / website optional / exhibition rostered), bill-no
          prefix, and downstream reports, so the operator gets it out of the
          way first. CustomerLookup follows; cart + payment in the usual grid. */}
      <Card className="p-4">
        <div className="label mb-2">Channel</div>
        <div className="grid grid-cols-3 gap-2">
          <ChannelChip active={channel === 'walk_in'} icon={<Store size={16} />} title="Walk-in" sub="Office sale" onClick={() => { setChannel('walk_in'); setExhibitionId('') }} />
          <ChannelChip active={channel === 'website'} icon={<Globe size={16} />} title="Website" sub="Online order entry" onClick={() => { setChannel('website'); setExhibitionId('') }} />
          <ChannelChip active={channel === 'exhibition'} icon={<Tent size={16} />} title="Exhibition" sub="Pick the event" onClick={() => setChannel('exhibition')} />
        </div>
        {channel === 'exhibition' && (
          <Field label="Exhibition" hint="Only active exhibitions are listed. Exhibition POS (inside each exhibition) is the recommended path; this option exists for back-office corrections.">
            <select className="input mt-2" value={exhibitionId} onChange={(e) => setExhibitionId(e.target.value)}>
              <option value="">Select an exhibition…</option>
              {db.exhibitions.filter((e) => e.status === 'active').map((e) => <option key={e.id} value={e.id}>{exhibitionLabel(e)}</option>)}
            </select>
          </Field>
        )}
        {channel === 'walk_in' && (
          <Field label={<span>Recommender for this bill <span className="text-rose-600">*</span></span>} hint="Walk-in sales are recommender-driven by office rule. Pick the recommender who pitched this customer.">
            <select className="input mt-2" value={recommenderUserId} onChange={(e) => setRecommenderUserId(e.target.value)}>
              <option value="">— Pick a recommender —</option>
              {allRecommenders.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
        )}
        {channel === 'website' && (
          <>
            <Field label={<span>Website order id <span className="text-rose-600">*</span></span>} hint="The customer-facing order id from your e-commerce platform — printed on their order confirmation email. Lets support match a Rudralife bill back to the web order.">
              <input className="input mt-2" placeholder="e.g. ORD-12345" value={websiteOrderId} onChange={(e) => setWebsiteOrderId(e.target.value)} />
            </Field>
            <Field label="Logistics provider" hint="Optional at billing time — you can also set this later when you mark the order as shipped. Pick 'Other' to type a custom courier name.">
              <select className="input mt-2" value={logisticsProvider} onChange={(e) => setLogisticsProvider(e.target.value)}>
                <option value="">— Decide later —</option>
                {LOGISTICS_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
                <option value={OTHER_PROVIDER}>Other (custom)</option>
              </select>
              {logisticsProvider === OTHER_PROVIDER && (
                <input className="input mt-2" placeholder="Courier name" value={logisticsProviderCustom} onChange={(e) => setLogisticsProviderCustom(e.target.value)} />
              )}
            </Field>
            <Field label="Shipping cost" hint="Charged to the customer on top of the line items. Pick Domestic for India shipments, International for the rest. Leave at 0 if shipping is free or already absorbed into the item price.">
              <div className="mt-2 flex gap-2">
                <div className="inline-flex rounded-xl border border-ink-200 bg-white p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShippingScope('domestic')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${shippingScope === 'domestic' ? 'bg-brand-600 text-white' : 'text-ink-600 hover:text-ink-900'}`}
                  >
                    Domestic
                  </button>
                  <button
                    type="button"
                    onClick={() => setShippingScope('international')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${shippingScope === 'international' ? 'bg-brand-600 text-white' : 'text-ink-600 hover:text-ink-900'}`}
                  >
                    International
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  step="1"
                  className="input"
                  placeholder={`Shipping ₹ (${shippingScope})`}
                  value={shippingCost || ''}
                  onChange={(e) => setShippingCost(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            </Field>
            <Field label="Recommender for this bill" hint="Pick a recommender if this order came in through a referral; leave on 'Direct sale' for cold web orders.">
              <select className="input mt-2" value={recommenderUserId} onChange={(e) => setRecommenderUserId(e.target.value)}>
                <option value="">Direct sale (no recommender)</option>
                {allRecommenders.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </Field>
          </>
        )}
        {channel === 'exhibition' && multiRec && (
          <Field label={<span>Recommender for this bill <span className="text-rose-600">*</span></span>} hint={`${ex!.recommenderUserIds.length} recommenders rostered at ${ex!.name} — pick who actually pitched the customer.`}>
            <select className="input mt-2" value={recommenderUserId} onChange={(e) => setRecommenderUserId(e.target.value)}>
              <option value="">— Pick a recommender —</option>
              {ex!.recommenderUserIds.map((id) => <option key={id} value={id}>{userName(db, id)}</option>)}
            </select>
          </Field>
        )}
      </Card>

      <CustomerLookup value={customerId} onChange={setCustomerId} actor={user!.id} />

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">

          <Card className="p-4">
          <div className="relative mb-3">
            <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-500" />
            <input className="input pl-9" placeholder="Scan or search barcode / combination…" value={q} onChange={(e) => setQ(e.target.value)} />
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

          {lines.length === 0 ? (
            <EmptyState icon={<Receipt size={20} />} title="Cart is empty" hint="Scan a bead barcode to begin billing." />
          ) : (
            <div className="space-y-2">
              {lines.map((l, i) => (
                <CartLineRow key={l.refId} line={l} onChange={(patch) => setLine(i, patch)} onRemove={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} />
              ))}
              <div className="grid grid-cols-12 gap-2 text-[10px] text-ink-400 uppercase tracking-wide px-1">
                <div className="col-span-5">Item</div><div className="col-span-2">Qty</div><div className="col-span-2">Price</div><div className="col-span-2">Discount</div>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Summary + payments */}
      <div className="space-y-4">
        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-2">Payment</div>
          <div className="space-y-2">
            {pays.map((p, i) => {
              // Per-channel mode list: walk-in / exhibition show cash/upi/cheque/card/credit;
              // website shows razorpay / paypal / bank_transfer. Mode dropdown stays w-32 so
              // the longer "BANK TRANSFER" label doesn't truncate.
              const modes = channel === 'website' ? WEBSITE_MODES : OFFICE_MODES
              return (
                <div key={i} className="space-y-1.5">
                  <div className="flex gap-2">
                    <select className="input w-36" value={p.mode} onChange={(e) => setPay(i, { mode: e.target.value as PaymentMode })}>
                      {modes.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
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
                  {isWebsiteGateway(p.mode) && (
                    <input
                      className="input"
                      placeholder={p.mode === 'razorpay' ? 'Razorpay txn id (e.g. pay_xxxx)' : p.mode === 'paypal' ? 'PayPal txn id' : 'NEFT / UTR reference'}
                      value={p.gatewayRef ?? ''}
                      onChange={(e) => setPay(i, { gatewayRef: e.target.value })}
                    />
                  )}
                </div>
              )
            })}
            <button className="btn-ghost text-sm w-full" onClick={() => setPays((ps) => [...ps, { mode: channel === 'website' ? 'razorpay' : 'upi', amount: 0 }])}><Plus size={14} /> Split payment</button>
          </div>
        </Card>

        <Card className="p-4">
          <Row label="Subtotal" value={inr(subtotal)} />
          <Row label="Discount" value={`– ${inr(discountTotal)}`} />
          {effectiveShipping > 0 && <Row label={`Shipping (${shippingScope})`} value={`+ ${inr(effectiveShipping)}`} />}
          <div className="border-t border-ink-100 my-2" />
          <Row label="Grand total" value={inr(grand)} bold />
          <Row label="Paid" value={inr(paid)} />
          <Row label="Due" value={inr(due)} tone={due > 0 ? 'bad' : 'good'} />
          <button className="btn-primary w-full mt-3" disabled={lines.length === 0 || !customerId || (channel === 'walk_in' && !recommenderUserId) || (channel === 'website' && !websiteOrderId.trim()) || (multiRec && !recommenderUserId)} onClick={finalize}>
            <Receipt size={16} /> Finalize bill
          </button>
        </Card>
      </div>
      </div>{/* /grid */}
    </div>
  )
}

export function QuickCustomer({ onClose, onCreated, actor }: { onClose: () => void; onCreated: (id: ID) => void; actor: string }) {
  const [name, setName] = useState('')
  // Phone defaults to the +91 dial code so the operator just types the local
  // number; the picker swaps to other countries when needed. Country is mirrored
  // into billing/shipping so the customer record carries the place of supply.
  const [phone, setPhone] = useState('+91 ')
  const [country, setCountry] = useState('India')
  const [city, setCity] = useState('')
  return (
    <Modal open onClose={onClose} title="New customer" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!name || phone.trim().length <= 4} onClick={async () => {
        try {
          const billingAddress = city || country ? { city: city || undefined, country } : undefined
          const c = await repo.createCustomer({ name, phone, city, billingAddress, shippingAddress: billingAddress }, actor)
          onCreated(c.id)
        }
        catch (e) { alert(e instanceof Error ? e.message : 'Failed to add customer.') }
      }}>Add</button>
    </>}>
      <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <PhoneInput value={phone} onChange={setPhone} onCountryChange={setCountry} required />
      <Field label="City"><input className="input" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
    </Modal>
  )
}

function Bills() {
  const db = useDb()
  const [editSale, setEditSale] = useState<Sale | null>(null)
  const sales = [...db.sales].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return (
    <div className="space-y-2">
      {sales.length === 0 && <Card><EmptyState icon={<Receipt size={22} />} title="No bills yet" /></Card>}
      {sales.map((s) => (
        <Card key={s.id} className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <code className="font-semibold text-ink-900">{s.billNo}</code>
                <ChannelTag channel={s.channel} />
                {s.kind === 'credit_note' && <Chip className="bg-rose-100 text-rose-700">Credit Note</Chip>}
                {s.status === 'edited' && <Chip className="bg-amber-100 text-amber-700">edited{s.editLog.length > 1 ? ` ×${s.editLog.length}` : ''}</Chip>}
                {s.kind !== 'credit_note' && (() => { const m = BILL_PAYMENT_STATUS_META[billPaymentStatus(s)]; return <Chip className={m.chip}>{m.label}{s.dueTotal > 0 ? ` · ${inr(s.dueTotal)} due` : ''}</Chip> })()}
              </div>
              <div className="text-xs text-ink-500 mt-0.5">{s.customerSnapshot?.name ?? customerName(db, s.customerId)} · {formatDate(s.createdAt)} · {userName(db, s.recommenderUserId)}</div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className={`font-bold tabular-nums ${s.kind === 'credit_note' ? 'text-rose-600' : ''}`}>{s.kind === 'credit_note' ? '– ' : ''}{inr(s.grandTotal)}</div>
                <div className="text-[11px] text-ink-400">{s.kind === 'credit_note' ? 'refunded' : 'paid'} {inr(s.paidTotal)}</div>
              </div>
              <Link to={`/bills/${s.id}`} className="btn-primary text-sm"><FileText size={14} /> Open {s.kind === 'credit_note' ? 'credit note' : 'invoice'}</Link>
              {s.kind !== 'credit_note' && <button className="btn-ghost text-sm" onClick={() => setEditSale(s)} title="Quick edit (also available on the invoice page)"><ShieldCheck size={14} /> Edit</button>}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {s.lines.map((l) => <Chip key={l.id} className="bg-ink-100 text-ink-600">{l.title} · {inr(l.lineTotal)}</Chip>)}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {s.payments.map((p) => (
              <span key={p.id} className={`chip ${p.status === 'pending' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                <Wallet size={11} /> {p.mode.toUpperCase()} {inr(p.amount)}{p.mode === 'cheque' ? ` · ${p.status}` : ''}
              </span>
            ))}
          </div>
        </Card>
      ))}
      {editSale && <EditBillModal sale={editSale} onClose={() => setEditSale(null)} />}
    </div>
  )
}

export function EditBillModal({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const db = useDb()
  const { user } = useAuth()
  const recs = db.users.filter((u) => userHasRole(u, 'recommender'))
  const ex = sale.exhibitionId ? db.exhibitions.find((e) => e.id === sale.exhibitionId) : undefined
  // The bill's tagged recommender. Editable when there's more than one to pick
  // from — exhibition sale with 2+ rostered recommenders (the original bug:
  // first-save tag could be wrong), or walk-in / website with multiple active
  // recommenders globally. Single-rec exhibitions don't surface the field.
  const recommenderCandidates = ex ? ex.recommenderUserIds.map((id) => db.users.find((u) => u.id === id)).filter((u): u is NonNullable<typeof u> => !!u) : recs
  const swapAvailable = recommenderCandidates.length > 1
  const [billRecommenderUserId, setBillRecommenderUserId] = useState<ID>(sale.recommenderUserId ?? recommenderCandidates[0]?.id ?? '')
  const [lines, setLines] = useState<SaleLine[]>(sale.lines.map((l) => ({ ...l })))
  const [reason, setReason] = useState('')
  const [approverUserId, setApproverUserId] = useState(sale.recommenderUserId ?? recs[0]?.id ?? '')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')

  const setLine = (i: number, patch: Partial<SaleLine>) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch, lineTotal: (patch.unitPrice ?? l.unitPrice) * (patch.qty ?? l.qty) - (patch.discount ?? l.discount) } : l)))

  const swapRequested = billRecommenderUserId && billRecommenderUserId !== sale.recommenderUserId
  const submit = async () => {
    const r = await repo.editSale(sale.id, {
      lines,
      recommenderUserId: swapRequested ? billRecommenderUserId : undefined,
      reason,
      approverUserId,
      approverCode: code,
    }, user!.id)
    if (r.ok) onClose()
    else setErr(r.error ?? 'Failed')
  }

  return (
    <Modal open onClose={onClose} title={`Edit ${sale.billNo}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-danger" disabled={!reason || !code} onClick={submit}>Apply with approval</button>
    </>}>
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
        <ShieldCheck size={16} className="shrink-0" /> Bill edits require recommender approval. Every change is recorded in the immutable audit log.
      </div>
      {swapAvailable && (
        <Field label="Recommender on this bill" hint={ex ? `Must be rostered at ${ex.name}. Swap if the original tag was wrong — it drives commissions + per-recommender reports.` : 'Any active recommender can be tagged on walk-in / website bills.'}>
          <select className="input" value={billRecommenderUserId} onChange={(e) => setBillRecommenderUserId(e.target.value)}>
            {recommenderCandidates.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          {swapRequested && (
            <div className="mt-1 text-[11px] text-amber-700">Will swap from <strong>{userName(db, sale.recommenderUserId)}</strong> → <strong>{userName(db, billRecommenderUserId)}</strong>.</div>
          )}
        </Field>
      )}
      <div className="space-y-2 mb-3">
        {lines.map((l, i) => (
          <div key={l.id} className="grid grid-cols-12 gap-2 items-center">
            <div className="col-span-5 text-sm truncate">{l.title}</div>
            <input type="number" className="input col-span-3" value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: Number(e.target.value) })} />
            <input type="number" className="input col-span-3" value={l.discount} onChange={(e) => setLine(i, { discount: Number(e.target.value) })} />
            <div className="col-span-1 text-right text-xs tabular-nums">{inr(l.lineTotal)}</div>
          </div>
        ))}
      </div>
      <Field label="Reason for edit (required)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Approving recommender"><select className="input" value={approverUserId} onChange={(e) => setApproverUserId(e.target.value)}>{recs.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Secret approval code"><input type="password" className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="••••" /></Field>
      </div>
      {err && <div className="text-sm text-red-600">{err}</div>}
      {/* Secret-code hint is scoped to the logged-in user — surfaces their own
       *  code only when they're the picked Approving Recommender. This avoids
       *  leaking other people's codes to whoever happens to be at the screen
       *  (the founder was previously seeing every demo code laid out plainly).
       *  Other recommenders' codes are not viewable here — the operator has to
       *  know them, ask out-of-band, or look them up via the Users page. */}
      {approverUserId === user?.id && user?.secretCode && (
        <p className="text-[11px] text-ink-400 mt-1">Your code: <code className="font-semibold text-ink-600">{user.secretCode}</code></p>
      )}
    </Modal>
  )
}

// One row in the POS cart — encapsulates the discount mode toggle so the
// percentage path stays self-contained. The owner only sees a single
// `discount` (always absolute INR) plus the UI-only `discountMode` /
// `discountPct` fields on the line; this component keeps them in sync
// whenever qty, unit price, or the percentage changes.
//
// Exported so the Exhibition POS reuses the exact same UI — no duplication.
export function CartLineRow({ line, onChange, onRemove }: {
  line: { refKind: string; refId: string; title: string; qty: number; unitPrice: number; discount: number; discountMode: DiscountMode; discountPct: number }
  onChange: (patch: Partial<{ qty: number; unitPrice: number; discount: number; discountMode: DiscountMode; discountPct: number }>) => void
  onRemove: () => void
}) {
  const subtotal = line.unitPrice * line.qty
  const inrFromPct = (pct: number) => Math.round(subtotal * pct) / 100
  // Toggle ₹ ↔ %. Keep the absolute discount stable across the flip; just compute
  // the percentage equivalent (or vice versa) so the user sees consistent numbers.
  const toggleMode = () => {
    if (line.discountMode === 'inr') {
      const pct = subtotal > 0 ? Math.round((line.discount / subtotal) * 10000) / 100 : 0
      onChange({ discountMode: 'pct', discountPct: pct })
    } else {
      onChange({ discountMode: 'inr' })
    }
  }
  // In percent mode, the absolute discount is derived live from the typed pct.
  // In INR mode, the user just enters absolute rupees — pct is ignored.
  const onDiscountChange = (raw: string) => {
    const n = Number(raw)
    if (!Number.isFinite(n)) return
    if (line.discountMode === 'pct') {
      const pct = Math.max(0, Math.min(100, n))
      onChange({ discountPct: pct, discount: inrFromPct(pct) })
    } else {
      onChange({ discount: Math.max(0, n) })
    }
  }
  // If qty/price change while in % mode, the absolute discount must rebase so the
  // percentage relationship holds. (Same hook fires when discountPct changes.)
  // We deliberately recompute on render rather than via useEffect to avoid a
  // round-trip flash and keep the math obvious.
  const displayDiscount = line.discountMode === 'pct'
    ? line.discountPct
    : line.discount
  const computedAbsoluteDiscount = line.discountMode === 'pct' ? inrFromPct(line.discountPct) : line.discount
  // Owner stores the absolute INR even in % mode so the finalise call doesn't
  // need a separate normalisation step. Sync on render if it drifted (e.g. qty
  // bumped by the user) — fires only when the cached value is stale.
  if (line.discountMode === 'pct' && line.discount !== computedAbsoluteDiscount) {
    // setTimeout 0 to avoid setState-during-render warnings
    setTimeout(() => onChange({ discount: computedAbsoluteDiscount }), 0)
  }
  return (
    <div className="grid grid-cols-12 gap-2 items-center">
      <div className="col-span-5 min-w-0">
        <div className="text-sm font-medium truncate">{line.title}</div>
        <code className="text-[11px] text-ink-400">{line.refId.slice(0, 10)}</code>
      </div>
      <input type="number" min={1} className="input col-span-2" value={line.qty} disabled={line.refKind !== 'sku'} onChange={(e) => onChange({ qty: Number(e.target.value) })} />
      <input type="number" className="input col-span-2" value={line.unitPrice} onChange={(e) => onChange({ unitPrice: Number(e.target.value) })} />
      <div className="col-span-2 flex">
        <input
          type="number"
          min={0}
          max={line.discountMode === 'pct' ? 100 : undefined}
          step={line.discountMode === 'pct' ? '0.5' : '1'}
          className="input rounded-r-none border-r-0"
          value={displayDiscount || ''}
          onChange={(e) => onDiscountChange(e.target.value)}
          placeholder={line.discountMode === 'pct' ? '%' : '₹'}
          title={line.discountMode === 'pct' ? `≈ ₹${computedAbsoluteDiscount.toFixed(0)} off this line` : undefined}
        />
        <button
          type="button"
          onClick={toggleMode}
          className={`rounded-r-xl border border-l-0 border-ink-200 px-2 text-xs font-semibold shrink-0 ${line.discountMode === 'pct' ? 'bg-brand-50 text-brand-700' : 'bg-ink-50 text-ink-600'}`}
          title="Toggle absolute / percentage"
        >
          {line.discountMode === 'pct' ? '%' : '₹'}
        </button>
      </div>
      <button className="col-span-1 text-ink-400 hover:text-red-600 grid place-items-center" onClick={onRemove}><Trash2 size={15} /></button>
    </div>
  )
}

// Read-only channel badge — used in the Bills list rows and the invoice page so
// the channel is glanceable. Keep colour scheme consistent so a quick eye scan
// across mixed channels (e.g. founder skimming reports) is fast.
export function ChannelTag({ channel }: { channel: SaleChannel }) {
  const meta: Record<SaleChannel, { label: string; cls: string; icon: React.ReactNode }> = {
    walk_in: { label: 'Walk-in', cls: 'bg-sky-100 text-sky-700', icon: <Store size={11} /> },
    website: { label: 'Website', cls: 'bg-violet-100 text-violet-700', icon: <Globe size={11} /> },
    exhibition: { label: 'Exhibition', cls: 'bg-emerald-100 text-emerald-700', icon: <Tent size={11} /> },
  }
  const m = meta[channel]
  return <Chip className={m.cls}>{m.icon} {m.label}</Chip>
}

// Three-option channel chip used in the POS NewSale flow. Visual parity with
// the other primary picker chips in the app; active state gets the brand fill
// so it's instantly obvious which channel the bill will be tagged with.
function ChannelChip({ active, icon, title, sub, onClick }: { active: boolean; icon: React.ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border px-3 py-2.5 text-left transition flex items-start gap-2 ${active ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-ink-200 bg-white text-ink-700 hover:border-ink-300'}`}
    >
      <div className={`grid place-items-center rounded-lg h-8 w-8 shrink-0 ${active ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-600'}`}>{icon}</div>
      <div className="min-w-0">
        <div className="font-semibold text-sm leading-tight">{title}</div>
        <div className="text-[11px] text-ink-500 mt-0.5 leading-tight">{sub}</div>
      </div>
    </button>
  )
}

export function Row({ label, value, bold, tone }: { label: string; value: React.ReactNode; bold?: boolean; tone?: 'good' | 'bad' }) {
  return (
    <div className="flex items-center justify-between py-0.5 text-sm">
      <span className="text-ink-500">{label}</span>
      <span className={`tabular-nums ${bold ? 'font-bold text-base text-ink-900' : ''} ${tone === 'bad' ? 'text-red-600 font-semibold' : tone === 'good' ? 'text-emerald-600' : 'text-ink-800'}`}>{value}</span>
    </div>
  )
}
