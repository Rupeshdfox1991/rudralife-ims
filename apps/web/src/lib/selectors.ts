import type { Database, Bead, BeadState, Certificate, Combination, Conversion, Customer, EntityKind, Exhibition, Feedback, InspectionRequest, ISODate, Location, Lot, Movement, PurchaseBatch, Role, Sale, SaleChannel, SaleLine, SKU, User, Vendor, ID } from './types'
import { daysBetween, formatDateRange, nowISO } from './format'

// ============================================================================
// Derived intelligence — pure functions over the Database.
// Dashboards and reports compute from here so logic stays in one place.
// ============================================================================

export function userName(db: Database, id?: ID): string {
  return db.users.find((u) => u.id === id)?.name ?? '—'
}

/** Who's physically responsible for a bead right now. Prefers the bead's own
 *  `custodianUserId` when set (e.g. a recommender personally carrying it for
 *  an exhibition), otherwise falls back to the configured custodian of the
 *  bead's current location (Mumbai → u_store / Sunita, Founder Vault →
 *  u_founder, etc.). Returns undefined when neither has a custodian set —
 *  render as "—" upstream. */
export function resolvedCustodianId(
  db: Database,
  bead: { custodianUserId?: ID; locationId?: ID },
): ID | undefined {
  if (bead.custodianUserId) return bead.custodianUserId
  return db.locations.find((l) => l.id === bead.locationId)?.custodianUserId
}

/**
 * Disambiguated exhibition display label — `<name> · <date range>`. Same name
 * can be reused across years (e.g. "Pune Spiritual Expo" runs annually); the
 * date suffix lets the founder tell instances apart at a glance. Pass through
 * `daterange?: false` to get just the name (for places that already show the
 * dates separately).
 */
export function exhibitionLabel(ex: Pick<Exhibition, 'name' | 'startDate' | 'endDate'> | undefined): string {
  if (!ex) return '—'
  return `${ex.name} · ${formatDateRange(ex.startDate, ex.endDate)}`
}

/**
 * Smart, human-readable label for any location. For exhibition-type locations
 * it resolves the linked Exhibition and returns its full identifier (name +
 * date range) so reports never show opaque codes like "EXH1" — they show
 * "Pune Spiritual Expo · 22 May – 5 Jun 2026" instead. Falls back to the
 * location's own name for non-exhibition types.
 */
export function locationDisplayName(db: Database, locId?: ID): string {
  const loc = db.locations.find((l) => l.id === locId)
  if (!loc) return '—'
  if (loc.type === 'exhibition' && loc.exhibitionId) {
    const ex = db.exhibitions.find((e) => e.id === loc.exhibitionId)
    if (ex) return exhibitionLabel(ex)
  }
  return loc.name
}

/** True if the user holds `role` as primary or via `additionalRoles` (e.g. founder who also pitches). */
export function userHasRole(u: User, role: Role): boolean {
  return u.role === role || !!u.additionalRoles?.includes(role)
}
/**
 * Vendor display label — gated by `costs.view` perm (founder-only). Every
 * non-founder surface in the app should call this with `canSeeName=false`
 * so the vendor's commercial identity stays masked. The code alone (e.g.
 * VND-001) is operationally sufficient for everyone else — they can still
 * search, group by, and trace lineage without seeing the supplier name.
 */
export function vendorLabel(db: Database, vendorId: ID | undefined, canSeeName: boolean): string {
  const v = db.vendors.find((x) => x.id === vendorId)
  if (!v) return '—'
  if (canSeeName && v.name) return `${v.code} · ${v.name}`
  return v.code
}

/** Same as vendorLabel but takes the vendor object directly — convenience for
 *  call sites that already looked it up. */
export function vendorLabelOf(vendor: Vendor | undefined, canSeeName: boolean): string {
  if (!vendor) return '—'
  if (canSeeName && vendor.name) return `${vendor.code} · ${vendor.name}`
  return vendor.code
}

export function locationName(db: Database, id?: ID): string {
  return db.locations.find((l) => l.id === id)?.name ?? '—'
}

/**
 * The single human-readable identifier for any Rudraksha bead. Returns either
 * `"5 Mukhi"` for numeric varieties or the bare variety name (`"Ganesh"`,
 * `"Gaurishankar"`, `"Trijuti"`, `"Sawar"`) for named varieties. Use everywhere
 * a bead's "type" is displayed instead of reading `.mukhi` directly — keeps
 * named-variety beads from rendering as "undefined Mukhi" in chips and charts.
 *
 * Works on Beads, Lots, and SKUs (anything with `mukhi` + `varietyName`).
 */
export function beadName(item: { mukhi?: number; varietyName?: string }): string {
  if (item.varietyName) return item.varietyName
  if (item.mukhi != null) return `${item.mukhi} Mukhi`
  return '—'
}
export function customerName(db: Database, id?: ID): string {
  return db.customers.find((c) => c.id === id)?.name ?? '—'
}

/**
 * Net revenue for a set of sales — invoices add, credit notes subtract.
 * Used everywhere we used to sum `s.grandTotal` directly (exhibition card
 * stats, customer LTV, etc.). Keeps refunds from inflating revenue.
 */
export function netRevenue(sales: { grandTotal: number; kind?: string }[]): number {
  return sales.reduce((sum, s) => sum + (s.kind === 'credit_note' ? -s.grandTotal : s.grandTotal), 0)
}

/**
 * How many of each sale-line have already been refunded via linked credit notes.
 * Used by the Return modal to gate per-line returnable quantity (so the team
 * can't refund the same line twice) and by the BillDetail view to show
 * "↻ N items already returned" per line.
 */
export function returnedQuantities(db: Database, originalSaleId: ID): Record<ID, number> {
  const map: Record<ID, number> = {}
  db.sales
    .filter((s) => s.kind === 'credit_note' && s.relatedSaleId === originalSaleId)
    .forEach((cn) => cn.lines.forEach((l) => { map[l.refId] = (map[l.refId] ?? 0) + l.qty }))
  return map
}

/**
 * Resolve the customer details to display on a Sale. Prefers the frozen
 * `customerSnapshot` (locked at billing time), falls back to the live master
 * for any legacy sale that pre-dates the snapshot feature. NEVER reach for the
 * live master directly when rendering past bills — it would silently change
 * historical invoices the moment the master is edited.
 */
export function saleCustomer(db: Database, sale: { customerId: ID; customerSnapshot?: { name: string; phone: string; email?: string; gotra?: string; billingAddress?: unknown; shippingAddress?: unknown } }) {
  if (sale.customerSnapshot) return sale.customerSnapshot
  const c = db.customers.find((x) => x.id === sale.customerId)
  if (!c) return undefined
  return { name: c.name, phone: c.phone, email: c.email, gotra: c.gotra, billingAddress: c.billingAddress, shippingAddress: c.shippingAddress }
}

/**
 * Look up an existing customer by phone or email — the entry-point used by
 * every billing surface (POS, walk-in, exhibition). Phone match normalises
 * to digits only so "+91 99887 76655", "9988776655", and "99887-76655" all
 * resolve to the same customer. Email match is case-insensitive substring.
 * The function returns the FIRST hit — duplicates would be cleaned in the
 * Customers master (admin can merge). Returns undefined for "no match".
 *
 * Phone matching rules — designed to avoid false positives that auto-fill a
 * billing form before the operator has typed enough to disambiguate:
 *
 *   1. The dial-code prefix (e.g. "+91") is stripped FIRST so 2 typed local
 *      digits don't get counted as 4 (the "91XX" bug). The threshold runs
 *      against LOCAL digits only.
 *   2. At least 6 local digits must be typed before lookup runs — a 6-digit
 *      suffix uniquely identifies almost every customer in a sane book.
 *   3. Match is `endsWith` on the digit suffix — the typed digits must equal
 *      the END of the stored phone's digit stream. NOT substring `includes`,
 *      because Indian numbers share long runs of leading digits ("+91 98…")
 *      and `includes` was reliably firing on accidental fragments.
 */
export function findCustomerByContact(db: Database, contact: string) {
  const q = contact.trim()
  if (!q) return undefined
  if (q.includes('@')) {
    // Same false-positive trap as the old phone matcher — typing just "@"
    // is enough to trip `includes('@')`, then a substring match against any
    // stored email returned the first hit (most likely every customer).
    // Gate on a minimal valid-looking shape, then match by EXACT equality
    // (case-insensitive). No substring fallback — partial fragments must
    // not auto-fill the form.
    const at = q.indexOf('@')
    const local = q.slice(0, at)
    const domain = q.slice(at + 1)
    if (local.length < 2 || domain.length < 4 || !domain.includes('.')) return undefined
    const ql = q.toLowerCase()
    return db.customers.find((c) => c.email?.toLowerCase() === ql)
  }
  // Strip a leading "+<dial>" — anything from "+" to the first space, OR
  // (when no space) the longest contiguous "+digits" prefix. Falls back to
  // the raw string when no "+" is present (operator typed plain digits).
  const stripDial = (raw: string): string => {
    const trimmed = raw.trim()
    if (!trimmed.startsWith('+')) return trimmed
    const space = trimmed.indexOf(' ')
    return space === -1 ? trimmed.replace(/^\+\d+/, '') : trimmed.slice(space + 1)
  }
  const typed = stripDial(q).replace(/\D/g, '')
  if (typed.length < 6) return undefined
  return db.customers.find((c) => {
    const stored = stripDial(c.phone).replace(/\D/g, '')
    return stored.length >= typed.length && stored.endsWith(typed)
  })
}
export function skuFor(db: Database, id?: ID) {
  return db.skus.find((s) => s.id === id)
}
/**
 * Live sell price for a bead — sourced from the Price Master (SKU) so master edits reflect
 * everywhere without re-barcoding. Falls back to the bead's own price, then 0.
 */
export function livePrice(db: Database, bead: Bead): number {
  if (bead.skuId) {
    const s = db.skus.find((x) => x.id === bead.skuId)
    if (s?.individuallyPriced) return bead.price ?? 0 // per-bead price (0 = pending, set by super admin)
    if (s) return s.basePrice // fixed — live from the master
  }
  return bead.price ?? 0
}
/** True when this bead's product is individually priced (per-bead, not a fixed master price). */
export function isIndividuallyPriced(db: Database, bead: Bead): boolean {
  return !!(bead.skuId && db.skus.find((x) => x.id === bead.skuId)?.individuallyPriced)
}
/** Price for a Mukhi × Size-grade from the master (the price a product would carry). */
export function priceForGrade(db: Database, mukhi: number, sizeTier: string): { skuId?: ID; price?: number } {
  const s = db.skus.find((x) => x.mukhi === mukhi && x.sizeTier === sizeTier && x.active)
  return s ? { skuId: s.id, price: s.basePrice } : {}
}

export const AGING_DAYS = 120

export function inventoryStats(db: Database) {
  const beads = db.beads
  const byState = {} as Record<BeadState, number>
  beads.forEach((b) => { byState[b.state] = (byState[b.state] ?? 0) + 1 })
  const sellable = beads.filter((b) => b.state === 'sellable')
  const sellableValue = sellable.reduce((s, b) => s + livePrice(db, b), 0)
  const certified = beads.length
  // "On hand as an individual bead" — exclude beads that have left the
  // inventory (sold, archived) AND beads that have been consumed into an
  // assembled product (recombined). A recombined Ganesh isn't a bead in
  // founder custody anymore — it's a component of a Siddha Mala that the
  // assembled-product surfaces account for separately.
  const highValue = beads.filter((b) => b.highValue && !['sold', 'archived', 'recombined'].includes(b.state))
  const highValueAmount = highValue.reduce((s, b) => s + (livePrice(db, b) || b.costValue), 0)
  const uncertifiedQty = db.lots.filter((l) => !['consumed', 'rejected', 'vendor_return'].includes(l.state)).reduce((s, l) => s + l.quantity, 0)
  const aging = sellable.filter((b) => daysBetween(b.createdAt, nowISO()) >= AGING_DAYS)
  const deadStock = sellable.filter((b) => daysBetween(b.createdAt, nowISO()) >= AGING_DAYS * 2)
  return {
    totalBeads: beads.length, byState, sellableCount: sellable.length, sellableValue,
    certifiedCount: certified, highValueCount: highValue.length, highValueAmount,
    uncertifiedQty, agingCount: aging.length, deadStockCount: deadStock.length,
  }
}

export function locationStock(db: Database) {
  return db.locations.map((loc) => {
    const beads = db.beads.filter((b) => b.locationId === loc.id && !['sold', 'archived'].includes(b.state))
    const value = beads.reduce((s, b) => s + (livePrice(db, b) || b.costValue), 0)
    return { location: loc, count: beads.length, value }
  })
}

export function salesStats(db: Database) {
  const sales = db.sales.filter((s) => s.status !== 'void')
  // Revenue is net — invoices add, credit notes subtract. Collected & dues
  // mirror the same sign convention so a fully-refunded sale shows ₹0 net.
  const revenue = netRevenue(sales)
  const collected = sales.reduce((s, x) => s + (x.kind === 'credit_note' ? -x.paidTotal : x.paidTotal), 0)
  const dues = sales.reduce((s, x) => s + (x.kind === 'credit_note' ? 0 : x.dueTotal), 0)

  // Split invoices vs credit notes ONCE so every aggregation below stays net
  // of refunds. Credit-note lines are stored with positive lineTotals so they
  // can't simply be flatMapped into the same bucket — a refunded combination
  // would otherwise INFLATE comboRevenue instead of subtracting from it.
  const invoices = sales.filter((s) => s.kind !== 'credit_note')
  const creditNotes = sales.filter((s) => s.kind === 'credit_note')
  const netGroup = <T,>(invs: T[], cns: T[], key: (x: T) => string, val: (x: T) => number) => {
    const m = new Map<string, number>()
    invs.forEach((x) => m.set(key(x), (m.get(key(x)) ?? 0) + val(x)))
    cns.forEach((x) => m.set(key(x), (m.get(key(x)) ?? 0) - val(x)))
    return [...m.entries()].map(([k, v]) => ({ key: k, value: v })).sort((a, b) => b.value - a.value)
  }
  const byExhibition = netGroup(invoices, creditNotes, (s) => s.exhibitionId ?? 'walk-in', (s) => s.grandTotal)
  const byRecommender = netGroup(invoices, creditNotes, (s) => s.recommenderUserId ?? 'none', (s) => s.grandTotal)
  const invoiceLines = invoices.flatMap((s) => s.lines)
  const creditLines = creditNotes.flatMap((s) => s.lines)
  const byMukhi = netGroup(invoiceLines, creditLines,
    (l) => (l.mukhi ? `${l.mukhi} Mukhi` : 'Other'),
    (l) => l.lineTotal,
  )
  const isCombo = (l: { refKind: string }) => l.refKind === 'combination'
  const sumLines = (rows: typeof invoiceLines, pred: (l: typeof invoiceLines[number]) => boolean) =>
    rows.filter(pred).reduce((s, l) => s + l.lineTotal, 0)
  return {
    count: sales.length, revenue, collected, dues,
    byExhibition, byRecommender, byMukhi,
    comboRevenue: sumLines(invoiceLines, isCombo) - sumLines(creditLines, isCombo),
    looseRevenue: sumLines(invoiceLines, (l) => !isCombo(l)) - sumLines(creditLines, (l) => !isCombo(l)),
  }
}

export function riskStats(db: Database) {
  const missing = db.beads.filter((b) => b.state === 'missing')
  const broken = db.beads.filter((b) => b.state === 'broken')
  const openDiscrepancies = db.discrepancies.filter((d) => d.status === 'open')
  const editedBills = db.sales.filter((s) => s.editLog.length > 0)
  const overdueCheques = db.sales.flatMap((s) => s.payments).filter((p) => p.mode === 'cheque' && p.status === 'pending')
  const missingValue = [...missing, ...broken].reduce((s, b) => s + (livePrice(db, b) || b.costValue), 0)
  return {
    missingCount: missing.length, brokenCount: broken.length, lossValue: missingValue,
    openDiscrepancies: openDiscrepancies.length, editedBills: editedBills.length,
    pendingCheques: overdueCheques.length,
  }
}

export function customerStats(db: Database) {
  const sales = db.sales.filter((s) => s.status !== 'void')
  const byCustomer = new Map<ID, number>()
  const spendByCustomer = new Map<ID, number>()
  sales.forEach((s) => {
    byCustomer.set(s.customerId, (byCustomer.get(s.customerId) ?? 0) + 1)
    spendByCustomer.set(s.customerId, (spendByCustomer.get(s.customerId) ?? 0) + s.grandTotal)
  })
  const repeat = [...byCustomer.values()].filter((n) => n > 1).length
  const vip = db.customers.filter((c) => c.tags?.includes('VIP')).length
  const negative = db.feedback.filter((f) => f.sentiment === 'negative').length
  const ltv = db.customers
    .map((c) => ({ customer: c, orders: byCustomer.get(c.id) ?? 0, spend: spendByCustomer.get(c.id) ?? 0 }))
    .sort((a, b) => b.spend - a.spend)
  return { total: db.customers.length, repeat, vip, negative, ltv }
}

export function operationalStats(db: Database) {
  const pendingCert = db.lots.filter((l) => l.state === 'sent_to_lab' || l.state === 'partially_certified').reduce((s, l) => s + l.quantity, 0)
  const pendingTransfers = db.dispatches.filter((d) => d.status === 'dispatched' || d.status === 'in_transit').length
  const pendingDues = db.sales.filter((s) => s.dueTotal > 0).length
  const pendingCheques = db.sales.flatMap((s) => s.payments).filter((p) => p.mode === 'cheque' && p.status === 'pending').length
  const pendingFeedback = db.feedback.filter((f) => f.status === 'pending').length
  const uninspected = db.lots.filter((l) => l.state === 'uninspected').reduce((s, l) => s + l.quantity, 0)
  return { pendingCert, pendingTransfers, pendingDues, pendingCheques, pendingFeedback, uninspected }
}

export function beadTimeline(db: Database, beadId: ID) {
  return db.movements
    .filter((m) => m.entityKind === 'bead' && m.entityId === beadId)
    .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
}

// ---------------------------------------------------------------------------
// Bead Passport — full provenance + lifecycle ages for ONE bead, scanned by
// barcode. The customer-facing "where did this come from / how old is it"
// query. Vendor identity is intentionally exposed here too, but the consuming
// UI gates it behind `costs.view` (founder/super admin only).
//
// Pre-certification stage timestamps are mined from lot-level Movements
// (the bead doesn't exist yet during procurement/inspection/lab intake),
// walking up the split-lot chain via sourceLotId so a split portion still
// surfaces its parent lot's inspection event.
// ---------------------------------------------------------------------------
export interface BeadPassport {
  bead: Bead
  certificate?: Certificate
  /** The lot this bead came from at the moment of certification. */
  sourceLot?: Lot
  /** Walked up sourceLotId chain to the originally purchased lot. */
  rootLot?: Lot
  batch?: PurchaseBatch
  /** Vendor — UI MUST gate display behind `costs.view`. */
  vendor?: Vendor
  conversions: Conversion[]
  sale?: Sale
  customer?: Customer
  beadMovements: Movement[]
  /** Movements across every lot in the split-ancestry chain (pre-cert events). */
  lotMovements: Movement[]
  // Stage anchors (all best-effort, may be undefined)
  procuredAt?: string
  inspectedAt?: string
  sentToLabAt?: string
  testedAt?: string
  firstSellableAt?: string
  soldAt?: string
  // Computed durations (days)
  totalAgeDays: number
  daysProcurementToTested?: number
  daysTestedToSold?: number
  /** Days the bead has been (or was) in saleable stock — tested → sold-or-now. */
  daysInStock: number
}

export function beadPassport(db: Database, beadId: ID): BeadPassport | undefined {
  const bead = db.beads.find((b) => b.id === beadId)
  if (!bead) return undefined

  const certificate = db.certificates.find((c) => c.beadId === beadId)
  const sourceLot = db.lots.find((l) => l.id === bead.lotId)

  // Walk the split-ancestry chain to find the originally purchased lot + collect
  // every ancestor lot id for pre-cert movement lookup. Cap depth so a circular
  // sourceLotId (shouldn't happen but defensive) can never loop forever.
  const lotChain: Lot[] = []
  let cursor: Lot | undefined = sourceLot
  while (cursor && lotChain.length < 16) {
    lotChain.push(cursor)
    cursor = cursor.sourceLotId ? db.lots.find((l) => l.id === cursor!.sourceLotId) : undefined
  }
  const rootLot = lotChain[lotChain.length - 1] ?? sourceLot

  const batch = db.batches.find((b) => b.id === bead.batchId)
  const vendor = db.vendors.find((v) => v.id === bead.vendorId)
  const conversions = db.conversions
    .filter((c) => c.beadId === beadId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  // Primary source: bead.soldSaleId. Fallback: scan every non-credit-note,
  // non-void sale's lines for a bead ref. Catches any inconsistency where a
  // sale was recorded but soldSaleId never made it onto the bead (legacy data
  // or seed drift) — the passport should still surface the customer journey.
  // Most recent wins if multiple sales reference the bead.
  let sale = bead.soldSaleId ? db.sales.find((s) => s.id === bead.soldSaleId) : undefined
  if (!sale) {
    sale = db.sales
      .filter((s) => s.kind !== 'credit_note' && s.status !== 'void')
      .filter((s) => s.lines.some((l) => l.refKind === 'bead' && l.refId === beadId))
      .sort((a, b) => (b.finalizedAt ?? b.createdAt).localeCompare(a.finalizedAt ?? a.createdAt))[0]
  }
  const customer = sale ? db.customers.find((c) => c.id === sale.customerId) : undefined

  const beadMovements = beadTimeline(db, beadId)
  const lotChainIds = new Set(lotChain.map((l) => l.id))
  const lotMovements = db.movements
    .filter((m) => m.entityKind === 'lot' && lotChainIds.has(m.entityId))
    .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))

  const procuredAt = batch?.receivedAt
  const inspectedAt = lotMovements.find((m) => m.type === 'inspection')?.createdAt
  const sentToLabAt = lotMovements.find((m) => m.type === 'lab_intake')?.createdAt
  const testedAt = certificate?.testedAt
  const firstSellableAt = beadMovements.find((m) => m.toState === 'sellable')?.createdAt
  const soldAt = sale?.finalizedAt ?? sale?.createdAt

  const endAt = soldAt ?? nowISO()
  const startAt = procuredAt ?? bead.createdAt
  const totalAgeDays = daysBetween(startAt, endAt)
  const daysProcurementToTested = procuredAt && testedAt ? daysBetween(procuredAt, testedAt) : undefined
  const daysTestedToSold = testedAt ? daysBetween(testedAt, endAt) : undefined
  const daysInStock = daysTestedToSold ?? 0

  return {
    bead, certificate, sourceLot, rootLot, batch, vendor, conversions, sale, customer,
    beadMovements, lotMovements,
    procuredAt, inspectedAt, sentToLabAt, testedAt, firstSellableAt, soldAt,
    totalAgeDays, daysProcurementToTested, daysTestedToSold, daysInStock,
  }
}

// Standalone-product catalog = every active SKU that names an assembled product
// (bandh, multi-bead combination, mala/kantha). 'single' SKUs describe individual
// beads — they're the COMPONENTS used to assemble the standalone, not finished
// items themselves — and 'loose' is reserved for semi-finished stock.
const ASSEMBLED_PRODUCT_CATEGORIES = ['bandh', 'combination', 'mala'] as const
export function standaloneProducts(db: Database): SKU[] {
  return db.skus.filter((s) => (ASSEMBLED_PRODUCT_CATEGORIES as readonly string[]).includes(s.category) && s.active)
}

// A standalone product's price is resolved LIVE from its catalog SKU (so price
// edits reflect everywhere on scan); falls back to the snapshot stored on build.
export function combinationPrice(db: Database, combo: Combination): number {
  const sku = combo.skuId ? db.skus.find((s) => s.id === combo.skuId) : undefined
  return sku?.basePrice ?? combo.price
}

// Validate a recommender's per-exhibition secret password. If userId is given, the
// code must belong to that recommender; otherwise any recommender's code matches.
export function verifyExhibitionCode(db: Database, exhibitionId: ID, code: string, userId?: ID): boolean {
  const ex = db.exhibitions.find((e) => e.id === exhibitionId)
  if (!ex || !code) return false
  const codes = ex.recommenderCodes ?? []
  return userId ? codes.some((c) => c.userId === userId && c.code === code) : codes.some((c) => c.code === code)
}

export function exhibitionStock(db: Database, exhibitionId: ID): Bead[] {
  const ex = db.exhibitions.find((e) => e.id === exhibitionId)
  if (!ex) return []
  // "On-site at this exhibition" = sellable bead whose current location is the
  // exhibition store. Beads tucked inside an on-site Bandh are excluded so the
  // count matches what's actually on the shelf.
  return db.beads.filter((b) => b.locationId === ex.locationId && b.state === 'sellable' && !b.combinationId)
}

/**
 * All expense entries for an exhibition — sorted most-recent first so the
 * Expenses tab feels like an activity feed. Pure read; mutations live in repo.
 */
export function exhibitionExpenses(db: Database, exhibitionId: ID) {
  return db.exhibitionExpenses
    .filter((e) => e.exhibitionId === exhibitionId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * Per-category and grand totals for an exhibition's expenses. Always returns
 * a row for EVERY category (zeros included) so the summary tiles render a
 * stable grid even when nothing has been entered yet.
 */
export function exhibitionExpenseTotals(db: Database, exhibitionId: ID) {
  const byCategory: Record<string, number> = {
    online_marketing: 0,
    offline_marketing: 0,
    pandit_dakshina: 0,
    decoration: 0,
    travelling: 0,
    hotel_stay: 0,
    food: 0,
    miscellaneous: 0,
  }
  let total = 0
  let count = 0
  db.exhibitionExpenses.filter((e) => e.exhibitionId === exhibitionId).forEach((e) => {
    byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount
    total += e.amount
    count += 1
  })
  return { byCategory, total, count }
}

// Retail stores (Delhi, Bangalore…) the user is rostered on — mirrors
// userExhibitions for the store-inward / store-POS workspace. Excludes Mumbai
// (the source store has no recommender team and no inward queue).
export function userStores(db: Database, userId: ID) {
  return db.locations.filter((l) =>
    l.type === 'retail_store' && l.id !== 'loc_mum' && l.active &&
    ((l.recommenderUserIds?.includes(userId))
      || (l.accountantUserIds?.includes(userId))
      || (l.malaMakerUserIds?.includes(userId))
      || (l.helperUserIds?.includes(userId))),
  )
}

/** On-site sellable stock at a given store (post-acceptance — reserved items stay at Mumbai). */
export function storeStock(db: Database, locationId: ID): Bead[] {
  return db.beads.filter((b) => b.locationId === locationId && b.state === 'sellable')
}

/** Validate a recommender's per-store secret password. Mirrors verifyExhibitionCode. */
export function verifyStoreCode(db: Database, locationId: ID, code: string, userId?: ID): boolean {
  const loc = db.locations.find((l) => l.id === locationId)
  if (!loc || !code) return false
  const codes = loc.recommenderCodes ?? []
  return userId ? codes.some((c) => c.userId === userId && c.code === code) : codes.some((c) => c.code === code)
}

/** Pending dispatches awaiting inward at a destination store. */
export function pendingStoreDispatches(db: Database, locationId: ID) {
  return db.dispatches.filter((d) =>
    d.status === 'dispatched' && d.toLocationId === locationId && !d.toExhibitionId,
  )
}

// Exhibitions the user is assigned to (in any role) — used to auto-scope the Exhibition workspace.
export function userExhibitions(db: Database, userId: ID): Exhibition[] {
  return db.exhibitions.filter((e) =>
    e.recommenderUserIds.includes(userId) ||
    e.accountantUserIds.includes(userId) ||
    e.malaMakerUserIds.includes(userId) ||
    e.helperUserIds.includes(userId) ||
    (e.otherRoles ?? []).some((r) => r.userIds.includes(userId)),
  )
}

// Ready/standalone products (combinations) physically on-site at an exhibition.
export function exhibitionProducts(db: Database, exhibitionId: ID): Combination[] {
  const ex = db.exhibitions.find((e) => e.id === exhibitionId)
  if (!ex) return []
  return db.combinations.filter((c) => c.locationId === ex.locationId && ['sellable', 'reserved'].includes(c.state))
}

// Reconcile an exhibition: match what was transferred OUT to it against what is
// Sold / Returned (transferred back) / still On-site / Missing / Broken / In product
// (consumed into an on-site combination) / Unaccounted. Sold is tracked separately so
// the rest must balance: Out = Sold + Returned + On-site + Missing + Broken + In product
// (+ any Unaccounted).
// 'split' = a dispatched combination that was broken on-site at the exhibition. The unit
// no longer exists, but its component beads each carry their own lifecycle, shown as
// child rows under the parent (NOT double-counted in top-level totals).
export type ReconStatus = 'sold' | 'returned' | 'on_site' | 'missing' | 'broken' | 'in_product' | 'split' | 'unaccounted'
export interface ExhibitionReconRow {
  kind: EntityKind
  id: ID
  label: string
  status: ReconStatus
  detail?: string
  convertedFrom?: string   // sizeTier before grade conversion (only set if a bead.convert audit log exists for this bead)
  saleId?: ID
  combinationId?: ID       // for in_product — the on-site combination this bead was consumed into
  children?: ExhibitionReconRow[]  // for 'split' — per-component lifecycle of the broken product
}
export interface ExhibitionRecon {
  sentOut: number
  sold: number
  returned: number
  onSite: number
  missing: number
  broken: number
  inProduct: number
  split: number
  unaccounted: number
  converted: number        // count of rows with convertedFrom set (badge — orthogonal to status)
  reconciled: boolean
  rows: ExhibitionReconRow[]
}
export function exhibitionReconciliation(db: Database, exhibitionId: ID): ExhibitionRecon {
  const empty: ExhibitionRecon = { sentOut: 0, sold: 0, returned: 0, onSite: 0, missing: 0, broken: 0, inProduct: 0, split: 0, unaccounted: 0, converted: 0, reconciled: true, rows: [] }
  const ex = db.exhibitions.find((e) => e.id === exhibitionId)
  if (!ex) return empty
  const mumbai = db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')

  // Items sold at this exhibition (from its bills) → saleId lookup for detail strings.
  const soldRefs = new Map<string, ID>() // key → saleId
  db.sales.filter((s) => s.exhibitionId === exhibitionId).forEach((s) => s.lines.forEach((l) => {
    if (l.refKind === 'bead' || l.refKind === 'combination') soldRefs.set(`${l.refKind}:${l.refId}`, s.id)
  }))

  // Build the dispatched-unit refs (accepted items only) ∪ items sold here.
  const refs = new Map<string, { kind: EntityKind; id: ID }>()
  db.dispatches.filter((d) => d.toExhibitionId === exhibitionId).forEach((d) => {
    d.items.filter((it) => it.accepted).forEach((it) => refs.set(`${it.kind}:${it.id}`, { kind: it.kind, id: it.id }))
  })
  soldRefs.forEach((_saleId, key) => { const [kind, id] = key.split(':'); refs.set(key, { kind: kind as EntityKind, id }) })

  // Identify dispatched combinations that were BROKEN on-site — their original components
  // get nested as children of the parent row and skipped at the top level so we don't
  // double-count (the parent's "split" status accounts for the dispatched unit).
  const childSet = new Set<string>()
  const brokenChildren = new Map<ID, ID[]>()  // comboId → component bead IDs at break time
  refs.forEach((ref) => {
    if (ref.kind !== 'combination') return
    const c = db.combinations.find((x) => x.id === ref.id)
    if (c?.state === 'broken' && c.brokenInfo) {
      const ids = c.brokenInfo.returnedBeadIds
      brokenChildren.set(c.id, ids)
      ids.forEach((bid) => childSet.add(`bead:${bid}`))
    }
  })

  // Compute one row for a given (kind, id) — used for both top-level and child rows.
  const buildRow = (kind: EntityKind, id: ID, parentBrokenComboId?: ID): ExhibitionReconRow => {
    const key = `${kind}:${id}`
    let label = ''
    let locId: ID | undefined
    let state: string | undefined
    let saleId = soldRefs.get(key)
    let combinationId: ID | undefined
    let convertedFrom: string | undefined
    if (kind === 'bead') {
      const b = db.beads.find((x) => x.id === id)
      label = `${b?.barcode} · ${b?.mukhi}M`
      locId = b?.locationId
      state = b?.state
      combinationId = b?.combinationId
      if (state === 'sold' && !saleId) saleId = b?.soldSaleId
      const convertLog = db.audit.find((a) => a.entityKind === 'bead' && a.entityId === id && a.action === 'bead.convert')
      if (convertLog) convertedFrom = (convertLog.meta?.fromSize as string | undefined) ?? undefined
    } else {
      const c = db.combinations.find((x) => x.id === id)
      label = `${c?.barcode ?? c?.code} · ${c?.title}`
      locId = c?.locationId
      state = c?.state
    }
    const isSplitParent = kind === 'combination' && brokenChildren.has(id)
    const status: ReconStatus =
      isSplitParent ? 'split'
      : saleId ? 'sold'
      : state === 'missing' ? 'missing'
      : state === 'broken' ? 'broken'
      : state === 'recombined' && combinationId ? 'in_product'
      : locId === ex.locationId ? 'on_site'
      : locId === mumbai?.id ? 'returned'
      : 'unaccounted'

    let detail: string | undefined
    if (status === 'split') {
      const c = db.combinations.find((x) => x.id === id)
      const who = userName(db, c?.brokenInfo?.brokenByUserId)
      const when = c?.brokenInfo?.at ? new Date(c.brokenInfo.at).toLocaleDateString() : ''
      detail = `Broken on-site${when ? ` on ${when}` : ''} by ${who} — ${brokenChildren.get(id)?.length ?? 0} components below.`
    } else if (status === 'sold' && saleId) {
      const s = db.sales.find((x) => x.id === saleId)
      const cust = db.customers.find((x) => x.id === s?.customerId)
      detail = s ? `Sold via ${s.billNo}${cust ? ` — ${cust.name}` : ''}` : 'Sold'
      if (parentBrokenComboId) detail = `Released from broken product · ${detail}`
    } else if (status === 'returned') {
      detail = parentBrokenComboId ? 'Released from broken product · Returned to Mumbai Main Store' : 'Returned to Mumbai Main Store'
    } else if (status === 'in_product' && combinationId) {
      const c = db.combinations.find((x) => x.id === combinationId)
      detail = c ? `Used in ${c.title} (${c.barcode ?? c.code})` : 'Used in a product'
      if (parentBrokenComboId) detail = `Released from broken product · ${detail}`
    } else if (status === 'missing') {
      const disc = db.discrepancies?.find((d) => d.beadId === id && d.exhibitionId === exhibitionId)
      detail = disc ? `Missing — ${disc.reason}` : 'Reported missing'
    } else if (status === 'broken') {
      detail = 'Reported broken'
    } else if (status === 'on_site') {
      detail = parentBrokenComboId ? `Released from broken product · On-site at ${ex.name}` : `On-site at ${ex.name}`
    } else if (status === 'unaccounted') {
      detail = locId ? `Last seen at ${locationName(db, locId)}` : 'Last location unknown'
    }

    const row: ExhibitionReconRow = { kind, id, label, status, detail, convertedFrom, saleId, combinationId }
    if (isSplitParent) {
      row.children = (brokenChildren.get(id) ?? []).map((bid) => buildRow('bead', bid, id))
    }
    return row
  }

  // Build top-level rows, skipping any ref that's already a child of a broken parent.
  const rows: ExhibitionReconRow[] = [...refs.entries()]
    .filter(([key]) => !childSet.has(key))
    .map(([, ref]) => buildRow(ref.kind, ref.id))

  const count = (s: ReconStatus) => rows.filter((r) => r.status === s).length
  const unaccounted = count('unaccounted')
  // "Converted" badge counts include children (a converted bead released from a broken product still counts).
  const allRowsFlat = rows.flatMap((r) => [r, ...(r.children ?? [])])
  return {
    sentOut: rows.length,
    sold: count('sold'),
    returned: count('returned'),
    onSite: count('on_site'),
    missing: count('missing'),
    broken: count('broken'),
    inProduct: count('in_product'),
    split: count('split'),
    unaccounted,
    converted: allRowsFlat.filter((r) => !!r.convertedFrom).length,
    reconciled: unaccounted === 0,
    rows,
  }
}

// ---------------------------------------------------------------------------
// RRTL testing activity — every bead a lab member tested in a date window.
// "tested" = accepted (certificate.testedAt); "rejected" = returned at testing
// (lot.rejectedAt). from/to are inclusive 'YYYY-MM-DD' day bounds (local).
// ---------------------------------------------------------------------------
export interface TestingActivity {
  tested: { cert: Certificate; bead: Bead }[]
  rejected: Lot[]
  byTester: { userId: ID; tested: number; rejected: number }[]
  testedCount: number
  rejectedCount: number
}

export function testingActivity(db: Database, from?: string, to?: string): TestingActivity {
  const lo = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity
  const hi = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity
  const inRange = (iso?: string) => {
    if (!iso) return false
    const t = +new Date(iso)
    return t >= lo && t <= hi
  }

  const tested = db.certificates
    .filter((c) => inRange(c.testedAt))
    .map((c) => ({ cert: c, bead: db.beads.find((b) => b.id === c.beadId) }))
    .filter((x): x is { cert: Certificate; bead: Bead } => !!x.bead)
    .sort((a, b) => b.cert.testedAt.localeCompare(a.cert.testedAt))

  const rejected = db.lots
    .filter((l) => l.state === 'rejected' && l.rejectStage === 'rrtl' && inRange(l.rejectedAt))
    .sort((a, b) => (b.rejectedAt ?? '').localeCompare(a.rejectedAt ?? ''))

  const map = new Map<ID, { tested: number; rejected: number }>()
  const bump = (id: ID | undefined, key: 'tested' | 'rejected', n: number) => {
    if (!id) return
    const m = map.get(id) ?? { tested: 0, rejected: 0 }
    m[key] += n
    map.set(id, m)
  }
  tested.forEach((x) => bump(x.cert.issuedByUserId, 'tested', 1))
  rejected.forEach((l) => bump(l.rejectedByUserId, 'rejected', l.quantity))
  const byTester = [...map.entries()]
    .map(([userId, v]) => ({ userId, ...v }))
    .sort((a, b) => b.tested + b.rejected - (a.tested + a.rejected))

  return { tested, rejected, byTester, testedCount: tested.length, rejectedCount: rejected.reduce((s, l) => s + l.quantity, 0) }
}

// ---------------------------------------------------------------------------
// Refunds — every credit note in a date window, optionally narrowed by
// exhibition or sales channel. Feeds the central Reconciliation → Refunds tab
// so the founder can see total refund pressure across the business in one
// place (previously visible only per-bill or in Audit).
// ---------------------------------------------------------------------------
export interface CreditNotesFilters {
  from?: string         // YYYY-MM-DD inclusive
  to?: string           // YYYY-MM-DD inclusive
  exhibitionId?: ID     // narrow to a single exhibition (or 'walk-in' / 'website' via channel)
  channel?: SaleChannel
}

export interface CreditNotesReport {
  notes: Sale[]
  count: number
  totalRefunded: number
  byExhibition: { exhibitionId?: ID; name: string; count: number; total: number }[]
  byChannel: { channel: SaleChannel; count: number; total: number }[]
}

export function creditNotesReport(db: Database, filters: CreditNotesFilters = {}): CreditNotesReport {
  const lo = filters.from ? new Date(`${filters.from}T00:00:00`).getTime() : -Infinity
  const hi = filters.to ? new Date(`${filters.to}T23:59:59.999`).getTime() : Infinity

  const notes = db.sales
    .filter((s) => s.kind === 'credit_note')
    .filter((s) => {
      const t = +new Date(s.createdAt)
      if (t < lo || t > hi) return false
      if (filters.exhibitionId && s.exhibitionId !== filters.exhibitionId) return false
      if (filters.channel && s.channel !== filters.channel) return false
      return true
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const totalRefunded = notes.reduce((s, n) => s + n.grandTotal, 0)

  const exMap = new Map<string, { exhibitionId?: ID; name: string; count: number; total: number }>()
  notes.forEach((n) => {
    const key = n.exhibitionId ?? n.channel
    const exName = n.exhibitionId ? db.exhibitions.find((e) => e.id === n.exhibitionId)?.name : undefined
    const name = exName ?? (n.channel === 'website' ? 'Website' : 'Walk-in')
    const cur = exMap.get(key) ?? { exhibitionId: n.exhibitionId, name, count: 0, total: 0 }
    cur.count += 1
    cur.total += n.grandTotal
    exMap.set(key, cur)
  })
  const byExhibition = [...exMap.values()].sort((a, b) => b.total - a.total)

  const chMap = new Map<SaleChannel, { count: number; total: number }>()
  notes.forEach((n) => {
    const cur = chMap.get(n.channel) ?? { count: 0, total: 0 }
    cur.count += 1
    cur.total += n.grandTotal
    chMap.set(n.channel, cur)
  })
  const byChannel = [...chMap.entries()].map(([channel, v]) => ({ channel, ...v })).sort((a, b) => b.total - a.total)

  return { notes, count: notes.length, totalRefunded, byExhibition, byChannel }
}

/** Refund reason recorded on the `sale.return` audit entry, if any. */
export function returnReason(db: Database, creditNoteId: ID): string | undefined {
  return db.audit.find((a) => a.action === 'sale.return' && a.entityId === creditNoteId)?.reason
}

// ---------------------------------------------------------------------------
// Bill payment lifecycle status — derived from existing fields (paidTotal,
// dueTotal, payments[].status). 4 buckets the founder cares about:
//   • paid              — fully collected, nothing pending or bounced.
//   • pending_clearance — any payment with status='pending' (cheque awaiting
//                         deposit/clearance). dueTotal may be > 0 because the
//                         pending payment doesn't count toward paidTotal yet.
//   • partial           — dueTotal > 0 AND no pending AND no bounced. Real
//                         money owed; customer needs to come back and settle.
//   • bounced           — any payment status='bounced' AND dueTotal > 0. The
//                         bill is reopened until the customer covers the gap.
// Bounced takes precedence; pending takes precedence over partial.
// ---------------------------------------------------------------------------
export type BillPaymentStatus = 'paid' | 'pending_clearance' | 'partial' | 'bounced'

export function billPaymentStatus(sale: Sale): BillPaymentStatus {
  const hasBounced = sale.payments.some((p) => p.status === 'bounced')
  if (hasBounced && sale.dueTotal > 0) return 'bounced'
  const hasPending = sale.payments.some((p) => p.status === 'pending')
  if (hasPending) return 'pending_clearance'
  if (sale.dueTotal > 0) return 'partial'
  return 'paid'
}

export const BILL_PAYMENT_STATUS_META: Record<BillPaymentStatus, { label: string; chip: string }> = {
  paid: { label: 'Paid in full', chip: 'bg-emerald-100 text-emerald-700' },
  pending_clearance: { label: 'Pending clearance', chip: 'bg-amber-100 text-amber-700' },
  partial: { label: 'Partial', chip: 'bg-orange-100 text-orange-700' },
  bounced: { label: 'Bounced', chip: 'bg-rose-100 text-rose-700' },
}

// ---------------------------------------------------------------------------
// Customer Mukhi Affinity — marketing-targeted report grouping the customer
// base by which Mukhi-grade products they've purchased. Two views:
//   • By individual Mukhi (1, 2, 3, …) — for tight, mukhi-specific campaigns
//   • By overlapping range (1-5, 5-10, 10-14, 14+) — for broader category
//     campaigns. Ranges are inclusive at both ends per client spec — a
//     customer who bought 5 Mukhi appears in BOTH "1-5" and "5-10".
//
// Returns per-customer aggregates so the marketing list is dedup'd: every
// customer surfaces once per bucket with their total beads + spend + last
// purchase date in that bucket.
// ---------------------------------------------------------------------------
export interface CustomerAffinityRow {
  customerId: ID
  name: string
  phone: string
  email?: string
  /** Beads in this specific bucket (not lifetime). */
  beadsOnBucket: number
  /** Net spend in this bucket — invoices in the bucket minus credit notes against them. */
  totalSpendOnBucket: number
  lastPurchaseAt?: string
  /** All Mukhis the customer has ever bought — useful for the row to show "also bought 6M, 11M". */
  mukhisOwned: number[]
}

export type AffinityRangeKey = '1-5' | '5-10' | '10-14' | '14+'

export const AFFINITY_RANGES: { key: AffinityRangeKey; label: string; match: (m: number) => boolean }[] = [
  { key: '1-5',   label: '1-5 Mukhi',     match: (m) => m >= 1 && m <= 5 },
  { key: '5-10',  label: '5-10 Mukhi',    match: (m) => m >= 5 && m <= 10 },
  { key: '10-14', label: '10-14 Mukhi',   match: (m) => m >= 10 && m <= 14 },
  { key: '14+',   label: '14 Mukhi & above', match: (m) => m >= 14 },
]

export interface CustomerMukhiAffinity {
  byMukhi: { mukhi: number; rows: CustomerAffinityRow[] }[]
  byRange: { range: AffinityRangeKey; label: string; rows: CustomerAffinityRow[] }[]
  /** Every customer's full Mukhi set — drives the "also bought" summary chip. */
  mukhisByCustomer: Map<ID, Set<number>>
}

export function customerMukhiAffinity(db: Database): CustomerMukhiAffinity {
  // Pre-compute refund map per original sale id so we can net-out refunded lines.
  const refundedByOriginal = new Map<ID, Set<ID>>()
  db.sales.filter((s) => s.kind === 'credit_note' && s.relatedSaleId).forEach((cn) => {
    const set = refundedByOriginal.get(cn.relatedSaleId!) ?? new Set<ID>()
    cn.lines.forEach((l) => { if (l.refKind === 'bead') set.add(l.refId) })
    refundedByOriginal.set(cn.relatedSaleId!, set)
  })

  // Walk every invoice line that points at a bead. Group by (customerId, mukhi).
  // Map<customerId, Map<mukhi, { beads, spend, lastAt }>>
  type Agg = { beads: number; spend: number; lastAt?: string }
  const cust = new Map<ID, { all: Map<number, Agg>; total: Set<number> }>()
  db.sales.filter((s) => s.kind !== 'credit_note' && s.status !== 'void').forEach((sale) => {
    const refundedSet = refundedByOriginal.get(sale.id)
    sale.lines.forEach((line) => {
      if (line.refKind !== 'bead') return
      const bead = db.beads.find((b) => b.id === line.refId)
      if (!bead) return
      const isRefunded = !!(refundedSet && refundedSet.has(bead.id))
      if (isRefunded) return  // skip refunded lines from affinity — the customer "returned the interest"

      const c = cust.get(sale.customerId) ?? { all: new Map<number, Agg>(), total: new Set<number>() }
      c.total.add(bead.mukhi)
      const cur = c.all.get(bead.mukhi) ?? { beads: 0, spend: 0, lastAt: undefined }
      cur.beads += 1
      cur.spend += line.lineTotal
      const at = sale.finalizedAt ?? sale.createdAt
      if (!cur.lastAt || at > cur.lastAt) cur.lastAt = at
      c.all.set(bead.mukhi, cur)
      cust.set(sale.customerId, c)
    })
  })

  const customerById = new Map<ID, Customer>(db.customers.map((c) => [c.id, c]))
  const buildRow = (cid: ID, beads: number, spend: number, lastAt: string | undefined, mukhisOwned: number[]): CustomerAffinityRow | undefined => {
    const c = customerById.get(cid)
    if (!c) return undefined
    return {
      customerId: cid,
      name: c.name,
      phone: c.phone,
      email: c.email,
      beadsOnBucket: beads,
      totalSpendOnBucket: spend,
      lastPurchaseAt: lastAt,
      mukhisOwned: mukhisOwned.slice().sort((a, b) => a - b),
    }
  }

  // By individual Mukhi
  const byMukhiMap = new Map<number, CustomerAffinityRow[]>()
  cust.forEach((c, cid) => {
    c.all.forEach((agg, mukhi) => {
      const list = byMukhiMap.get(mukhi) ?? []
      const row = buildRow(cid, agg.beads, agg.spend, agg.lastAt, [...c.total])
      if (row) { list.push(row); byMukhiMap.set(mukhi, list) }
    })
  })
  const byMukhi = [...byMukhiMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([mukhi, rows]) => ({ mukhi, rows: rows.sort((a, b) => b.totalSpendOnBucket - a.totalSpendOnBucket) }))

  // By overlapping range
  const byRange = AFFINITY_RANGES.map(({ key, label, match }) => {
    const rowsByCustomer = new Map<ID, CustomerAffinityRow>()
    cust.forEach((c, cid) => {
      let bucketBeads = 0
      let bucketSpend = 0
      let lastAt: string | undefined
      c.all.forEach((agg, mukhi) => {
        if (!match(mukhi)) return
        bucketBeads += agg.beads
        bucketSpend += agg.spend
        if (!lastAt || (agg.lastAt && agg.lastAt > lastAt)) lastAt = agg.lastAt
      })
      if (bucketBeads === 0) return
      const row = buildRow(cid, bucketBeads, bucketSpend, lastAt, [...c.total])
      if (row) rowsByCustomer.set(cid, row)
    })
    return {
      range: key,
      label,
      rows: [...rowsByCustomer.values()].sort((a, b) => b.totalSpendOnBucket - a.totalSpendOnBucket),
    }
  })

  const mukhisByCustomer = new Map<ID, Set<number>>()
  cust.forEach((c, cid) => mukhisByCustomer.set(cid, c.total))

  return { byMukhi, byRange, mukhisByCustomer }
}

// ============================================================================
// Geo segmentation — group every customer by Country and by City for the
// marketing-list export in the Reports hub. Country falls back to the country
// resolved from the phone number's dial code (helpful for legacy records that
// pre-date the address country field), then to "Unknown". City falls back to
// the legacy customer.city scalar, then to "Unknown". Lifetime spend is net of
// credit notes — matches the rule used everywhere else (see netRevenue).
// ============================================================================

export interface CustomerGeoRow {
  customerId: ID
  name: string
  phone: string
  email?: string
  country: string
  city: string
  lifetimeSpend: number
  invoiceCount: number
  lastPurchaseAt?: ISODate
}

export interface CustomerGeoSegments {
  byCountry: { country: string; rows: CustomerGeoRow[] }[]
  /** City buckets carry their resolved country so the panel can show
   *  "Mumbai, India" and the city CSV can include the parent country. */
  byCity: { city: string; country: string; rows: CustomerGeoRow[] }[]
  /** Distinct country list — drives the optional country filter when the
   *  panel is in city mode. Sorted alphabetically. */
  countries: string[]
}

export function customerGeoSegments(
  db: Database,
  resolveCountry: (phone: string) => string,
): CustomerGeoSegments {
  // Pre-aggregate per customer in a single pass over sales so we don't do an
  // O(customers × sales) walk inside the country / city group loops.
  const spend = new Map<ID, number>()
  const invoices = new Map<ID, number>()
  const lastAt = new Map<ID, ISODate>()
  db.sales.filter((s) => s.status !== 'void').forEach((s) => {
    const delta = s.kind === 'credit_note' ? -s.grandTotal : s.grandTotal
    spend.set(s.customerId, (spend.get(s.customerId) ?? 0) + delta)
    if (s.kind !== 'credit_note') invoices.set(s.customerId, (invoices.get(s.customerId) ?? 0) + 1)
    const at = s.finalizedAt ?? s.createdAt
    const prev = lastAt.get(s.customerId)
    if (!prev || at > prev) lastAt.set(s.customerId, at)
  })

  const rows: CustomerGeoRow[] = db.customers.map((c) => {
    const country = (c.billingAddress?.country?.trim() || resolveCountry(c.phone) || 'Unknown')
    const city = (c.billingAddress?.city?.trim() || c.city?.trim() || 'Unknown')
    return {
      customerId: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      country, city,
      lifetimeSpend: Math.max(0, spend.get(c.id) ?? 0),
      invoiceCount: invoices.get(c.id) ?? 0,
      lastPurchaseAt: lastAt.get(c.id),
    }
  })

  const countryMap = new Map<string, CustomerGeoRow[]>()
  rows.forEach((r) => {
    const list = countryMap.get(r.country) ?? []
    list.push(r); countryMap.set(r.country, list)
  })

  // City buckets are keyed `${city}::${country}` so two distinct "Springfield"
  // cities in different countries stay separate; we surface country alongside
  // city in the panel and the CSV so the marketer always sees which one.
  const cityMap = new Map<string, { city: string; country: string; rows: CustomerGeoRow[] }>()
  rows.forEach((r) => {
    const key = `${r.city}::${r.country}`
    const cur = cityMap.get(key) ?? { city: r.city, country: r.country, rows: [] }
    cur.rows.push(r); cityMap.set(key, cur)
  })

  const sortRows = (a: CustomerGeoRow, b: CustomerGeoRow) => b.lifetimeSpend - a.lifetimeSpend
  const byCountry = [...countryMap.entries()]
    .map(([country, rs]) => ({ country, rows: rs.sort(sortRows) }))
    .sort((a, b) => b.rows.length - a.rows.length)
  const byCity = [...cityMap.values()]
    .map((b) => ({ ...b, rows: b.rows.sort(sortRows) }))
    .sort((a, b) => b.rows.length - a.rows.length)
  const countries = [...new Set(rows.map((r) => r.country))].sort()

  return { byCountry, byCity, countries }
}

// ---------------------------------------------------------------------------
// Customer Ledger — one customer's complete history across every channel and
// every recommender. Founders use this for puja-anniversary follow-ups + to
// see who built the relationship (primary recommender vs occasional ones).
// All data is derived; no schema change.
// ---------------------------------------------------------------------------
export interface CustomerLedger {
  customer: Customer
  bills: Sale[]                                      // invoices only, newest first
  creditNotes: Sale[]                                // refunds linked to those bills
  // Headline stats
  lifetimeSpend: number                              // net of refunds
  invoiceCount: number
  refundedAmount: number
  averageBill: number
  outstandingDue: number                             // sum of dueTotal across non-paid invoices
  daysSinceLastVisit?: number
  lastVisitAt?: string
  firstVisitAt?: string
  // Breakdowns
  byRecommender: { userId?: ID; name: string; revenue: number; bills: number; lastSaleAt?: string }[]
  byChannel: { channel: SaleChannel; revenue: number; bills: number }[]
  primaryRecommenderUserId?: ID                       // highest-revenue rec for this customer
}

export function customerLedger(db: Database, customerId: ID): CustomerLedger | undefined {
  const customer = db.customers.find((c) => c.id === customerId)
  if (!customer) return undefined

  const allSales = db.sales.filter((s) => s.customerId === customerId && s.status !== 'void')
  const bills = allSales
    .filter((s) => s.kind !== 'credit_note')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const creditNotes = allSales
    .filter((s) => s.kind === 'credit_note')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const lifetimeSpend = netRevenue(allSales)
  const invoiceCount = bills.length
  const refundedAmount = creditNotes.reduce((s, cn) => s + cn.grandTotal, 0)
  const averageBill = invoiceCount > 0 ? Math.round(bills.reduce((s, b) => s + b.grandTotal, 0) / invoiceCount) : 0
  const outstandingDue = bills.reduce((s, b) => s + b.dueTotal, 0)

  const sortedByDateDesc = [...bills].sort((a, b) => (b.finalizedAt ?? b.createdAt).localeCompare(a.finalizedAt ?? a.createdAt))
  const sortedByDateAsc = [...bills].sort((a, b) => (a.finalizedAt ?? a.createdAt).localeCompare(b.finalizedAt ?? b.createdAt))
  const lastVisitAt = sortedByDateDesc[0]?.finalizedAt ?? sortedByDateDesc[0]?.createdAt
  const firstVisitAt = sortedByDateAsc[0]?.finalizedAt ?? sortedByDateAsc[0]?.createdAt
  const daysSinceLastVisit = lastVisitAt ? daysBetween(lastVisitAt, nowISO()) : undefined

  // Per-recommender — net of refunds for this customer. The recommender on a
  // credit note represents the approver, not the original seller, so refunds
  // are attributed back to the original invoice's recommender by walking
  // relatedSaleId. This keeps commission math honest.
  const recMap = new Map<string, { userId?: ID; name: string; revenue: number; bills: number; lastSaleAt?: string }>()
  bills.forEach((s) => {
    const key = s.recommenderUserId ?? 'unknown'
    const name = s.recommenderUserId ? userName(db, s.recommenderUserId) : 'Unattributed'
    const cur = recMap.get(key) ?? { userId: s.recommenderUserId, name, revenue: 0, bills: 0, lastSaleAt: undefined }
    cur.revenue += s.grandTotal
    cur.bills += 1
    const at = s.finalizedAt ?? s.createdAt
    if (!cur.lastSaleAt || at > cur.lastSaleAt) cur.lastSaleAt = at
    recMap.set(key, cur)
  })
  creditNotes.forEach((cn) => {
    const original = cn.relatedSaleId ? bills.find((b) => b.id === cn.relatedSaleId) : undefined
    const key = original?.recommenderUserId ?? cn.recommenderUserId ?? 'unknown'
    const cur = recMap.get(key)
    if (cur) cur.revenue -= cn.grandTotal
  })
  const byRecommender = [...recMap.values()].sort((a, b) => b.revenue - a.revenue)
  const primaryRecommenderUserId = byRecommender[0]?.userId

  // Per-channel — same net-of-refunds math.
  const chMap = new Map<SaleChannel, { channel: SaleChannel; revenue: number; bills: number }>()
  bills.forEach((s) => {
    const cur = chMap.get(s.channel) ?? { channel: s.channel, revenue: 0, bills: 0 }
    cur.revenue += s.grandTotal
    cur.bills += 1
    chMap.set(s.channel, cur)
  })
  creditNotes.forEach((cn) => {
    const cur = chMap.get(cn.channel)
    if (cur) cur.revenue -= cn.grandTotal
  })
  const byChannel = [...chMap.values()].sort((a, b) => b.revenue - a.revenue)

  return {
    customer, bills, creditNotes,
    lifetimeSpend, invoiceCount, refundedAmount, averageBill, outstandingDue,
    daysSinceLastVisit, lastVisitAt, firstVisitAt,
    byRecommender, byChannel, primaryRecommenderUserId,
  }
}

/**
 * Find candidate bills for the "Receive payment" widget — matches on bill no,
 * frozen customer-snapshot name + phone, or live master name + phone. Hides
 * already-fully-paid invoices because there's nothing to receive on those.
 * Credit notes are excluded entirely (they're refunds, not collectibles).
 */
export function findBillsForPayment(db: Database, query: string, limit = 8) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const digits = q.replace(/\D/g, '')
  return db.sales
    .filter((s) => s.kind !== 'credit_note')
    .filter((s) => billPaymentStatus(s) !== 'paid')
    .map((s) => {
      const cust = saleCustomer(db, s)
      const name = (cust?.name ?? '').toLowerCase()
      const phoneDigits = (cust?.phone ?? '').replace(/\D/g, '')
      const matchBill = s.billNo.toLowerCase().includes(q)
      const matchName = name.includes(q)
      const matchPhone = digits.length >= 4 && phoneDigits.length >= 4 && phoneDigits.includes(digits)
      const score = (matchBill ? 3 : 0) + (matchName ? 2 : 0) + (matchPhone ? 2 : 0)
      return { sale: s, customerName: cust?.name ?? '—', score }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

// ---------------------------------------------------------------------------
// Bead Passport mode 2 — aged-stock dashboard.
//
// Every unsold certified bead bucketed by days-since-RRTL-test so the founder
// can see slow movers at a glance ("23 beads tested >180 days ago, still on
// the shelf"). Optional filters (mukhi / sizeTier / locationId) narrow the
// view. Reads purely from existing data (Certificate.testedAt + bead state +
// livePrice / costValue) — zero schema change. Buckets chosen at 30/90/180
// days because that's the cadence the client mentioned for re-evaluating
// pricing/conversion on the slow-moving end.
// ---------------------------------------------------------------------------
export type AgeBucketKey = '0_30' | '30_90' | '90_180' | '180_plus'
export interface AgeBucket { key: AgeBucketKey; label: string; minDays: number; maxDays?: number; beads: Bead[]; count: number; totalValue: number }

export const AGE_BUCKETS_META: { key: AgeBucketKey; label: string; minDays: number; maxDays?: number; tint: string }[] = [
  { key: '0_30',     label: '0-30 days',   minDays: 0,   maxDays: 30,  tint: 'bg-emerald-100 text-emerald-700' },
  { key: '30_90',    label: '30-90 days',  minDays: 30,  maxDays: 90,  tint: 'bg-sky-100 text-sky-700' },
  { key: '90_180',   label: '90-180 days', minDays: 90,  maxDays: 180, tint: 'bg-amber-100 text-amber-700' },
  { key: '180_plus', label: '180+ days',   minDays: 180,                tint: 'bg-rose-100 text-rose-700' },
]

const UNSOLD_STATES: BeadState[] = ['certified', 'sellable', 'reserved']

export interface AgedStockFilters { mukhi?: number; sizeTier?: string; locationId?: ID }

export interface AgedStockReport {
  buckets: AgeBucket[]
  totalCount: number
  totalValue: number
  /** Median days-in-stock across all unsold beads in the filtered set. */
  medianDays: number
  /** The single oldest unsold bead, if any — useful for the "oldest in stock" headline. */
  oldest?: { bead: Bead; days: number }
}

export function agedStockReport(db: Database, filters: AgedStockFilters = {}): AgedStockReport {
  const now = nowISO()
  const candidates = db.beads.filter((b) => {
    if (!UNSOLD_STATES.includes(b.state)) return false
    if (filters.mukhi != null && b.mukhi !== filters.mukhi) return false
    if (filters.sizeTier && b.sizeTier !== filters.sizeTier) return false
    if (filters.locationId && b.locationId !== filters.locationId) return false
    return true
  })

  // Days since tested. Falls back to bead.createdAt for beads that somehow lack
  // a certificate (shouldn't happen post-cert but keep defensive). For age-in-
  // stock the testedAt anchor is the right semantic — that's when the bead
  // became saleable.
  const withDays = candidates.map((b) => {
    const cert = b.certificateId ? db.certificates.find((c) => c.id === b.certificateId) : db.certificates.find((c) => c.beadId === b.id)
    const anchor = cert?.testedAt ?? b.createdAt
    const days = daysBetween(anchor, now)
    return { bead: b, days }
  })

  const buckets: AgeBucket[] = AGE_BUCKETS_META.map((meta) => {
    const inBucket = withDays.filter(({ days }) => days >= meta.minDays && (meta.maxDays == null || days < meta.maxDays))
    return {
      key: meta.key,
      label: meta.label,
      minDays: meta.minDays,
      maxDays: meta.maxDays,
      beads: inBucket.map((x) => x.bead),
      count: inBucket.length,
      totalValue: inBucket.reduce((s, { bead }) => s + (livePrice(db, bead) || bead.costValue || 0), 0),
    }
  })

  const totalCount = withDays.length
  const totalValue = buckets.reduce((s, b) => s + b.totalValue, 0)
  const sortedDays = [...withDays].sort((a, b) => a.days - b.days)
  const medianDays = sortedDays.length === 0 ? 0
    : sortedDays.length % 2 === 1 ? sortedDays[(sortedDays.length - 1) / 2].days
    : Math.round((sortedDays[sortedDays.length / 2 - 1].days + sortedDays[sortedDays.length / 2].days) / 2)
  const oldestEntry = [...withDays].sort((a, b) => b.days - a.days)[0]
  const oldest = oldestEntry ? { bead: oldestEntry.bead, days: oldestEntry.days } : undefined

  return { buckets, totalCount, totalValue, medianDays, oldest }
}

// ---------------------------------------------------------------------------
// Age-at-sale histogram — for every SOLD bead in a date window, how many days
// passed between RRTL test and customer purchase. Pairs the aged-stock view
// with a portfolio-velocity readout: "median bead sells 47 days after test;
// 6 beads have sat for more than 90 days." Optional `from`/`to` filter the
// sale.finalizedAt window (the customer-facing event, not the testedAt).
// ---------------------------------------------------------------------------
export interface AgeAtSaleHistogram {
  buckets: { key: AgeBucketKey; label: string; count: number; totalRevenue: number }[]
  totalSold: number
  medianDays: number
  meanDays: number
  fastest?: { bead: Bead; days: number; sale: Sale }
  slowest?: { bead: Bead; days: number; sale: Sale }
}

export function ageAtSaleHistogram(db: Database, filters: { from?: string; to?: string } = {}): AgeAtSaleHistogram {
  const lo = filters.from ? new Date(`${filters.from}T00:00:00`).getTime() : -Infinity
  const hi = filters.to ? new Date(`${filters.to}T23:59:59.999`).getTime() : Infinity

  // Walk every invoice line for the period and resolve to a bead + tested-at.
  // Credit notes don't count toward "sold" velocity (a refund is a different signal).
  const rows: { bead: Bead; days: number; sale: Sale }[] = []
  db.sales.filter((s) => s.kind !== 'credit_note').forEach((sale) => {
    const t = +new Date(sale.finalizedAt ?? sale.createdAt)
    if (t < lo || t > hi) return
    sale.lines.forEach((l) => {
      if (l.refKind !== 'bead') return
      const bead = db.beads.find((b) => b.id === l.refId)
      if (!bead) return
      const cert = bead.certificateId ? db.certificates.find((c) => c.id === bead.certificateId) : db.certificates.find((c) => c.beadId === bead.id)
      if (!cert) return
      const days = Math.max(0, daysBetween(cert.testedAt, sale.finalizedAt ?? sale.createdAt))
      rows.push({ bead, days, sale })
    })
  })

  const buckets = AGE_BUCKETS_META.map((meta) => {
    const inBucket = rows.filter(({ days }) => days >= meta.minDays && (meta.maxDays == null || days < meta.maxDays))
    return {
      key: meta.key,
      label: meta.label,
      count: inBucket.length,
      totalRevenue: inBucket.reduce((s, { sale }) => s + sale.grandTotal, 0),
    }
  })

  const sortedByDays = [...rows].sort((a, b) => a.days - b.days)
  const totalSold = rows.length
  const medianDays = sortedByDays.length === 0 ? 0
    : sortedByDays.length % 2 === 1 ? sortedByDays[(sortedByDays.length - 1) / 2].days
    : Math.round((sortedByDays[sortedByDays.length / 2 - 1].days + sortedByDays[sortedByDays.length / 2].days) / 2)
  const meanDays = totalSold === 0 ? 0 : Math.round(rows.reduce((s, x) => s + x.days, 0) / totalSold)

  return {
    buckets,
    totalSold,
    medianDays,
    meanDays,
    fastest: sortedByDays[0],
    slowest: sortedByDays[sortedByDays.length - 1],
  }
}

// ---------------------------------------------------------------------------
// Sold beads (Bead Passport mode 3) — every certified bead that has been sold,
// with the customer, recommender, channel, and bead age at the moment of sale.
// Founder-facing "who bought what" ledger that pairs with the per-bead passport
// (click any row → Mode 1 passport opens with that barcode pre-filled).
//
// Credit notes (returns) are NOT rows on their own — they show as a "Refunded"
// flag on the original invoice row, so the founder still sees the sale event
// happened but knows the money came back.
// ---------------------------------------------------------------------------
export interface SoldBeadsFilters {
  from?: string
  to?: string
  customerId?: ID
  recommenderUserId?: ID
  channel?: SaleChannel
  mukhi?: number
}

export interface SoldBeadRow {
  bead: Bead
  sale: Sale
  saleLine: SaleLine
  /** Live customer master if available, else the frozen snapshot from the sale. */
  customerName: string
  recommenderUserId?: ID
  channel: SaleChannel
  exhibitionId?: ID
  testedAt?: string
  soldAt: string
  /** Days the bead sat between RRTL testing and the sale (undefined if no cert). */
  daysAtSale?: number
  /** True when a linked credit note refunded this specific bead line. */
  refunded: boolean
}

export interface SoldBeadsReport {
  rows: SoldBeadRow[]
  count: number
  totalRevenue: number
  refundedCount: number
  medianDays: number
  topCustomer?: { name: string; revenue: number; count: number }
  topRecommenderUserId?: ID
}

export function soldBeadsReport(db: Database, filters: SoldBeadsFilters = {}): SoldBeadsReport {
  const lo = filters.from ? new Date(`${filters.from}T00:00:00`).getTime() : -Infinity
  const hi = filters.to ? new Date(`${filters.to}T23:59:59.999`).getTime() : Infinity

  // Pre-compute the refund set — { saleId → Set<beadId> } — so the row pass below
  // can flag refunded lines in O(1). Walk every credit note, look at its line refs.
  const refundedByOriginal = new Map<ID, Set<ID>>()
  db.sales.filter((s) => s.kind === 'credit_note' && s.relatedSaleId).forEach((cn) => {
    const set = refundedByOriginal.get(cn.relatedSaleId!) ?? new Set<ID>()
    cn.lines.forEach((l) => { if (l.refKind === 'bead') set.add(l.refId) })
    refundedByOriginal.set(cn.relatedSaleId!, set)
  })

  const rows: SoldBeadRow[] = []
  db.sales.filter((s) => s.kind !== 'credit_note' && s.status !== 'void').forEach((sale) => {
    const t = +new Date(sale.finalizedAt ?? sale.createdAt)
    if (t < lo || t > hi) return
    if (filters.customerId && sale.customerId !== filters.customerId) return
    if (filters.recommenderUserId && sale.recommenderUserId !== filters.recommenderUserId) return
    if (filters.channel && sale.channel !== filters.channel) return
    sale.lines.forEach((line) => {
      if (line.refKind !== 'bead') return
      const bead = db.beads.find((b) => b.id === line.refId)
      if (!bead) return
      if (filters.mukhi != null && bead.mukhi !== filters.mukhi) return
      const cert = bead.certificateId ? db.certificates.find((c) => c.id === bead.certificateId) : db.certificates.find((c) => c.beadId === bead.id)
      const soldAt = sale.finalizedAt ?? sale.createdAt
      const daysAtSale = cert?.testedAt ? Math.max(0, daysBetween(cert.testedAt, soldAt)) : undefined
      const customerName = sale.customerSnapshot?.name ?? db.customers.find((c) => c.id === sale.customerId)?.name ?? '—'
      const refundedSet = refundedByOriginal.get(sale.id)
      rows.push({
        bead,
        sale,
        saleLine: line,
        customerName,
        recommenderUserId: sale.recommenderUserId,
        channel: sale.channel,
        exhibitionId: sale.exhibitionId,
        testedAt: cert?.testedAt,
        soldAt,
        daysAtSale,
        refunded: !!(refundedSet && refundedSet.has(bead.id)),
      })
    })
  })

  rows.sort((a, b) => b.soldAt.localeCompare(a.soldAt))

  const totalRevenue = rows.reduce((s, r) => s + (r.refunded ? 0 : r.saleLine.lineTotal), 0)
  const refundedCount = rows.filter((r) => r.refunded).length
  const dayList = rows.filter((r) => r.daysAtSale != null).map((r) => r.daysAtSale!).sort((a, b) => a - b)
  const medianDays = dayList.length === 0 ? 0
    : dayList.length % 2 === 1 ? dayList[(dayList.length - 1) / 2]
    : Math.round((dayList[dayList.length / 2 - 1] + dayList[dayList.length / 2]) / 2)

  // Top customer by NET revenue (excludes refunded rows).
  const custMap = new Map<string, { name: string; revenue: number; count: number }>()
  rows.forEach((r) => {
    if (r.refunded) return
    const key = r.sale.customerId
    const cur = custMap.get(key) ?? { name: r.customerName, revenue: 0, count: 0 }
    cur.revenue += r.saleLine.lineTotal
    cur.count += 1
    custMap.set(key, cur)
  })
  const topCustomer = [...custMap.values()].sort((a, b) => b.revenue - a.revenue)[0]

  // Top recommender by net revenue.
  const recMap = new Map<ID, number>()
  rows.forEach((r) => {
    if (r.refunded || !r.recommenderUserId) return
    recMap.set(r.recommenderUserId, (recMap.get(r.recommenderUserId) ?? 0) + r.saleLine.lineTotal)
  })
  const topRecommenderUserId = [...recMap.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]

  return {
    rows,
    count: rows.length,
    totalRevenue,
    refundedCount,
    medianDays,
    topCustomer,
    topRecommenderUserId,
  }
}

// ---------------------------------------------------------------------------
// Broken products report — every Combination that's been broken back into its
// component beads (Saraswati Bandh dismantled at a customer's request, custom
// combination broken for spare parts, etc.). Tracks the LIVE fate of each
// component (sold / still on-site at the original exhibition / returned to
// Mumbai / other) so the founder can audit "what happened after we broke it"
// in one place without trawling every bead's passport individually.
// ---------------------------------------------------------------------------
export interface BrokenProductsFilters {
  from?: string
  to?: string
  brokenByUserId?: ID
}

export interface BrokenComponentRow {
  bead: Bead
  /** Pre-resolved bucket for tile/chip rendering. */
  fate: 'sold' | 'on_site' | 'in_mumbai' | 'recombined' | 'missing' | 'broken' | 'other'
  saleId?: ID
}

export interface BrokenProductRow {
  combo: Combination
  brokenByUserId?: ID
  brokenAt?: string
  reason?: string
  exhibitionId?: ID
  components: BrokenComponentRow[]
  componentCount: number
  soldCount: number
  onSiteCount: number
  inMumbaiCount: number
  recombinedCount: number
  otherCount: number
}

export interface BrokenProductsReport {
  rows: BrokenProductRow[]
  count: number
  totalComponents: number
  totalSold: number
  totalInMumbai: number
  totalOnSite: number
}

export function brokenProductsReport(db: Database, filters: BrokenProductsFilters = {}): BrokenProductsReport {
  const lo = filters.from ? new Date(`${filters.from}T00:00:00`).getTime() : -Infinity
  const hi = filters.to ? new Date(`${filters.to}T23:59:59.999`).getTime() : Infinity

  const broken = db.combinations.filter((c) => c.state === 'broken')
  const rows: BrokenProductRow[] = []
  broken.forEach((combo) => {
    const at = combo.brokenInfo?.at
    if (at) {
      const t = +new Date(at)
      if (t < lo || t > hi) return
    }
    if (filters.brokenByUserId && combo.brokenInfo?.brokenByUserId !== filters.brokenByUserId) return

    // Determine the exhibition context — combinations that were dispatched to an
    // exhibition (or built on-site) get a non-Mumbai locationId. We use this to
    // distinguish "still on-site" from "returned to Mumbai".
    const exLoc = db.locations.find((l) => l.id === combo.locationId && l.type === 'exhibition')
    const exhibitionId = exLoc?.exhibitionId

    const components: BrokenComponentRow[] = combo.componentBeadIds.map((bid) => {
      const bead = db.beads.find((b) => b.id === bid)
      if (!bead) return { bead: { id: bid } as Bead, fate: 'other' as const }
      const isMumbai = bead.locationId === 'loc_mum'
      const onSiteAtBreakLocation = !!exLoc && bead.locationId === exLoc.id
      let fate: BrokenComponentRow['fate'] = 'other'
      if (bead.state === 'sold') fate = 'sold'
      else if (bead.state === 'missing') fate = 'missing'
      else if (bead.state === 'broken') fate = 'broken'
      else if (bead.state === 'recombined') fate = 'recombined'
      else if (onSiteAtBreakLocation) fate = 'on_site'
      else if (isMumbai) fate = 'in_mumbai'
      else fate = 'other'
      return { bead, fate, saleId: bead.soldSaleId }
    })

    const soldCount = components.filter((c) => c.fate === 'sold').length
    const onSiteCount = components.filter((c) => c.fate === 'on_site').length
    const inMumbaiCount = components.filter((c) => c.fate === 'in_mumbai').length
    const recombinedCount = components.filter((c) => c.fate === 'recombined').length
    const otherCount = components.filter((c) => c.fate === 'other' || c.fate === 'missing' || c.fate === 'broken').length

    rows.push({
      combo,
      brokenByUserId: combo.brokenInfo?.brokenByUserId,
      brokenAt: at,
      reason: combo.brokenInfo?.reason,
      exhibitionId,
      components,
      componentCount: components.length,
      soldCount, onSiteCount, inMumbaiCount, recombinedCount, otherCount,
    })
  })

  rows.sort((a, b) => (b.brokenAt ?? '').localeCompare(a.brokenAt ?? ''))

  return {
    rows,
    count: rows.length,
    totalComponents: rows.reduce((s, r) => s + r.componentCount, 0),
    totalSold: rows.reduce((s, r) => s + r.soldCount, 0),
    totalInMumbai: rows.reduce((s, r) => s + r.inMumbaiCount, 0),
    totalOnSite: rows.reduce((s, r) => s + r.onSiteCount, 0),
  }
}

// ---------------------------------------------------------------------------
// Bead Movements report — portfolio-level view of every bead's journey across
// locations. The Bead Passport drills into ONE bead; this is the multi-bead
// counterpart that surfaces round-trip and multi-trip beads (left Mumbai,
// came back without selling). Sold beads excluded by default since the founder
// already sees those via Sold Beads / Customer ledger.
// ---------------------------------------------------------------------------
export type BeadMovementStatus = 'in_motion' | 'round_tripped' | 'multi_trip' | 'settled' | 'broken' | 'missing'

export interface BeadJourneyHop {
  location?: Location
  arrivedAt: ISODate
  /** Set when the bead has moved on from this location; undefined for the current hop. */
  leftAt?: ISODate
  durationDays: number
  /** True when this hop is a Mumbai "home" location (founder vault / warehouse / Mumbai retail). */
  isHome: boolean
  /** True when this hop is an outbound destination (exhibition or non-Mumbai retail store). */
  isOutbound: boolean
}

export interface BeadMovementRow {
  bead: Bead
  status: BeadMovementStatus
  hops: BeadJourneyHop[]
  hopCount: number
  /** Outbound trips = times the bead landed at an exhibition / non-Mumbai store. */
  tripCount: number
  currentLocation?: Location
  firstSeenAt: ISODate
  lastEventAt: ISODate
  firstDispatchAt?: ISODate
  daysSinceFirstDispatch?: number
  daysSinceLastMovement: number
  events: Movement[]
}

export interface BeadMovementsFilters {
  status?: BeadMovementStatus | 'all' | 'all_unsold'
  mukhi?: number
  currentLocationId?: ID
}

export interface BeadMovementsReport {
  rows: BeadMovementRow[]
  totals: { tracked: number; inMotion: number; roundTripped: number; multiTrip: number; settled: number; brokenOrMissing: number }
}

/** True for Mumbai "home" locations — founder vault, central warehouse, Mumbai retail. */
function isHomeLocation(loc: Location | undefined): boolean {
  if (!loc) return false
  if (loc.city !== 'Mumbai') return false
  return loc.type === 'founder_store' || loc.type === 'warehouse' || loc.type === 'retail_store'
}

/** True for outbound destinations — exhibitions or non-Mumbai retail stores. */
function isOutboundLocation(loc: Location | undefined): boolean {
  if (!loc) return false
  if (loc.type === 'exhibition') return true
  if (loc.type === 'retail_store' && loc.city !== 'Mumbai') return true
  return false
}

export function beadMovements(db: Database, filters: BeadMovementsFilters = {}): BeadMovementsReport {
  const status = filters.status ?? 'all_unsold'
  const today = new Date(nowISO()).getTime()

  // Index movements by entityId once for O(1) lookup per bead.
  const movementsByEntity = new Map<ID, Movement[]>()
  db.movements.forEach((m) => {
    if (m.entityKind !== 'bead') return
    const arr = movementsByEntity.get(m.entityId) ?? []
    arr.push(m)
    movementsByEntity.set(m.entityId, arr)
  })

  const rows: BeadMovementRow[] = []
  db.beads.forEach((bead) => {
    // Hide sold + archived from this view — they already have their own surfaces.
    if (bead.state === 'sold' || bead.state === 'archived') return

    const recorded = (movementsByEntity.get(bead.id) ?? []).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    // Synthesize a starting event for beads that pre-date the Movement table or
    // were imported without one — so every bead in stock surfaces here with at
    // least its current location, not just the few that already have an audit row.
    const events = recorded.length > 0 ? recorded : [{
      id: `_synthetic_${bead.id}`,
      entityKind: 'bead' as const,
      entityId: bead.id,
      type: 'inward' as const,
      toLocationId: bead.locationId,
      toState: bead.state,
      byUserId: bead.custodianUserId ?? '',
      createdAt: bead.createdAt,
      note: 'Initial inventory position (no recorded movement history)',
    }]

    // Walk events chronologically to compute hops (collapse consecutive same-location moves).
    const hops: BeadJourneyHop[] = []
    let currentLocId: ID | undefined
    let firstDispatchAt: ISODate | undefined
    let tripCount = 0
    events.forEach((ev) => {
      // First, count outbound trips — each 'accept' or 'state_change' that lands the bead at
      // an outbound destination. This counts how many times the bead actually arrived out there.
      if (ev.toLocationId && ev.toLocationId !== currentLocId) {
        const newLoc = db.locations.find((l) => l.id === ev.toLocationId)
        const arrivedAt = ev.createdAt
        // Close the previous hop (set leftAt + duration).
        if (hops.length > 0) {
          const prev = hops[hops.length - 1]
          prev.leftAt = arrivedAt
          prev.durationDays = Math.max(0, daysBetween(prev.arrivedAt, arrivedAt))
        }
        const isOutbound = isOutboundLocation(newLoc)
        hops.push({
          location: newLoc,
          arrivedAt,
          durationDays: 0,
          isHome: isHomeLocation(newLoc),
          isOutbound,
        })
        if (isOutbound) tripCount += 1
        if (isOutbound && !firstDispatchAt) firstDispatchAt = arrivedAt
        currentLocId = ev.toLocationId
      }
    })
    // Final hop's duration = days from arrival until now.
    if (hops.length > 0) {
      const last = hops[hops.length - 1]
      last.durationDays = Math.max(0, daysBetween(last.arrivedAt, nowISO()))
    }

    const currentLocation = db.locations.find((l) => l.id === bead.locationId)
    const currentlyOutbound = isOutboundLocation(currentLocation) || bead.state === 'reserved'

    // Status priority — exclusive label assignment.
    let st: BeadMovementStatus
    if (bead.state === 'broken') st = 'broken'
    else if (bead.state === 'missing') st = 'missing'
    else if (currentlyOutbound) st = 'in_motion'
    else if (tripCount >= 2) st = 'multi_trip'
    else if (tripCount === 1) st = 'round_tripped'
    else st = 'settled'

    const firstSeenAt = events[0].createdAt
    const lastEventAt = events[events.length - 1].createdAt
    const row: BeadMovementRow = {
      bead,
      status: st,
      hops,
      hopCount: hops.length,
      tripCount,
      currentLocation,
      firstSeenAt,
      lastEventAt,
      firstDispatchAt,
      daysSinceFirstDispatch: firstDispatchAt ? Math.max(0, daysBetween(firstDispatchAt, nowISO())) : undefined,
      daysSinceLastMovement: Math.max(0, Math.floor((today - new Date(lastEventAt).getTime()) / 86400000)),
      events,
    }
    rows.push(row)
  })

  // Apply filters (status, mukhi, current location).
  const filtered = rows.filter((r) => {
    if (filters.mukhi != null && r.bead.mukhi !== filters.mukhi) return false
    if (filters.currentLocationId && r.bead.locationId !== filters.currentLocationId) return false
    if (status === 'all' || status === 'all_unsold') return true
    return r.status === status
  })

  // Sort: most recent activity first (lastEventAt desc).
  filtered.sort((a, b) => b.lastEventAt.localeCompare(a.lastEventAt))

  const totals = {
    tracked: rows.length,
    inMotion: rows.filter((r) => r.status === 'in_motion').length,
    roundTripped: rows.filter((r) => r.status === 'round_tripped').length,
    multiTrip: rows.filter((r) => r.status === 'multi_trip').length,
    settled: rows.filter((r) => r.status === 'settled').length,
    brokenOrMissing: rows.filter((r) => r.status === 'broken' || r.status === 'missing').length,
  }

  return { rows: filtered, totals }
}

export const BEAD_MOVEMENT_META: Record<BeadMovementStatus, { label: string; chip: string }> = {
  in_motion:      { label: 'In motion',      chip: 'bg-sky-100 text-sky-700' },
  round_tripped:  { label: 'Round-tripped',  chip: 'bg-amber-100 text-amber-700' },
  multi_trip:     { label: 'Multi-trip',     chip: 'bg-rose-100 text-rose-700' },
  settled:        { label: 'Settled',        chip: 'bg-emerald-100 text-emerald-700' },
  broken:         { label: 'Broken',         chip: 'bg-red-100 text-red-700' },
  missing:        { label: 'Missing',        chip: 'bg-red-100 text-red-700' },
}

// ---------------------------------------------------------------------------
// Feedback routing
//
// Every sale gets a Feedback row at billing time (createSale). Once the
// customer submits, *somebody* on the team needs to read & act on it. That
// somebody is normally the tagged recommender. For direct website sales with
// no recommender, the fallback chain is: Customer Support → Founder → Admin.
// This selector picks the right user + tags the route reason so the inbox
// label reads naturally ("Direct sale — routed to Support").
// ---------------------------------------------------------------------------
export type FeedbackRouteKind = 'recommender' | 'support' | 'admin'
export interface FeedbackRoute {
  userId?: ID
  kind: FeedbackRouteKind
}
export interface FeedbackStatsForUser {
  /** Bills routed to this user that haven't been notified yet OR the customer
   *  hasn't submitted. Counts as "Pending request" or "Awaiting send". */
  pendingCount: number
  /** Customer-submitted, not yet replied/resolved. */
  awaitingReplyCount: number
  /** All submitted feedback to this user (lifetime). */
  totalSubmitted: number
  /** Average customer rating (1-5) across totalSubmitted. */
  avgRating: number | null
  /** Positive / negative / neutral split of submitted rows. */
  sentimentBreakdown: { positive: number; negative: number; neutral: number }
  /** Average time (hours) between customer submission and the recommender's
   *  first respond / resolve. null when no responses yet. */
  avgResponseHours: number | null
  /** Most-recent five rows routed to the user (any state) — for inline display. */
  latest: Feedback[]
}

export function feedbackStatsForUser(db: Database, userId: ID): FeedbackStatsForUser {
  const mine = db.feedback.filter((f) => f.routedToUserId === userId)
  const submitted = mine.filter((f) => !!f.submittedAt)
  const pendingCount = mine.filter((f) => !f.submittedAt && (f.status === 'pending' || f.status === 'sent')).length
  const awaitingReplyCount = submitted.filter((f) => f.status !== 'closed' && !f.respondedByUserId).length
  const ratings = submitted.map((f) => f.rating).filter((r): r is number => typeof r === 'number')
  const avgRating = ratings.length > 0 ? ratings.reduce((s, r) => s + r, 0) / ratings.length : null
  const sentimentBreakdown = {
    positive: submitted.filter((f) => f.sentiment === 'positive').length,
    negative: submitted.filter((f) => f.sentiment === 'negative').length,
    neutral: submitted.filter((f) => !f.sentiment).length,
  }
  // Response time = first respondedAt after submittedAt; only counts rows the
  // user actually replied to (responseNote set) or marked resolved themselves.
  const responseTimes = submitted
    .filter((f) => f.respondedAt && f.submittedAt && f.respondedAt > f.submittedAt && (f.responseNote || f.status === 'closed'))
    .map((f) => (new Date(f.respondedAt!).getTime() - new Date(f.submittedAt!).getTime()) / 3600000)
  const avgResponseHours = responseTimes.length > 0 ? responseTimes.reduce((s, h) => s + h, 0) / responseTimes.length : null
  const latest = [...mine].sort((a, b) => (b.submittedAt ?? b.createdAt).localeCompare(a.submittedAt ?? a.createdAt)).slice(0, 5)
  return { pendingCount, awaitingReplyCount, totalSubmitted: submitted.length, avgRating, sentimentBreakdown, avgResponseHours, latest }
}

/** Per-recommender feedback rollup — drives Reports → Recommender Performance. */
export interface RecommenderFeedbackRow {
  user: User
  stats: FeedbackStatsForUser
  /** Sales tagged to this recommender (any state). */
  saleCount: number
  /** Customer count (distinct customerIds across their sales). */
  customerCount: number
}
export function recommendersWithFeedbackStats(db: Database): RecommenderFeedbackRow[] {
  return db.users
    .filter((u) => u.active && (u.role === 'recommender' || u.additionalRoles?.includes('recommender')))
    .map((user) => {
      const stats = feedbackStatsForUser(db, user.id)
      const mySales = db.sales.filter((s) => s.kind !== 'credit_note' && s.recommenderUserId === user.id)
      const customerCount = new Set(mySales.map((s) => s.customerId)).size
      return { user, stats, saleCount: mySales.length, customerCount }
    })
    // Sort: most-pending (awaiting reply) first, then most submitted lifetime.
    .sort((a, b) => (b.stats.awaitingReplyCount - a.stats.awaitingReplyCount) || (b.stats.totalSubmitted - a.stats.totalSubmitted))
}

export function resolveFeedbackRoute(db: Database, sale: Pick<Sale, 'recommenderUserId'>): FeedbackRoute {
  if (sale.recommenderUserId) {
    return { userId: sale.recommenderUserId, kind: 'recommender' }
  }
  const support = db.users.find((u) => u.active && u.role === 'support')
  if (support) return { userId: support.id, kind: 'support' }
  const founder = db.users.find((u) => u.active && u.role === 'founder')
  if (founder) return { userId: founder.id, kind: 'admin' }
  const admin = db.users.find((u) => u.active && u.role === 'admin')
  return { userId: admin?.id, kind: 'admin' }
}

// ============================================================================
// Visual Inspection — request-level summary + activity reports.
//
// The bay lot (state=uninspected, locationId=loc_insp) carries inspectionRequestId.
// Accept-splits and reject-splits also carry it now (server route + back-fill).
// The chip math on /inspection and the new report tile read from `inspectionRequestSummary`.
// ============================================================================
export interface InspectionRequestSummary {
  request: InspectionRequest
  sourceLocation?: Location
  requestedBy?: User
  /** Lots still at the bay with uninspected stock to process. */
  bayLots: Lot[]
  /** Lots tied to this request that are still uninspected but haven't been
   *  transferred to the bay yet — they sit at the source store waiting for
   *  dispatch. Distinct from `bayLots` because the team can't actually start
   *  inspecting these until they physically arrive at the bay. */
  awaitingTransferLots: Lot[]
  /** Accepted splits — sent to RRTL (or any later post-cert state). */
  acceptedLots: Lot[]
  /** Visually rejected splits — flagged for vendor return. */
  vendorReturnLots: Lot[]
  /** Beads minted from any accept-split (RRTL's certification output). */
  certifiedBeads: Bead[]
  /** RRTL rejections — children of accept-splits with rejectStage='rrtl'. */
  rrtlRejectedLots: Lot[]
  /** Distinct inspectors who handled any session in this request. */
  inspectors: User[]
  /** Pieces still pending inspection at the bay. */
  pending: number
  /** Pieces sitting at the source store, awaiting transfer to the bay. */
  awaitingTransferCount: number
  /** Pieces accepted at visual inspection and sent to RRTL. */
  acceptedCount: number
  /** Pieces returned to the vendor after visual rejection. */
  vendorReturnedCount: number
  /** Beads minted from accept-splits — RRTL certified. */
  certifiedCount: number
  /** Pieces rejected at RRTL stage (after visual accept). */
  rrtlRejectedCount: number
  /** True when EVERY linked lot has been processed — i.e. nothing is
   *  pending at the bay AND nothing is still awaiting transfer to the bay.
   *  A request whose lots haven't moved out of the source store yet is
   *  NOT done — the team still needs to dispatch + inspect them. */
  done: boolean
  /** Total pieces brought into the inspection bay across all splits. */
  totalIntake: number
}

const LAB_OR_POST_STATES = new Set(['sent_to_lab', 'partially_certified', 'consumed'])

export function inspectionRequestSummary(db: Database, req: InspectionRequest): InspectionRequestSummary {
  const bay = db.locations.find((l) => l.type === 'inspection')
  const linked = db.lots.filter((l) => l.inspectionRequestId === req.id)
  const bayLots = linked.filter((l) => l.locationId === bay?.id && l.state === 'uninspected' && l.quantity > 0)
  // Uninspected lots tied to this request but NOT yet at the bay — they
  // still live at the source store. The previous summary collapsed these
  // into "done" because they weren't at the bay, which falsely marked a
  // request as complete the moment it was created (before stock arrived).
  const awaitingTransferLots = linked.filter(
    (l) => l.state === 'uninspected' && l.quantity > 0 && l.locationId !== bay?.id,
  )
  const acceptedLots = linked.filter((l) => LAB_OR_POST_STATES.has(l.state))
  const vendorReturnLots = linked.filter((l) => l.state === 'vendor_return')

  // RRTL outcomes — walk children of accept-splits. RRTL splits accepted lots
  // into a certified portion (which mints beads) and any rrtl-rejected portion.
  const acceptedIds = new Set(acceptedLots.map((l) => l.id))
  const rrtlChildren = db.lots.filter((l) => l.sourceLotId && acceptedIds.has(l.sourceLotId))
  const rrtlRejectedLots = [...acceptedLots, ...rrtlChildren].filter(
    (l) => l.state === 'rejected' && l.rejectStage === 'rrtl',
  )

  // Beads minted from any accept-split OR its descendants — RRTL's certified output.
  const lineageIds = new Set<string>([...acceptedIds, ...rrtlChildren.map((l) => l.id)])
  const certifiedBeads = db.beads.filter((b) => lineageIds.has(b.lotId))

  const inspectorIds = new Set(linked.map((l) => l.inspectedByUserId).filter(Boolean) as string[])
  const inspectors = db.users.filter((u) => inspectorIds.has(u.id))

  const pending = bayLots.reduce((s, l) => s + l.quantity, 0)
  const awaitingTransferCount = awaitingTransferLots.reduce((s, l) => s + l.quantity, 0)
  // Use `initialQuantity` for accepted/vendor-returned counts so the chip
  // reads "1 accepted" even after the bulk was consumed by RRTL.
  const acceptedCount = acceptedLots.reduce((s, l) => s + (l.initialQuantity || 0), 0)
  const vendorReturnedCount = vendorReturnLots.reduce((s, l) => s + (l.initialQuantity || 0), 0)
  const certifiedCount = certifiedBeads.length
  const rrtlRejectedCount = rrtlRejectedLots.reduce((s, l) => s + (l.initialQuantity || 0), 0)

  return {
    request: req,
    sourceLocation: db.locations.find((l) => l.id === req.sourceLocationId),
    requestedBy: db.users.find((u) => u.id === req.requestedByUserId),
    bayLots, awaitingTransferLots, acceptedLots, vendorReturnLots, certifiedBeads, rrtlRejectedLots, inspectors,
    pending, awaitingTransferCount, acceptedCount, vendorReturnedCount, certifiedCount, rrtlRejectedCount,
    done: pending === 0 && awaitingTransferCount === 0,
    totalIntake: pending + awaitingTransferCount + acceptedCount + vendorReturnedCount,
  }
}

/** Per-inspector throughput over a date window — drives the Reports tile. */
export interface InspectorStats {
  user: User
  sessions: number      // distinct lot.inspect_session audit entries
  accepted: number      // beads accepted to RRTL
  rejected: number      // beads sent to vendor return
  acceptRate: number    // accepted / (accepted + rejected)
}
export interface VendorRejectionStat {
  vendor: Vendor
  intake: number        // total pieces inspected from this vendor in range
  rejected: number      // rejected at visual inspection
  rejectRate: number
}
export interface InspectionActivity {
  rows: InspectionRequestSummary[]
  totalAccepted: number
  totalRejected: number
  totalCertified: number
  totalRequests: number
  inspectors: InspectorStats[]
  topVendorsByRejection: VendorRejectionStat[]
}
export function inspectionActivity(
  db: Database,
  opts?: { from?: string; to?: string; inspectorUserId?: ID; sourceLocationId?: ID },
): InspectionActivity {
  const fromTs = opts?.from ? +new Date(opts.from + 'T00:00:00') : -Infinity
  const toTs = opts?.to ? +new Date(opts.to + 'T23:59:59') : Infinity

  const inWindow = (iso?: string) => {
    if (!iso) return false
    const t = +new Date(iso)
    return t >= fromTs && t <= toTs
  }

  // Filter requests by created date + source store.
  const reqs = db.inspectionRequests.filter((r) => {
    if (opts?.sourceLocationId && r.sourceLocationId !== opts.sourceLocationId) return false
    return inWindow(r.createdAt)
  })

  const rows = reqs.map((r) => inspectionRequestSummary(db, r))

  // Inspector-filter narrows the visible rows.
  const filteredRows = opts?.inspectorUserId
    ? rows.filter((s) => s.inspectors.some((u) => u.id === opts.inspectorUserId))
    : rows

  const totalAccepted = filteredRows.reduce((s, r) => s + r.acceptedCount, 0)
  const totalRejected = filteredRows.reduce((s, r) => s + r.vendorReturnedCount, 0)
  const totalCertified = filteredRows.reduce((s, r) => s + r.certifiedCount, 0)

  // Per-inspector throughput (across all visible rows).
  const byInspector = new Map<ID, { accepted: number; rejected: number; sessions: number }>()
  for (const row of filteredRows) {
    for (const u of row.inspectors) {
      const cur = byInspector.get(u.id) ?? { accepted: 0, rejected: 0, sessions: 0 }
      // Attribute by initialQuantity proportional to the count of inspectors
      // who touched the request. In practice the same person handles a request
      // end-to-end (`existing` lookup ensures it), so the share is ~1.
      const share = 1 / row.inspectors.length
      cur.accepted += row.acceptedCount * share
      cur.rejected += row.vendorReturnedCount * share
      cur.sessions += 1
      byInspector.set(u.id, cur)
    }
  }
  const inspectors: InspectorStats[] = [...byInspector.entries()]
    .map(([id, agg]) => {
      const user = db.users.find((u) => u.id === id)!
      const total = agg.accepted + agg.rejected
      return {
        user,
        sessions: agg.sessions,
        accepted: Math.round(agg.accepted),
        rejected: Math.round(agg.rejected),
        acceptRate: total > 0 ? agg.accepted / total : 0,
      }
    })
    .sort((a, b) => (b.accepted + b.rejected) - (a.accepted + a.rejected))

  // Top vendors by rejection rate (quality signal).
  const byVendor = new Map<ID, { intake: number; rejected: number }>()
  for (const row of filteredRows) {
    // Every linked lot carries vendorId via its parent's vendor — read from
    // the accepted + vendor-return splits since those are the per-vendor units.
    for (const l of [...row.acceptedLots, ...row.vendorReturnLots]) {
      const cur = byVendor.get(l.vendorId) ?? { intake: 0, rejected: 0 }
      cur.intake += l.initialQuantity || 0
      if (l.state === 'vendor_return') cur.rejected += l.initialQuantity || 0
      byVendor.set(l.vendorId, cur)
    }
  }
  const topVendorsByRejection: VendorRejectionStat[] = [...byVendor.entries()]
    .map(([vid, agg]) => {
      const vendor = db.vendors.find((v) => v.id === vid)
      if (!vendor || agg.intake === 0) return null
      return { vendor, intake: agg.intake, rejected: agg.rejected, rejectRate: agg.rejected / agg.intake }
    })
    .filter(Boolean) as VendorRejectionStat[]
  topVendorsByRejection.sort((a, b) => b.rejectRate - a.rejectRate || b.rejected - a.rejected)

  return {
    rows: filteredRows,
    totalAccepted, totalRejected, totalCertified,
    totalRequests: filteredRows.length,
    inspectors,
    topVendorsByRejection,
  }
}

// ============================================================================
// "Stock away from Mumbai" — operational visibility for every bead that's
// physically NOT at Mumbai Main Store right now. The founder's question is
// "if my bead is at Pune / Delhi / mid-transit, where do I find it at a
// glance?" — this powers a focused Reports tile that answers exactly that.
//
// Buckets, in priority order:
//   • in_transit       — bead.state === 'reserved' AND a dispatch points to
//                        a non-Mumbai destination with status in
//                        ['dispatched', 'in_transit', 'partially_accepted'].
//                        Grouped per dispatch so the founder sees "5 beads in
//                        DSP-2026-P02 to Pune awaiting acceptance".
//   • at_exhibition    — bead at any exhibition location, state in
//                        ['sellable', 'reserved'], grouped by exhibition.
//   • at_store         — bead at any retail outpost other than Mumbai,
//                        grouped by store.
//   • in_process       — at inspection bay / lab / founder vault / warehouse
//                        (NT beads aren't here — only certified Beads count).
//   • flagged          — non-Mumbai bead in missing / broken state.
// ============================================================================

export type AwayBucketKind = 'in_transit' | 'at_exhibition' | 'at_store' | 'in_process' | 'flagged'
export interface AwayBucket {
  kind: AwayBucketKind
  key: string             // dispatchId / exhibitionId / storeId / locationId
  label: string           // human label for the group ("DSP-2026-P02 → Pune", "Pune Spiritual Expo", "Delhi Retail Store", etc.)
  sublabel?: string       // optional ("awaiting acceptance for 1 day")
  beads: Bead[]
  totalValue: number
  meta?: { dispatchId?: ID; exhibitionId?: ID; locationId?: ID }
}
export interface AwayFromMumbaiReport {
  totalAway: number
  totalValue: number
  inTransitCount: number
  atExhibitionCount: number
  atStoreCount: number
  inProcessCount: number
  flaggedCount: number
  buckets: AwayBucket[]
}

export function awayFromMumbai(db: Database): AwayFromMumbaiReport {
  // Pre-index dispatches by bead id so each reserved bead can be matched to
  // the dispatch it's travelling on without re-walking the full list.
  const liveDispatchStatuses = new Set(['dispatched', 'in_transit', 'partially_accepted'])
  const dispatchByBead = new Map<ID, { dispatch: typeof db.dispatches[number]; itemAccepted: boolean | undefined }>()
  for (const d of db.dispatches) {
    if (!liveDispatchStatuses.has(d.status)) continue
    if (d.toLocationId === 'loc_mum') continue // ignore inbound to Mumbai (Transfer In)
    for (const it of d.items ?? []) {
      if (it.kind !== 'bead' || it.recalled) continue
      // Only items that haven't yet been accepted are "in transit".
      if (it.accepted) continue
      dispatchByBead.set(it.id, { dispatch: d, itemAccepted: it.accepted })
    }
  }

  // Beads that count as "away from Mumbai":
  //   • physically located elsewhere, OR
  //   • physically still at Mumbai BUT reserved for an outbound dispatch
  //     (reserved is the in-transit signal — the warehouse hasn't released
  //     them until the recipient accepts, so locationId stays at loc_mum).
  // Excludes sold + archived + recombined-into-product (components don't
  // exist as individual beads).
  const candidates = db.beads.filter((b) => {
    if (b.state === 'sold' || b.state === 'archived' || b.combinationId) return false
    if (b.locationId !== 'loc_mum') return true
    // At Mumbai but reserved on a live outbound dispatch → in transit
    return b.state === 'reserved' && dispatchByBead.has(b.id)
  })

  const inTransitByDispatch = new Map<ID, Bead[]>()
  const atExhibitionByExId = new Map<ID, Bead[]>()
  const atStoreByLocId = new Map<ID, Bead[]>()
  const inProcessByLocId = new Map<ID, Bead[]>()
  const flagged: Bead[] = []

  for (const b of candidates) {
    // Flagged takes priority — a missing/broken bead is the highest-risk row.
    if (b.state === 'missing' || b.state === 'broken') {
      flagged.push(b)
      continue
    }
    // In-transit: reserved AND linked to a live outbound dispatch.
    const dh = dispatchByBead.get(b.id)
    if (dh && b.state === 'reserved') {
      const arr = inTransitByDispatch.get(dh.dispatch.id) ?? []
      arr.push(b)
      inTransitByDispatch.set(dh.dispatch.id, arr)
      continue
    }
    // At an exhibition?
    const loc = db.locations.find((l) => l.id === b.locationId)
    if (loc?.type === 'exhibition') {
      const exId = loc.exhibitionId
      if (exId) {
        const arr = atExhibitionByExId.get(exId) ?? []
        arr.push(b)
        atExhibitionByExId.set(exId, arr)
        continue
      }
    }
    // At a retail outpost (not Mumbai — already excluded)?
    if (loc?.type === 'retail_store') {
      const arr = atStoreByLocId.get(loc.id) ?? []
      arr.push(b)
      atStoreByLocId.set(loc.id, arr)
      continue
    }
    // Anything else physically not at Mumbai = in-process (vault / warehouse /
    // inspection bay / lab — relevant only for *certified* beads, which is
    // what this list filters; pre-cert lots aren't beads yet).
    const arr = inProcessByLocId.get(b.locationId ?? '') ?? []
    arr.push(b)
    inProcessByLocId.set(b.locationId ?? '', arr)
  }

  // Build buckets, sorted highest-volume first within each category.
  const buckets: AwayBucket[] = []
  const sumValue = (rows: Bead[]) => rows.reduce((s, b) => s + (b.price ?? 0), 0)

  // In-transit dispatches first — most actionable.
  for (const [dispatchId, beads] of inTransitByDispatch.entries()) {
    const d = db.dispatches.find((x) => x.id === dispatchId)
    if (!d) continue
    const dest = d.toExhibitionId
      ? db.exhibitions.find((x) => x.id === d.toExhibitionId)?.name
      : db.locations.find((x) => x.id === d.toLocationId)?.name
    const days = Math.max(0, Math.round((Date.now() - +new Date(d.dispatchedAt)) / 86400000))
    buckets.push({
      kind: 'in_transit',
      key: dispatchId,
      label: `${d.code} → ${dest ?? '—'}`,
      sublabel: `Awaiting acceptance · ${days} day${days === 1 ? '' : 's'} in transit`,
      beads, totalValue: sumValue(beads),
      meta: { dispatchId, exhibitionId: d.toExhibitionId, locationId: d.toLocationId },
    })
  }
  // At exhibitions
  for (const [exId, beads] of atExhibitionByExId.entries()) {
    const ex = db.exhibitions.find((x) => x.id === exId)
    if (!ex) continue
    const isClosed = ex.status === 'closed'
    buckets.push({
      kind: 'at_exhibition',
      key: exId,
      label: ex.name,
      sublabel: isClosed ? `Closed · pending reconciliation` : `${ex.city ?? '—'} · ${ex.status}`,
      beads, totalValue: sumValue(beads),
      meta: { exhibitionId: exId, locationId: ex.locationId },
    })
  }
  // At stores
  for (const [locId, beads] of atStoreByLocId.entries()) {
    const loc = db.locations.find((x) => x.id === locId)
    if (!loc) continue
    buckets.push({
      kind: 'at_store',
      key: locId,
      label: loc.name,
      sublabel: loc.city ?? undefined,
      beads, totalValue: sumValue(beads),
      meta: { locationId: locId },
    })
  }
  // In-process (vault / warehouse / inspection bay / lab)
  for (const [locId, beads] of inProcessByLocId.entries()) {
    const loc = db.locations.find((x) => x.id === locId)
    if (!loc) continue
    buckets.push({
      kind: 'in_process',
      key: locId,
      label: loc.name,
      sublabel: `${loc.type.replace('_', ' ')} · ${loc.city ?? '—'}`,
      beads, totalValue: sumValue(beads),
      meta: { locationId: locId },
    })
  }
  // Flagged — single bucket aggregating all loss-risk beads everywhere.
  if (flagged.length > 0) {
    buckets.push({
      kind: 'flagged',
      key: 'flagged_all',
      label: 'Flagged — missing or broken (away from Mumbai)',
      sublabel: 'Loss risk · founder approval needed',
      beads: flagged, totalValue: sumValue(flagged),
    })
  }

  // Sort within each kind by count desc; preserve overall priority order.
  const PRIORITY: Record<AwayBucketKind, number> = { in_transit: 1, at_exhibition: 2, at_store: 3, in_process: 4, flagged: 5 }
  buckets.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || b.beads.length - a.beads.length)

  const totalAway = candidates.length
  const totalValue = candidates.reduce((s, b) => s + (b.price ?? 0), 0)
  return {
    totalAway, totalValue,
    inTransitCount: [...inTransitByDispatch.values()].reduce((s, arr) => s + arr.length, 0),
    atExhibitionCount: [...atExhibitionByExId.values()].reduce((s, arr) => s + arr.length, 0),
    atStoreCount: [...atStoreByLocId.values()].reduce((s, arr) => s + arr.length, 0),
    inProcessCount: [...inProcessByLocId.values()].reduce((s, arr) => s + arr.length, 0),
    flaggedCount: flagged.length,
    buckets,
  }
}

// ============================================================================
// Component-chip grouping — collapses a combination's componentBeadIds into
// `{count × label}` rows for the Ready products cards. So instead of showing
// `1M  3M  3M  3M  4M  …` (20 chips), the Siddha Mala card reads
// `1× 1M  3× 3M  3× 4M  …  1× Ganesh  1× Gaurishankar  1× 14M` (10 chips).
//
// Same `varietyName ? varietyName : ${mukhi}M` rule used everywhere else for
// the chip label. Sort: numbered Mukhi first (ascending), then named varieties
// alphabetically, then the "?" fallback (missing/deleted bead) at the very
// end so it stands out.
// ============================================================================
export interface ComponentChipGroup { label: string; count: number }
export function groupComponentChips(db: Database, componentBeadIds: ID[]): ComponentChipGroup[] {
  const counts = new Map<string, number>()
  for (const bid of componentBeadIds) {
    const b = db.beads.find((x) => x.id === bid)
    const label = !b ? '?' : (b.varietyName ? b.varietyName : `${b.mukhi}M`)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const sortKey = (l: string): number => {
    if (l === '?') return 99999
    const m = l.match(/^(\d+)M$/)
    if (m) return parseInt(m[1], 10)
    return 1000 + l.charCodeAt(0)
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => sortKey(a.label) - sortKey(b.label))
}

// helpers ------------------------------------------------------------------
function group<T>(rows: T[], key: (t: T) => string, val: (t: T) => number) {
  const m = new Map<string, number>()
  rows.forEach((r) => m.set(key(r), (m.get(key(r)) ?? 0) + val(r)))
  return [...m.entries()].map(([k, v]) => ({ key: k, value: v })).sort((a, b) => b.value - a.value)
}
