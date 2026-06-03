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

/** First 3 alphabetic letters of a standalone product's name → barcode prefix (e.g. "Saraswati Bandh" → "SAR"). */
export function productPrefix(name: string): string {
  return (name.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'PRD').padEnd(3, 'X')
}

/**
 * Standalone-product barcode (price-print label only — NOT the RUD bead identity):
 * the product's 3-letter prefix + the same date/seq logic → <PRE><YYYY><MM><seq>,
 * e.g. SAR20260500001 (Saraswati Bandh).
 */
export function buildProductBarcode(prefix3: string, seq: number, date: Date = new Date()): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const padded = String(seq).padStart(5, '0')
  return `${prefix3.toUpperCase().slice(0, 3)}${yyyy}${mm}${padded}`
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
