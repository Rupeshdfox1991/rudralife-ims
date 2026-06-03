import type { Database, Bead, Combination } from './types'

// ============================================================================
// Unified scan/search predicates.
//
// One consistent rule everywhere a user types into a "scan or search" input:
// the query is broken into whitespace-separated tokens and EVERY token must
// appear somewhere in the item's searchable haystack. The haystack covers all
// the ways a team member would naturally describe an item:
//
//   • Barcode  (full, partial, or scanner output)
//   • Mukhi    (matches "5", "5m", "5 mukhi", "5-mukhi")
//   • Grade    (Regular, XL, XLC, Small, Super XL — case-insensitive)
//   • Product title / type / code (Saraswati Bandh, Wealth Pendant, Trijuti…)
//   • SKU title / SKU code (e.g. "RUD-5M-XL")
//
// Lowercase + hyphens/underscores → spaces, so "5 mukhi" / "5-mukhi" / "5mukhi"
// all match interchangeably. Used by Transfer Out, Transfer In, POS, Inventory
// list, RRTL Lab convert, Build Product, Accept dispatch, Report Broken,
// Report Discrepancy — anywhere the user types or scans.
// ============================================================================

const norm = (s: unknown): string => (s ?? '').toString().toLowerCase().replace(/[\s\-_]+/g, ' ').trim()

function tokens(q: string): string[] {
  return norm(q).split(' ').filter(Boolean)
}

export function beadHaystack(db: Database, b: Bead): string {
  const sku = b.skuId ? db.skus.find((s) => s.id === b.skuId) : undefined
  return norm([
    b.barcode,
    b.mukhi, `${b.mukhi}m`, `${b.mukhi} mukhi`,
    b.sizeTier,
    sku?.title, sku?.sku,
  ].filter(Boolean).join(' '))
}

export function comboHaystack(db: Database, c: Combination): string {
  const sku = c.skuId ? db.skus.find((s) => s.id === c.skuId) : undefined
  const niceType = (c.type ?? '').replace(/_/g, ' ') // "saraswati_bandh" → "saraswati bandh"
  return norm([
    c.barcode, c.code, c.title, niceType, sku?.title, sku?.sku,
  ].filter(Boolean).join(' '))
}

// Does this bead match the user's query? Empty query → true (no filter applied).
export function beadMatches(db: Database, b: Bead, q: string): boolean {
  const t = tokens(q)
  if (t.length === 0) return true
  const hay = beadHaystack(db, b)
  return t.every((tok) => hay.includes(tok))
}

export function comboMatches(db: Database, c: Combination, q: string): boolean {
  const t = tokens(q)
  if (t.length === 0) return true
  const hay = comboHaystack(db, c)
  return t.every((tok) => hay.includes(tok))
}

// Convenience for scanners — exact barcode match (the scanner emits the full
// barcode in one go). Falls back to the substring helper if no exact hit.
export function findBeadByScan(beads: Bead[], q: string): Bead | undefined {
  const n = norm(q)
  if (!n) return undefined
  return beads.find((b) => norm(b.barcode) === n) ?? beads.find((b) => norm(b.barcode).includes(n))
}

export function findComboByScan(combos: Combination[], q: string): Combination | undefined {
  const n = norm(q)
  if (!n) return undefined
  return combos.find((c) => norm(c.barcode ?? '') === n) ?? combos.find((c) => norm(c.barcode ?? '').includes(n) || norm(c.code).includes(n))
}
