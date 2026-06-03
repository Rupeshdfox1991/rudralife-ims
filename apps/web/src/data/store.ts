import { useSyncExternalStore } from 'react'
import type { Database, ID } from '@/lib/types'
import { seedDatabase } from './seed'

// ============================================================================
// Local-first reactive store.
// One JSON document persisted to localStorage, exposed via useSyncExternalStore.
// The mutation surface (update) mirrors a transactional write to Postgres, so
// swapping in a Supabase adapter later is mechanical (see supabase/README.md).
// ============================================================================

// Bump this version whenever the seed dataset changes materially so existing
// browsers auto-load the refreshed demo data instead of stale saved data.
const KEY = 'rudralife.db.v51'

function load(): Database {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return migrate(JSON.parse(raw) as Database)
  } catch {
    /* ignore corrupt cache */
  }
  // Run migrate on the fresh seed too so derived/backfilled fields (e.g. customer
  // snapshots on legacy sales) are populated consistently — the seed defines the
  // initial state in its canonical pre-migration shape; migrate fills in the rest.
  const seeded = migrate(seedDatabase())
  persist(seeded)
  return seeded
}

// Lightweight forward-migration so data saved by older versions upgrades in place
// (e.g. vendors created before unique codes existed get a code backfilled).
function migrate(db: Database): Database {
  let changed = false
  // Backfill collections added in later versions
  if (!db.testingRequests) { db.testingRequests = []; changed = true }
  if (!db.inspectionRequests) { db.inspectionRequests = []; changed = true }
  if (!db.sizeGrades) { db.sizeGrades = []; changed = true }
  if (!db.labBatches) { db.labBatches = []; changed = true }
  if (!db.exhibitionExpenses) { db.exhibitionExpenses = []; changed = true }
  if (!db.importBatches) { db.importBatches = []; changed = true }
  // Backfill testing date on records created before it was captured (= when they were tested/rejected)
  db.certificates.forEach((c) => {
    if (!c.testedAt) { c.testedAt = c.issuedAt; changed = true }
  })
  // Backfill packedAt on every certified bead — client confirmed RRTL packs each
  // bead the instant it's certified, so any legacy/seed bead missing this stamp
  // gets its certificate.testedAt as the proxy date. Without this, the dispatch
  // gate (which refuses unpacked beads) would block every pre-v38 record.
  db.beads.forEach((b) => {
    if (!b.packedAt && b.certificateId) {
      const cert = db.certificates.find((c) => c.id === b.certificateId) ?? db.certificates.find((c) => c.beadId === b.id)
      if (cert?.testedAt) { b.packedAt = cert.testedAt; changed = true }
    } else if (!b.packedAt) {
      const cert = db.certificates.find((c) => c.beadId === b.id)
      if (cert?.testedAt) { b.packedAt = cert.testedAt; changed = true }
    }
  })
  // v44 — `assigned_to_exhibition` is no longer a bead state. The bead is
  // sellable; its location encodes "at the exhibition floor". Re-map any
  // persisted beads still carrying the old state so they show up correctly
  // in stock filters and the POS without forcing a full reseed.
  db.beads.forEach((b) => {
    const s = b.state as unknown as string
    if (s === 'assigned_to_exhibition') { b.state = 'sellable'; changed = true }
  })
  // v48 — Discrepancies now carry locationId (mala makers + warehouse staff
  // can report breakage at any store, not just exhibitions). Backfill from the
  // linked exhibition (older records) or from the bead's current location so
  // every row has a defined origin point for the central queue's location chip.
  db.discrepancies?.forEach((d) => {
    if (!d.locationId) {
      const ex = d.exhibitionId ? db.exhibitions.find((e) => e.id === d.exhibitionId) : undefined
      d.locationId = ex?.locationId ?? db.beads.find((b) => b.id === d.beadId)?.locationId
      if (d.locationId) changed = true
    }
  })
  // v50 — Feedback rows now carry a token (for the customer-facing public
  // form) + a routedToUserId / routedKind (so the inbox owner is decided at
  // creation, not derived at read time). Backfill for legacy rows by replaying
  // the same routing logic createSale uses today.
  db.feedback?.forEach((f) => {
    if (!f.token) {
      // Browser crypto for entropy; falls back to Math.random for old WebKit.
      const buf = new Uint8Array(18)
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf)
      else for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256)
      f.token = Array.from(buf).map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24)
      changed = true
    }
    if (!f.routedToUserId) {
      if (f.recommenderUserId) { f.routedToUserId = f.recommenderUserId; f.routedKind = 'recommender' }
      else {
        const support = db.users.find((u) => u.active && u.role === 'support')
        const founder = db.users.find((u) => u.active && u.role === 'founder')
        if (support) { f.routedToUserId = support.id; f.routedKind = 'support' }
        else if (founder) { f.routedToUserId = founder.id; f.routedKind = 'admin' }
      }
      changed = true
    }
    if (!f.sentRequests) { f.sentRequests = []; changed = true }
  })
  // v41 — invoice notifications array (WhatsApp / email send log).
  db.sales?.forEach((s) => {
    if (!s.notifications) { s.notifications = []; changed = true }
  })
  // v39 — apply the strict paid/due rule (only CLEARED, non-credit payments
  // count toward paidTotal) to every existing sale. Earlier code paths counted
  // pending cheques as paid which made BillStatus mis-report. Recompute here
  // so any legacy / mid-test data lines up with the new lifecycle taxonomy.
  db.sales?.forEach((s) => {
    if (s.kind === 'credit_note') return // credit notes don't follow the same rule
    const newPaid = s.payments
      .filter((p) => p.mode !== 'credit' && p.status === 'cleared')
      .reduce((sum, p) => sum + p.amount, 0)
    const newDue = Math.max(0, s.grandTotal - newPaid)
    if (s.paidTotal !== newPaid || s.dueTotal !== newDue) {
      s.paidTotal = newPaid
      s.dueTotal = newDue
      changed = true
    }
  })
  db.lots.forEach((l) => {
    if (l.state === 'rejected' && l.rejectStage === 'rrtl' && !l.rejectedAt) { l.rejectedAt = l.createdAt; changed = true }
  })
  // Backfill product creator from the maker for combinations created before the field existed
  db.combinations?.forEach((c) => {
    if (!c.createdByUserId && c.makerUserId) { c.createdByUserId = c.makerUserId; changed = true }
  })
  // Backfill country = "India" on every existing address that doesn't have one
  // yet. Default is the primary market — billing person can edit to non-India later.
  // Touches both master customers and the snapshots already stored on past sales.
  const ensureCountry = (a: { country?: string } | undefined): boolean => {
    if (a && !a.country) { a.country = 'India'; return true }
    return false
  }
  db.customers?.forEach((c) => {
    if (ensureCountry(c.billingAddress)) changed = true
    if (ensureCountry(c.shippingAddress)) changed = true
  })
  // Backfill `channel` on legacy sales — derived from exhibitionId; pre-channel
  // walk-in sales become 'walk_in'. (No way to retro-detect 'website' without
  // explicit input, so legacy walk-ins stay walk-in.)
  db.sales?.forEach((s) => {
    const legacy = s as unknown as { channel?: string; kind?: string }
    if (!legacy.channel) {
      legacy.channel = s.exhibitionId ? 'exhibition' : 'walk_in'
      changed = true
    }
    // Pre-credit-note sales are all normal invoices.
    if (!legacy.kind) {
      legacy.kind = 'invoice'
      changed = true
    }
  })
  // Backfill customer snapshots on legacy sales — bills created before invoice immutability
  // existed get a frozen copy from the master record now, so future edits to the master
  // won't retroactively change them either.
  db.sales?.forEach((s) => {
    if (!s.customerSnapshot) {
      const c = db.customers.find((x) => x.id === s.customerId)
      if (c) {
        s.customerSnapshot = {
          name: c.name, phone: c.phone, email: c.email, gotra: c.gotra,
          billingAddress: c.billingAddress ? { ...c.billingAddress } : undefined,
          shippingAddress: c.shippingAddress ? { ...c.shippingAddress } : undefined,
        }
        changed = true
      }
    } else {
      if (ensureCountry(s.customerSnapshot.billingAddress)) changed = true
      if (ensureCountry(s.customerSnapshot.shippingAddress)) changed = true
    }
  })
  // Backfill dispatch items: legacy { beadId } → { kind: 'bead', id }
  db.dispatches?.forEach((d) => {
    d.items?.forEach((it) => {
      const legacy = it as unknown as { beadId?: ID }
      if (!it.id && legacy.beadId) { it.kind = 'bead'; it.id = legacy.beadId; delete legacy.beadId; changed = true }
    })
  })
  // Backfill exhibition team single fields → role arrays
  db.exhibitions?.forEach((e) => {
    const legacy = e as unknown as { recommenderUserId?: ID; accountantUserId?: ID; malaMakerUserId?: ID }
    if (!e.recommenderUserIds) { e.recommenderUserIds = legacy.recommenderUserId ? [legacy.recommenderUserId] : []; changed = true }
    if (!e.accountantUserIds) { e.accountantUserIds = legacy.accountantUserId ? [legacy.accountantUserId] : []; changed = true }
    if (!e.malaMakerUserIds) { e.malaMakerUserIds = legacy.malaMakerUserId ? [legacy.malaMakerUserId] : []; changed = true }
    if (!e.helperUserIds) { e.helperUserIds = []; changed = true }
  })
  // Backfill unique vendor codes for data created before codes existed
  let maxVendorNum = db.vendors.reduce((m, v) => Math.max(m, parseInt((v.code || '').replace(/\D/g, '') || '0', 10)), 0)
  db.vendors.forEach((v) => {
    if (!v.code) { maxVendorNum += 1; v.code = `VND-${String(maxVendorNum).padStart(3, '0')}`; changed = true }
  })
  // Convert legacy per-bead rate → total lot purchase price
  let lotsChanged = false
  db.lots.forEach((l) => {
    const legacy = l as unknown as { ratePerBead?: number }
    if (l.purchasePrice == null && legacy.ratePerBead != null) {
      l.purchasePrice = legacy.ratePerBead * (l.initialQuantity || l.quantity || 0)
      delete legacy.ratePerBead
      lotsChanged = true
    } else if (l.purchasePrice == null) {
      l.purchasePrice = 0
      lotsChanged = true
    }
  })
  if (lotsChanged) {
    db.batches.forEach((b) => {
      b.totalValue = db.lots.filter((l) => l.batchId === b.id).reduce((s, l) => s + (l.purchasePrice || 0), 0)
    })
    changed = true
  }
  if (changed) persist(db)
  return db
}

function persist(db: Database) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db))
  } catch {
    /* storage full / unavailable — keep in memory */
  }
}

let state: Database = load()
const listeners = new Set<() => void>()

export function getState(): Database {
  return state
}

function setState(next: Database) {
  state = next
  persist(next)
  listeners.forEach((l) => l())
}

/** Apply a mutation against a cloned draft, then commit + notify. */
export function update(mutator: (db: Database) => void): void {
  const draft = structuredClone(state)
  mutator(draft)
  setState(draft)
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetToSeed(): void {
  setState(seedDatabase())
}

export function exportJson(): string {
  return JSON.stringify(state, null, 2)
}

export function importJson(json: string): void {
  setState(JSON.parse(json) as Database)
}

/** React binding — re-renders the consumer whenever the database changes. */
export function useDb(): Database {
  return useSyncExternalStore(subscribe, getState, getState)
}
