import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Combine, Plus, Unlink, ScanLine, Printer, Eye, MapPin } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState } from '@/components/ui'
import { COMBINATION_STATE_META, BEAD_STATE_META } from '@/lib/stateMachine'
import { inr, formatDate, formatDateTime } from '@/lib/format'
import { productPrefix, buildProductBarcode, barcodeDataUrl } from '@/lib/barcode'
import { userName, locationName, standaloneProducts, combinationPrice } from '@/lib/selectors'
import { beadMatches, findBeadByScan } from '@/lib/search'
import type { Combination, CombinationType, ID } from '@/lib/types'

const TYPES: { v: CombinationType; label: string }[] = [
  { v: 'combination', label: 'Spiritual Combination' },
  { v: 'mala', label: 'Ready-made Mala' },
  { v: 'saraswati_bandh', label: 'Saraswati Bandh' },
  { v: 'rashtra_bandh', label: 'Rashtra Bandh' },
  { v: 'custom', label: 'Custom' },
]

// Print a barcode + price label for a standalone product (no certificate — label only).
function printLabel(title: string, barcode: string, price: number) {
  const img = barcodeDataUrl(barcode)
  const w = window.open('', '_blank', 'width=420,height=340')
  if (!w) { alert('Allow pop-ups to print the label.'); return }
  w.document.write(`<html><head><title>${title}</title></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:20px;margin:0"><div style="font-weight:600;font-size:15px">${title}</div><img src="${img}" style="max-width:100%;margin:10px 0"/><div style="font-size:22px;font-weight:800">₹${price.toLocaleString('en-IN')}</div></body></html>`)
  w.document.close(); w.focus(); setTimeout(() => w.print(), 250)
}

export default function Combinations() {
  const db = useDb()
  const { user } = useAuth()
  const [buildProduct, setBuildProduct] = useState(false)
  const [buildCustom, setBuildCustom] = useState(false)
  const [view, setView] = useState<Combination | null>(null)
  const [breakCombo, setBreakCombo] = useState<Combination | null>(null)
  // Broken products are historical — they don't belong in the active "what can I
  // sell / break" workspace. Hide them by default and surface a toggle so the
  // founder can review without flooding the active grid. Mirrors the Exhibitions
  // list's "Show closed" pattern. Full broken-product report lives in Reports.
  const [showBroken, setShowBroken] = useState(false)
  const allSorted = useMemo(() => [...db.combinations].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db.combinations])
  const brokenCount = allSorted.filter((c) => c.state === 'broken').length
  const combos = showBroken ? allSorted : allSorted.filter((c) => c.state !== 'broken')

  return (
    <div>
      <PageHeader
        title="Products & Combinations"
        subtitle="Build standalone products (Bandhs) from individual certified beads — each gets its own scannable barcode and price. Breakable back into component beads."
        actions={<div className="flex items-center gap-2">
          {brokenCount > 0 && (
            <button className={`chip border ${showBroken ? 'border-rose-400 bg-rose-50 text-rose-700' : 'border-ink-200 text-ink-600 hover:border-brand-400'}`} onClick={() => setShowBroken((s) => !s)}>
              {showBroken ? 'Hide' : 'Show'} broken ({brokenCount})
            </button>
          )}
          <button className="btn-ghost" onClick={() => setBuildCustom(true)}><Plus size={16} /> Custom combination</button>
          <button className="btn-primary" onClick={() => setBuildProduct(true)}><Plus size={16} /> Create product</button>
        </div>}
      />

      {combos.length === 0 ? (
        <Card><EmptyState icon={<Combine size={22} />} title="No products yet" hint="Create a standalone product (e.g. Saraswati Bandh) from sellable beads." /></Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {combos.map((c) => {
            const meta = COMBINATION_STATE_META[c.state]
            const price = combinationPrice(db, c)
            const isStandalone = !!c.barcode
            return (
              <Card key={c.id} className="p-4">
                <div className="flex items-start justify-between">
                  <code className="text-sm font-semibold text-brand-700">{c.code}</code>
                  <Chip className={meta.chip}>{meta.label}</Chip>
                </div>
                <div className="font-semibold text-ink-900 mt-1.5">{c.title}</div>
                {c.barcode && (
                  <div className="flex items-center gap-1.5 mt-1">
                    <code className="text-[11px] text-ink-500">{c.barcode}</code>
                    <button className="text-ink-400 hover:text-brand-600" title="Print barcode + price label" onClick={() => printLabel(c.title, c.barcode!, price)}><Printer size={13} /></button>
                  </div>
                )}
                <div className="text-xs text-ink-500 mt-0.5">{c.componentBeadIds.length} components · by {userName(db, c.createdByUserId ?? c.makerUserId)} · {formatDate(c.createdAt)}</div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {c.componentBeadIds.map((bid) => {
                    const b = db.beads.find((x) => x.id === bid)
                    return <Chip key={bid} className="bg-ink-100 text-ink-600">{b ? `${b.mukhi}M` : '?'}</Chip>
                  })}
                </div>
                <div className="flex items-center justify-between mt-3">
                  <div className="text-lg font-bold tabular-nums">{inr(price)}</div>
                  <div className="flex items-center gap-1">
                    <button className="btn-ghost text-sm" onClick={() => setView(c)}><Eye size={14} /> View</button>
                    {c.state !== 'broken' && c.state !== 'sold' && <button className="btn-ghost text-sm" onClick={() => setBreakCombo(c)}><Unlink size={14} /> Break</button>}
                  </div>
                </div>
                {c.brokenInfo && <div className="text-xs text-rose-600 mt-2 italic">Broken: {c.brokenInfo.reason}</div>}
                {isStandalone && c.state !== 'broken' && <div className="text-[11px] text-ink-400 mt-1">Scan the barcode at POS for the live price.</div>}
              </Card>
            )
          })}
        </div>
      )}

      {buildProduct && <ProductBuildModal onClose={() => setBuildProduct(false)} actor={user!.id} />}
      {buildCustom && <BuildModal onClose={() => setBuildCustom(false)} actor={user!.id} />}
      {view && <ViewModal combo={view} onClose={() => setView(null)} />}
      {breakCombo && <BreakModal combo={breakCombo} actor={user!.id} onClose={() => setBreakCombo(null)} />}
    </div>
  )
}

// Build a standalone product: pick the catalog product, scan/select the individual
// component beads, preview the barcode, create. New barcode + price label, no certificate.
function ProductBuildModal({ onClose, actor }: { onClose: () => void; actor: string }) {
  const db = useDb()
  const products = standaloneProducts(db)
  const stores = db.locations.filter((l) => ['retail_store', 'warehouse', 'founder_store'].includes(l.type) && l.active)
  const mainStore = db.locations.find((l) => l.code === 'MUM') ?? stores[0]
  const [skuId, setSkuId] = useState(products[0]?.id ?? '')
  const [selected, setSelected] = useState<ID[]>([])
  const [scan, setScan] = useState('')
  const [dest, setDest] = useState(mainStore?.id ?? '')
  const [err, setErr] = useState('')

  const sku = db.skus.find((s) => s.id === skuId)
  const available = db.beads.filter((b) => b.state === 'sellable' && !b.combinationId)
  const seq = db.combinations.filter((c) => c.barcode).length + 1
  const skuCategory = sku?.category === 'bandh' || sku?.category === 'combination' || sku?.category === 'mala' ? sku.category : 'custom'
  const barcodePreview = sku ? buildProductBarcode(productPrefix(sku.title, skuCategory), seq) : '—'

  const toggle = (id: ID) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const addScan = () => {
    if (!scan.trim()) return
    const hit = findBeadByScan(available, scan) ?? available.find((b) => beadMatches(db, b, scan))
    if (!hit) { setErr(`No free sellable bead matches “${scan}”.`); return }
    if (!selected.includes(hit.id)) setSelected((s) => [...s, hit.id])
    setScan(''); setErr('')
  }

  const create = async () => {
    if (!sku) return
    const r = await repo.createStandaloneProduct({ skuId: sku.id, componentBeadIds: selected, toLocationId: dest || undefined }, actor)
    if ('error' in r) { setErr(r.error ?? 'Could not create product.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} wide title="Create standalone product" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!sku || selected.length === 0} onClick={create}>Create · {sku ? inr(sku.basePrice) : ''}</button>
    </>}>
      {products.length === 0 ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-3 py-2">No standalone products defined. Add one in <strong>Catalog → Products</strong> (category <em>bandh</em>, <em>combination</em>, or <em>mala</em>) first.</div>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Standalone product">
              <select className="input" value={skuId} onChange={(e) => setSkuId(e.target.value)}>
                {products.map((p) => <option key={p.id} value={p.id}>{p.title} — {inr(p.basePrice)}</option>)}
              </select>
            </Field>
            <Field label="Send finished product to" hint="Default: Mumbai Main Store">
              <select className="input" value={dest} onChange={(e) => setDest(e.target.value)}>
                {stores.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>
          </div>
          {sku?.description && <div className="rounded-xl bg-ink-50 text-ink-500 text-xs px-3 py-2">Suggested composition: <strong className="text-ink-700">{sku.description}</strong></div>}

          <div className="grid sm:grid-cols-2 gap-2 mt-1">
            <Field label="Generated barcode (preview)"><input className="input bg-ink-50 font-mono text-ink-600" value={barcodePreview} disabled /></Field>
            <Field label="Price (fixed, scannable)"><input className="input bg-ink-50 font-semibold text-ink-700" value={sku ? inr(sku.basePrice) : ''} disabled /></Field>
          </div>

          {/* Scan / select component beads */}
          <Field label="Scan a bead barcode to add">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input className="input pl-9" placeholder="Scan / type a sellable bead barcode…" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addScan() } }} />
              </div>
              <button className="btn-ghost" onClick={addScan}>Add</button>
            </div>
          </Field>
          {err && <div className="text-xs text-red-600 -mt-1">{err}</div>}

          <Field label={`Component beads (${selected.length} selected)`}>
            <div className="max-h-52 overflow-y-auto rounded-xl border border-ink-100 divide-y divide-ink-100">
              {available.length === 0 && <div className="p-3 text-sm text-ink-400">No free sellable beads available.</div>}
              {available.map((b) => (
                <label key={b.id} className={`flex items-center gap-2 px-3 py-2 text-sm cursor-pointer ${selected.includes(b.id) ? 'bg-brand-50' : 'hover:bg-ink-50'}`}>
                  <input type="checkbox" checked={selected.includes(b.id)} onChange={() => toggle(b.id)} />
                  <code className="font-medium">{b.barcode}</code>
                  <span className="text-ink-500">{b.mukhi}M · {b.sizeTier}</span>
                  <span className="ml-auto tabular-nums text-ink-600">{inr(b.price ?? 0)}</span>
                </label>
              ))}
            </div>
          </Field>
        </>
      )}
    </Modal>
  )
}

// View a product: show each component bead's parameters (from its own certificate).
function ViewModal({ combo, onClose }: { combo: Combination; onClose: () => void }) {
  const db = useDb()
  const price = combinationPrice(db, combo)
  return (
    <Modal open onClose={onClose} wide title={combo.title} footer={<>
      {combo.barcode && combo.state !== 'broken' && <button className="btn-ghost mr-auto" onClick={() => printLabel(combo.title, combo.barcode!, price)}><Printer size={15} /> Print label</button>}
      <button className="btn-primary" onClick={onClose}>Close</button>
    </>}>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4 text-sm">
        <Info label="Code" value={combo.code} />
        <Info label="Barcode" value={combo.barcode ?? '—'} />
        <Info label="Price" value={inr(price)} />
        <Info label="Components" value={String(combo.componentBeadIds.length)} />
        <Info label="Created by" value={userName(db, combo.createdByUserId ?? combo.makerUserId)} />
        <Info label="Created on" value={formatDate(combo.createdAt)} />
      </div>

      {/* Where did each component go after break — only when this product was broken.
          Reads each bead's CURRENT state + location so the founder can see the live
          fate of the components (sold / converted / still on-site / returned to Mumbai),
          with a one-click Bead Passport link for the full journey. */}
      {combo.state === 'broken' && combo.brokenInfo && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/40 p-3">
          <div className="text-sm font-semibold text-ink-900 mb-1 flex items-center gap-1.5">
            <Unlink size={14} className="text-rose-600" /> Where did each component go?
          </div>
          <div className="text-[11px] text-ink-500 mb-2">
            Broken by <strong className="text-ink-700">{userName(db, combo.brokenInfo.brokenByUserId)}</strong> on {formatDateTime(combo.brokenInfo.at)} — "{combo.brokenInfo.reason}"
          </div>
          <div className="rounded-lg bg-white border border-ink-100 divide-y divide-ink-100">
            {combo.componentBeadIds.map((bid) => {
              const b = db.beads.find((x) => x.id === bid)
              if (!b) return <div key={bid} className="px-3 py-2 text-sm text-ink-400">Missing bead {bid}</div>
              const meta = BEAD_STATE_META[b.state]
              const sale = b.soldSaleId ? db.sales.find((s) => s.id === b.soldSaleId) : undefined
              return (
                <div key={bid} className="px-3 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
                  <code className="text-xs font-semibold text-ink-800">{b.barcode}</code>
                  <span className="text-xs text-ink-500">{b.mukhi}M · {b.sizeTier}</span>
                  <Chip className={meta.chip}>{meta.label}</Chip>
                  <span className="text-xs text-ink-600 flex items-center gap-1"><MapPin size={11} className="text-ink-400" /> {locationName(db, b.locationId)}</span>
                  {sale && <span className="text-[11px] text-ink-500">via <Link to={`/bills/${sale.id}`} className="font-medium text-brand-700 hover:underline">{sale.billNo}</Link></span>}
                  <Link to={`/reports`} state={{ passport: b.barcode }} className="ml-auto text-[11px] text-brand-700 hover:underline">View passport →</Link>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="label">Component beads &amp; their certified parameters</div>
      <div className="rounded-xl border border-ink-100 divide-y divide-ink-100">
        {combo.componentBeadIds.map((bid) => {
          const b = db.beads.find((x) => x.id === bid)
          const cert = b ? db.certificates.find((c) => c.id === b.certificateId) : undefined
          if (!b) return <div key={bid} className="px-3 py-2 text-sm text-ink-400">Missing bead {bid}</div>
          const p = cert?.params
          return (
            <div key={bid} className="px-3 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <code className="text-xs font-semibold text-ink-800">{b.barcode}</code>
                <span className="text-ink-600">{b.mukhi} Mukhi · {b.sizeTier}</span>
                {cert && <span className="text-[11px] text-ink-400">cert {cert.certNo}</span>}
              </div>
              {p && (
                <div className="text-[11px] text-ink-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                  {p.authentication && <span>Auth: {p.authentication}</span>}
                  {p.origin && <span>Origin: {p.origin}</span>}
                  {p.shape && <span>Shape: {p.shape}</span>}
                  {p.weightGrams != null && <span>Weight: {p.weightGrams} g</span>}
                  {p.specifications && <span>Spec: {p.specifications}</span>}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><div className="text-xs text-ink-400">{label}</div><div className="text-ink-800 font-medium break-words">{value}</div></div>
}

// Ad-hoc combination builder (malas / spiritual combinations — kept for non-catalog items).
function BuildModal({ onClose, actor }: { onClose: () => void; actor: string }) {
  const db = useDb()
  const available = db.beads.filter((b) => b.state === 'sellable' && !b.combinationId)
  const [selected, setSelected] = useState<ID[]>([])
  const [title, setTitle] = useState('')
  const [type, setType] = useState<CombinationType>('combination')
  const [price, setPrice] = useState(0)
  const maker = db.users.find((u) => u.role === 'mala_maker')

  const toggle = (id: ID) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const suggested = selected.reduce((s, id) => s + (db.beads.find((b) => b.id === id)?.price ?? 0), 0)
  const seq = db.combinations.filter((c) => c.barcode).length + 1
  // The Custom-combination flow has no SKU, so the type the operator picks
  // (combination / mala / etc.) drives the category letter. Anything outside
  // the assembled-product set falls back to 'custom' (X).
  const category = type === 'combination' || type === 'mala' ? type : 'custom'
  const barcodePreview = title.trim() ? buildProductBarcode(productPrefix(title, category), seq) : '—'

  return (
    <Modal open onClose={onClose} wide title="Custom combination" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!title || selected.length === 0} onClick={async () => { try { await repo.createCombination({ title, type, componentBeadIds: selected, makerUserId: maker?.id, price: price || suggested, locationId: db.beads.find((b) => b.id === selected[0])!.locationId }, actor); onClose() } catch (e) { alert(e instanceof Error ? e.message : 'Failed to assemble combination.') } }}>Assemble · {inr(price || suggested)}</button>
    </>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Wealth & Protection Combination" /></Field>
        <Field label="Type"><select className="input" value={type} onChange={(e) => setType(e.target.value as CombinationType)}>{TYPES.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}</select></Field>
      </div>
      <Field label="Generated barcode (preview)" hint="Printable price label — first 3 letters of the title"><input className="input bg-ink-50 font-mono text-ink-600" value={barcodePreview} disabled /></Field>
      <Field label={`Components (${selected.length} selected · suggested ${inr(suggested)})`}>
        <div className="max-h-56 overflow-y-auto rounded-xl border border-ink-100 divide-y divide-ink-100">
          {available.length === 0 && <div className="p-3 text-sm text-ink-400">No free sellable beads available.</div>}
          {available.map((b) => (
            <label key={b.id} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-ink-50 cursor-pointer">
              <input type="checkbox" checked={selected.includes(b.id)} onChange={() => toggle(b.id)} />
              <code className="font-medium">{b.barcode}</code>
              <span className="text-ink-500">{b.mukhi}M · {b.sizeTier}</span>
              <span className="ml-auto tabular-nums text-ink-600">{inr(b.price ?? 0)}</span>
            </label>
          ))}
        </div>
      </Field>
      <Field label="Combination price (blank = sum of components)"><input type="number" className="input" value={price || ''} onChange={(e) => setPrice(Number(e.target.value))} placeholder={String(suggested)} /></Field>
    </Modal>
  )
}

function BreakModal({ combo, actor, onClose }: { combo: Combination; actor: string; onClose: () => void }) {
  const db = useDb()
  const [reason, setReason] = useState('')
  const isStandalone = !!combo.barcode

  // Standalone products break simply: every component repacks with its own certificate
  // and returns to the Mumbai store as an individually sellable product.
  if (isStandalone) {
    return (
      <Modal open onClose={onClose} title={`Break ${combo.title}`} footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-danger" onClick={async () => { const r = await repo.breakStandaloneProduct(combo.id, actor, reason || undefined); if (!r.ok) alert(r.error ?? 'Could not break product.'); else onClose() }}>Break &amp; repack</button>
      </>}>
        <p className="text-sm text-ink-600 mb-3">Breaking this product retires its barcode. The {combo.componentBeadIds.length} component beads keep their own certificates and return to the <strong>Mumbai Main Store</strong> as individually sellable products.</p>
        <div className="space-y-1.5 mb-3">
          {combo.componentBeadIds.map((bid) => {
            const b = db.beads.find((x) => x.id === bid)
            return (
              <div key={bid} className="flex items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 text-sm">
                <code className="font-medium">{b?.barcode}</code>
                <span className="text-ink-500">{b?.mukhi}M · {b?.sizeTier}</span>
                <Chip className="ml-auto bg-emerald-100 text-emerald-700">→ sellable</Chip>
              </div>
            )
          })}
        </div>
        <Field label="Reason (optional)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer wanted single beads" /></Field>
      </Modal>
    )
  }

  // Ad-hoc combinations keep the per-component disposition flow.
  const [returned, setReturned] = useState<ID[]>(combo.componentBeadIds)
  const [sold, setSold] = useState<ID[]>([])
  const pending = combo.componentBeadIds.filter((b) => !returned.includes(b) && !sold.includes(b))
  const cycle = (id: ID) => {
    if (returned.includes(id)) { setReturned((r) => r.filter((x) => x !== id)); setSold((s) => [...s, id]) }
    else if (sold.includes(id)) { setSold((s) => s.filter((x) => x !== id)) }
    else { setReturned((r) => [...r, id]) }
  }

  return (
    <Modal open onClose={onClose} title={`Break ${combo.code}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-danger" disabled={!reason} onClick={async () => { try { await repo.breakCombination(combo.id, { reason, returnedBeadIds: returned, soldBeadIds: sold }, actor); onClose() } catch (e) { alert(e instanceof Error ? e.message : 'Could not break combination.') } }}>Confirm break</button>
    </>}>
      <Field label="Reason for breaking (required)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer wanted single bead only" /></Field>
      <div className="label">Component disposition (tap to cycle: Return → Sold → Pending)</div>
      <div className="space-y-1.5">
        {combo.componentBeadIds.map((bid) => {
          const b = db.beads.find((x) => x.id === bid)
          const tag = returned.includes(bid) ? ['Returned to stock', 'bg-emerald-100 text-emerald-700'] : sold.includes(bid) ? ['Sold separately', 'bg-ink-200 text-ink-700'] : ['Pending', 'bg-amber-100 text-amber-700']
          return (
            <button key={bid} onClick={() => cycle(bid)} className="w-full flex items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 text-sm hover:bg-ink-50">
              <code className="font-medium">{b?.barcode}</code>
              <span className="text-ink-500">{b?.mukhi}M</span>
              <Chip className={`ml-auto ${tag[1]}`}>{tag[0]}</Chip>
            </button>
          )
        })}
      </div>
      {pending.length > 0 && <p className="text-xs text-amber-600 mt-2">{pending.length} component(s) pending — tracked as reusable inventory awaiting decision.</p>}
    </Modal>
  )
}
