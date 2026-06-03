import QRCode from 'qrcode'
import JsBarcode from 'jsbarcode'
import type { Mukhi } from './types'

// ============================================================================
// Barcode / QR identity strategy
// Scannable certificate/product IDs:  RUD<mukhi>M<gradeCode><YYYY><MM><seq>
// e.g. RUD1ML20260500001  (RUD · 1 Mukhi · Large · 2026 · May · 00001)
// ============================================================================

export function mukhiCode(mukhi: Mukhi): string {
  return `${mukhi}M`
}

export function buildBeadBarcode(mukhi: Mukhi, gradeCode: string, seq: number, date: Date = new Date()): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const padded = String(seq).padStart(5, '0')
  return `RUD${mukhiCode(mukhi)}${(gradeCode || 'NA').toUpperCase()}${yyyy}${mm}${padded}`
}

/**
 * Assembled-product category — drives the leading letter on the product
 * barcode so a finished Mala / Bandh / Combination can never share its prefix
 * with a single bead variety (e.g. the Gauri-Shankar single bead is `GAU…`
 * and the Gauri-Shankar Kantha mala is `MGAU…`).
 *   B = Bandh, C = Combination, M = Mala, X = Custom (ad-hoc / no SKU)
 */
export type AssembledCategory = 'bandh' | 'combination' | 'mala' | 'custom'

const CATEGORY_LETTER: Record<AssembledCategory, string> = {
  bandh: 'B',
  combination: 'C',
  mala: 'M',
  custom: 'X',
}

/** Category letter + first 3 alphabetic letters of the product name → 4-char
 *  barcode prefix (e.g. "Saraswati Bandh" + bandh → "BSAR"). */
export function productPrefix(name: string, category: AssembledCategory = 'custom'): string {
  const stem = (name.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'PRD').padEnd(3, 'X')
  return `${CATEGORY_LETTER[category]}${stem}`
}

/**
 * Standalone-product barcode (price-print label only — NOT the RUD bead identity):
 * the product's prefix from `productPrefix()` + the same date/seq logic →
 * <PRE><YYYY><MM><seq>, e.g. BSAR20260500001 (Bandh + Saraswati).
 */
export function buildProductBarcode(prefix: string, seq: number, date: Date = new Date()): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const padded = String(seq).padStart(5, '0')
  return `${prefix.toUpperCase()}${yyyy}${mm}${padded}`
}

/** Async — render a QR PNG data URL for a payload (used on certificates & detail). */
export async function qrDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 256,
    color: { dark: '#0f172a', light: '#ffffff' },
  })
}

/** Render a Code128 barcode PNG data URL (works in the browser via canvas). */
export function barcodeDataUrl(value: string): string {
  const canvas = document.createElement('canvas')
  JsBarcode(canvas, value, {
    format: 'CODE128',
    displayValue: true,
    fontSize: 14,
    height: 56,
    margin: 6,
    lineColor: '#0f172a',
  })
  return canvas.toDataURL('image/png')
}
