import { useState } from 'react'
import { Tags, Plus, ArrowRightCircle, Ruler, Pencil } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState, Tabs } from '@/components/ui'
import { inr } from '@/lib/format'
import { productPrefix } from '@/lib/barcode'
import { isIndividuallyPriced } from '@/lib/selectors'
import type { ProductCategory, Bead, SizeGrade, SKU } from '@/lib/types'

const CATS: ProductCategory[] = ['single', 'combination', 'mala', 'bandh', 'loose']

export default function Catalog() {
  const db = useDb()
  const { user } = useAuth()
  const [tab, setTab] = useState<'skus' | 'productize' | 'grades' | 'pricing'>('skus')
  const [newSku, setNewSku] = useState(false)
  const [productizeBead, setProductizeBead] = useState<Bead | null>(null)
  const [gradeModal, setGradeModal] = useState<{ grade?: SizeGrade } | null>(null)
  const [editSkuItem, setEditSkuItem] = useState<SKU | null>(null)

  const certified = db.beads.filter((b) => b.state === 'certified')
  const grades = [...db.sizeGrades].sort((a, b) => a.order - b.order)
  const individualBeads = db.beads.filter((b) => isIndividuallyPriced(db, b) && !['archived', 'sold'].includes(b.state)).sort((a, b) => Number(!!a.price) - Number(!!b.price))

  return (
    <div>
      <PageHeader
        title="Catalog & Pricing"
        subtitle="Sellable SKUs, pricing tiers, size-grade master, and turning certified beads into products."
        actions={tab === 'skus' ? <button className="btn-primary" onClick={() => setNewSku(true)}><Plus size={16} /> New SKU</button>
          : tab === 'grades' ? <button className="btn-primary" onClick={() => setGradeModal({})}><Plus size={16} /> Add grade</button> : undefined}
      />
      <Tabs tabs={[{ id: 'skus', label: 'Products', count: db.skus.length }, { id: 'productize', label: 'Productize', count: certified.length }, { id: 'grades', label: 'Size grades', count: db.sizeGrades.length }, { id: 'pricing', label: 'Individual pricing', count: individualBeads.length }]} active={tab} onChange={setTab} />

      {tab === 'pricing' && (
        <div>
          <div className="rounded-xl bg-ink-50 text-ink-500 text-xs px-3 py-2 mb-3">Individually-priced beads (rare items). Each is priced per piece — typically by <strong>diameter</strong>. Set or update a price anytime; the barcode never changes and the new price reflects everywhere live.</div>
          {individualBeads.filter((b) => !b.price).length > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 mb-3">{individualBeads.filter((b) => !b.price).length} bead{individualBeads.filter((b) => !b.price).length === 1 ? '' : 's'} still need pricing — sorted to the top of the list.</div>
          )}
          {individualBeads.length === 0 ? (
            <Card><EmptyState icon={<Tags size={22} />} title="No individually-priced beads" hint="Beads of products marked 'individually priced' appear here to set their price." /></Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
                <div className="col-span-4">Barcode</div><div className="col-span-3">Product</div><div className="col-span-2">Specification</div><div className="col-span-3 text-right">Price</div>
              </div>
              <div className="divide-y divide-ink-100">
                {individualBeads.map((b) => <PricingRow key={b.id} beadId={b.id} actor={user!.id} />)}
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === 'grades' && (
        <div>
          <div className="rounded-xl bg-ink-50 text-ink-500 text-xs px-3 py-2 mb-3">Size grades define the saleable variants and the <strong>code used in the certificate barcode</strong> (e.g. Large → <code>L</code> gives <code>RUD1ML20260500001</code>).</div>
          {grades.length === 0 ? (
            <Card><EmptyState icon={<Ruler size={22} />} title="No size grades yet" hint="Add grades like Small, Large, XL." action={<button className="btn-primary" onClick={() => setGradeModal({})}>Add grade</button>} /></Card>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {grades.map((g) => {
                const inUse = db.beads.filter((b) => b.sizeTier === g.name).length
                return (
                  <Card key={g.id} className="p-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-semibold text-ink-900">{g.name}</div>
                        <code className="text-xs font-bold text-brand-600">{g.code}</code>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {!g.active && <Chip className="bg-ink-100 text-ink-500">inactive</Chip>}
                        <button className="text-ink-400 hover:text-brand-600" onClick={() => setGradeModal({ grade: g })}><Pencil size={15} /></button>
                      </div>
                    </div>
                    <div className="text-[11px] text-ink-400 mt-2">{inUse} product{inUse !== 1 ? 's' : ''} use this grade</div>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'skus' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {db.skus.map((s) => {
            const live = db.beads.filter((b) => b.skuId === s.id && b.state === 'sellable').length
            return (
              <Card key={s.id} className="p-4">
                <div className="flex items-start justify-between">
                  <code className="text-sm font-semibold text-brand-700">{s.sku}</code>
                  <div className="flex items-center gap-1.5">
                    {s.mukhi != null && s.mukhi >= 14 && <Chip className="bg-amber-100 text-amber-700">High Value</Chip>}
                    <Chip className="bg-ink-100 text-ink-600 capitalize">{s.category}</Chip>
                    <button className="text-ink-400 hover:text-brand-600" title="Edit price / title" onClick={() => setEditSkuItem(s)}><Pencil size={15} /></button>
                  </div>
                </div>
                <div className="font-semibold text-ink-900 mt-1.5">{s.title}</div>
                <div className="text-xs text-ink-400 mt-0.5">{s.mukhi ? `${s.mukhi} Mukhi` : s.varietyName ? s.varietyName : 'Any'}{s.sizeTier && s.sizeTier !== 'Twin' ? ` · ${s.sizeTier}` : ''}{s.active ? '' : ' · inactive'}</div>
                <div className="flex items-center justify-between mt-3">
                  <div className="text-lg font-bold tabular-nums">{inr(s.basePrice)}</div>
                  <Chip className="bg-emerald-100 text-emerald-700">{live} in stock</Chip>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {tab === 'productize' && (
        certified.length === 0 ? (
          <Card><EmptyState icon={<Tags size={22} />} title="Nothing to productize" hint="Newly certified beads appear here to assign a SKU and price." /></Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {certified.map((b) => (
              <Card key={b.id} className="p-4">
                <code className="text-sm font-semibold">{b.barcode}</code>
                <div className="text-sm text-ink-600 mt-1">{b.mukhi} Mukhi · {b.sizeTier}</div>
                <button className="btn-primary w-full mt-3" onClick={() => setProductizeBead(b)}><ArrowRightCircle size={15} /> Make sellable</button>
              </Card>
            ))}
          </div>
        )
      )}

      {newSku && <NewSkuModal onClose={() => setNewSku(false)} actor={user!.id} />}
      {productizeBead && <ProductizeModal bead={productizeBead} actor={user!.id} onClose={() => setProductizeBead(null)} />}
      {gradeModal && <GradeModal grade={gradeModal.grade} actor={user!.id} onClose={() => setGradeModal(null)} />}
      {editSkuItem && <EditSkuModal sku={editSkuItem} actor={user!.id} onClose={() => setEditSkuItem(null)} />}
    </div>
  )
}

function PricingRow({ beadId, actor }: { beadId: string; actor: string }) {
  const db = useDb()
  const bead = db.beads.find((b) => b.id === beadId)
  const [draft, setDraft] = useState('')
  if (!bead) return null
  const cert = db.certificates.find((c) => c.id === bead.certificateId)
  const spec = cert?.params.specifications
  return (
    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 px-4 py-2.5 items-center text-sm">
      <code className="sm:col-span-4 text-xs font-semibold text-ink-800">{bead.barcode}</code>
      <div className="sm:col-span-3 text-ink-600">{bead.mukhi} Mukhi · {bead.sizeTier}</div>
      <div className="sm:col-span-2 text-ink-500">{spec || '—'}</div>
      <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
        <input type="number" min={0} className="input w-28 text-sm text-right" placeholder={bead.price ? String(bead.price) : 'pending'} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className="btn-primary text-xs" disabled={draft === ''} onClick={() => { repo.setBeadPrice(bead.id, Number(draft) || 0, actor); setDraft('') }}>{bead.price ? 'Update' : 'Set'}</button>
      </div>
    </div>
  )
}

function EditSkuModal({ sku, actor, onClose }: { sku: SKU; actor: string; onClose: () => void }) {
  const [title, setTitle] = useState(sku.title)
  const [basePrice, setBasePrice] = useState(sku.basePrice)
  const [active, setActive] = useState(sku.active)
  const [individuallyPriced, setIndividuallyPriced] = useState(sku.individuallyPriced ?? false)
  return (
    <Modal open onClose={onClose} title={`Edit price — ${sku.sku}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" onClick={async () => { try { await repo.updateSku(sku.id, { title, basePrice, active, individuallyPriced }, actor); onClose() } catch (e) { alert(e instanceof Error ? e.message : 'Failed to save SKU.') } }}>Save</button>
    </>}>
      <div className="rounded-xl bg-ink-50 text-ink-500 text-xs px-3 py-2 mb-3">Editing the price updates it <strong>live</strong> everywhere this product is used (price stickers, POS scan) — no re-barcoding.</div>
      <Field label="Product title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={individuallyPriced ? 'Default / suggested price (₹)' : 'Price (₹)'}><input type="number" min={0} className="input" value={basePrice} onChange={(e) => setBasePrice(Number(e.target.value))} /></Field>
        <Field label="Active"><label className="flex items-center gap-2 text-sm text-ink-600 mt-2"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Sellable</label></Field>
      </div>
      <label className="flex items-start gap-2 text-sm text-ink-700 mt-2"><input type="checkbox" className="mt-0.5" checked={individuallyPriced} onChange={(e) => setIndividuallyPriced(e.target.checked)} /> <span><strong>Individually priced</strong> — each bead is priced per piece by the super admin (e.g. by diameter), not a single fixed price. Use for rare items (14 Mukhi, 1 Mukhi…).</span></label>
    </Modal>
  )
}

function GradeModal({ grade, actor, onClose }: { grade?: SizeGrade; actor: string; onClose: () => void }) {
  const [name, setName] = useState(grade?.name ?? '')
  const [code, setCode] = useState(grade?.code ?? '')
  const [active, setActive] = useState(grade?.active ?? true)
  const [err, setErr] = useState('')

  const submit = async () => {
    try {
      if (grade) await repo.updateSizeGrade(grade.id, { name, code, active }, actor)
      else await repo.createSizeGrade({ name, code }, actor)
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save grade.')
    }
  }
  const remove = async () => {
    if (!grade || !confirm(`Delete grade “${grade.name}”?`)) return
    const r = await repo.deleteSizeGrade(grade.id, actor)
    if (r.ok) onClose(); else setErr(r.error ?? 'Could not delete.')
  }

  return (
    <Modal open onClose={onClose} title={grade ? `Edit grade — ${grade.name}` : 'Add size grade'} footer={<>
      {grade && <button className="btn-danger mr-auto" onClick={remove}>Delete</button>}
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!name.trim() || !code.trim()} onClick={submit}>{grade ? 'Save' : 'Add grade'}</button>
    </>}>
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 mb-3">{err}</div>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Grade name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Large" /></Field>
        <Field label="Barcode code" hint="Segment used in the certificate barcode (e.g. L, XLC, SXLC)"><input className="input font-mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="L" /></Field>
      </div>
      {grade && <label className="flex items-center gap-2 text-sm text-ink-600 mt-3"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active (selectable for new products)</label>}
    </Modal>
  )
}

function NewSkuModal({ onClose, actor }: { onClose: () => void; actor: string }) {
  const db = useDb()
  const grades = [...db.sizeGrades].filter((g) => g.active).sort((a, b) => a.order - b.order)
  const [sku, setSku] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<ProductCategory>('single')
  const [mukhi, setMukhi] = useState(5)
  const [sizeTier, setSizeTier] = useState<string>(grades[0]?.name ?? 'Regular')
  const [basePrice, setBasePrice] = useState(550)
  const [individuallyPriced, setIndividuallyPriced] = useState(false)
  const isSingle = category === 'single'

  return (
    <Modal open onClose={onClose} title="New SKU" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!sku || !title} onClick={async () => { try { await repo.createSku({ sku, title, description: description || undefined, category, mukhi: isSingle ? mukhi : undefined, sizeTier: isSingle ? sizeTier : undefined, basePrice, individuallyPriced: isSingle && individuallyPriced }, actor); onClose() } catch (e) { alert(e instanceof Error ? e.message : 'Failed to create SKU.') } }}>Create SKU</button>
    </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="SKU code"><input className="input" value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} placeholder={isSingle ? 'RUD-7M-XL' : 'RUD-BANDH-SARASWATI'} /></Field>
        <Field label="Category"><select className="input capitalize" value={category} onChange={(e) => setCategory(e.target.value as ProductCategory)}>{CATS.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
      </div>
      <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={isSingle ? '7 Mukhi Rudraksha — XL' : 'Saraswati Bandh'} /></Field>
      <Field label="Description"><textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      {isSingle ? (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Mukhi"><select className="input" value={mukhi} onChange={(e) => setMukhi(Number(e.target.value))}>{Array.from({ length: 21 }, (_, n) => n + 1).map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
          <Field label="Size"><select className="input" value={sizeTier} onChange={(e) => setSizeTier(e.target.value)}>{grades.map((g) => <option key={g.id} value={g.name}>{g.name}</option>)}</select></Field>
          <Field label={individuallyPriced ? 'Default price' : 'Base price'}><input type="number" className="input" value={basePrice} onChange={(e) => setBasePrice(Number(e.target.value))} /></Field>
        </div>
      ) : (
        <>
          <Field label="Fixed price (₹)"><input type="number" className="input" value={basePrice} onChange={(e) => setBasePrice(Number(e.target.value))} /></Field>
          {(category === 'bandh' || category === 'combination' || category === 'mala') && <div className="rounded-xl bg-ink-50 text-ink-500 text-xs px-3 py-2 mt-2">Standalone products are built from individual certified beads at RRTL or the store. The price-label barcode is the category letter (B/C/M) + first 3 letters of the title — <code>{productPrefix(title || 'Product', category)}</code> → <code>{productPrefix(title || 'Product', category)}YYYYMM00001</code>.</div>}
        </>
      )}
      {isSingle && <label className="flex items-start gap-2 text-sm text-ink-700 mt-2"><input type="checkbox" className="mt-0.5" checked={individuallyPriced} onChange={(e) => setIndividuallyPriced(e.target.checked)} /> <span><strong>Individually priced</strong> — price set per bead by the super admin (rare items like 14 Mukhi, 1 Mukhi).</span></label>}
    </Modal>
  )
}

function ProductizeModal({ bead, actor, onClose }: { bead: Bead; actor: string; onClose: () => void }) {
  const db = useDb()
  const matching = db.skus.filter((s) => !s.mukhi || s.mukhi === bead.mukhi)
  const [skuId, setSkuId] = useState(matching[0]?.id ?? db.skus[0]?.id ?? '')
  const sku = db.skus.find((s) => s.id === skuId)
  const [price, setPrice] = useState(sku?.basePrice ?? 0)
  const [locationId, setLocationId] = useState(bead.locationId) // keep where RRTL routed it; can be changed

  return (
    <Modal open onClose={onClose} title={`Productize ${bead.barcode}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!skuId} onClick={() => { repo.productizeBead(bead.id, skuId, price, locationId, actor); onClose() }}>Make sellable · {inr(price)}</button>
    </>}>
      <Field label="Assign SKU">
        <select className="input" value={skuId} onChange={(e) => { setSkuId(e.target.value); const s = db.skus.find((x) => x.id === e.target.value); if (s) setPrice(s.basePrice) }}>
          {matching.map((s) => <option key={s.id} value={s.id}>{s.sku} — {s.title}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Sell price"><input type="number" className="input" value={price} onChange={(e) => setPrice(Number(e.target.value))} /></Field>
        <Field label="Stock at location"><select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>{db.locations.filter((l) => l.active).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
      </div>
    </Modal>
  )
}
