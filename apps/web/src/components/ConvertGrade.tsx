import { useState } from 'react'
import { Printer } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { Modal, Field } from './ui'
import { barcodeDataUrl } from '@/lib/barcode'
import { priceForGrade, livePrice } from '@/lib/selectors'
import { inr, cn } from '@/lib/format'
import type { Bead, ID } from '@/lib/types'

export const CONVERTIBLE_STATES = ['sellable', 'certified', 'reserved']

// Reprint the price/identity sticker for a bead (barcode + grade + live price).
export function printBeadSticker(barcode: string, label: string, price: number) {
  const img = barcodeDataUrl(barcode)
  const w = window.open('', '_blank', 'width=420,height=320')
  if (!w) { alert('Allow pop-ups to print the sticker.'); return }
  w.document.write(`<html><head><title>${barcode}</title></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:18px;margin:0"><div style="font-weight:600;font-size:14px">${label}</div><img src="${img}" style="max-width:100%;margin:8px 0"/><div style="font-size:22px;font-weight:800">₹${price.toLocaleString('en-IN')}</div></body></html>`)
  w.document.close(); w.focus(); setTimeout(() => w.print(), 250)
}

/**
 * Convert a bead's grade (e.g. 5M Regular → 5M Large) — used at both RRTL and the
 * store. Keeps the same barcode (permanent identity); grade & price update (price
 * auto from the new grade's master, overridable) and the sticker is reprinted.
 */
export function ConvertGradeModal({ bead, actor, onClose }: { bead: Bead; actor: ID; onClose: () => void }) {
  const db = useDb()
  const live = db.beads.find((b) => b.id === bead.id) ?? bead
  const grades = [...db.sizeGrades].filter((g) => g.active && g.name !== live.sizeTier).sort((a, b) => a.order - b.order)
  const [toGrade, setToGrade] = useState('')
  const [price, setPrice] = useState<number | ''>('')
  const [reason, setReason] = useState('')
  const [done, setDone] = useState(false)

  const match = toGrade ? priceForGrade(db, live.mukhi, toGrade) : { skuId: undefined, price: undefined }
  const effPrice = price === '' ? (match.price ?? live.price ?? 0) : Number(price)

  const pick = (name: string) => {
    setToGrade(name)
    const m = priceForGrade(db, live.mukhi, name)
    setPrice(m.price ?? '')
  }
  const convert = async () => {
    if (!toGrade) return
    try {
      await repo.convertBead(live.id, { toSizeTier: toGrade, toSkuId: match.skuId, price: effPrice, reason: reason || `Grade ${live.sizeTier} → ${toGrade}` }, actor)
      setDone(true)
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not convert grade.')
    }
  }

  return (
    <Modal
      open onClose={onClose}
      title={`Convert grade — ${live.barcode}`}
      footer={done
        ? <><button className="btn-ghost" onClick={() => printBeadSticker(live.barcode, `${live.mukhi} Mukhi · ${live.sizeTier}`, livePrice(db, live))}><Printer size={15} /> Reprint sticker</button><button className="btn-primary" onClick={onClose}>Done</button></>
        : <><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!toGrade} onClick={convert}>Convert to {toGrade || '…'}{toGrade ? ` · ${inr(effPrice)}` : ''}</button></>}
    >
      {done ? (
        <div className="text-center py-4">
          <div className="text-emerald-500 text-3xl mb-1">✓</div>
          <div className="text-lg font-semibold text-ink-900">Converted to {live.mukhi} Mukhi · {live.sizeTier}</div>
          <div className="text-sm text-ink-500 mt-0.5">Now {inr(livePrice(db, live))}. Barcode <code className="text-xs">{live.barcode}</code> unchanged.</div>
          <div className="text-xs text-ink-400 mt-2">Reprint the sticker so the new grade &amp; price are on the label.</div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 mb-2 text-sm">
            <span className="text-ink-500">Current:</span>
            <span className="font-semibold text-ink-900">{live.mukhi} Mukhi · {live.sizeTier}</span>
            <span className="text-ink-400">·</span>
            <span className="tabular-nums text-ink-700">{inr(livePrice(db, live))}</span>
          </div>
          <p className="text-xs text-ink-500 mb-2">The <strong>same barcode is kept</strong> (permanent identity); its grade letter becomes historical. The price updates from the new grade's master (overridable).</p>
          {grades.length === 0 ? (
            <p className="text-sm text-ink-500">No other active grades to convert to.</p>
          ) : (
            <>
              <div className="label">Convert to grade</div>
              <div className="flex flex-wrap gap-1.5 mb-3">
                {grades.map((g) => (
                  <button key={g.id} onClick={() => pick(g.name)} className={cn('chip cursor-pointer border', toGrade === g.name ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600')}>{g.name}</button>
                ))}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="New price (auto from master — overridable)"><input type="number" min={0} className="input" value={price} onChange={(e) => setPrice(e.target.value === '' ? '' : Number(e.target.value))} placeholder={match.price != null ? String(match.price) : 'no master price'} /></Field>
                <Field label="Reason / note"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. re-graded after measurement" /></Field>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  )
}
