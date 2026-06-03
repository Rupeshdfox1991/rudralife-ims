import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import { upsertLocalCustomer } from './customersSync'
import { upsertLocalVendor, removeLocalVendor, upsertLocalLocation } from './mastersSync'
import { upsertLocalBatch, upsertLocalLots, upsertLocalLot, removeLocalBatch } from './procurementSync'
import { upsertLocalBead } from './beadsSync'
import { upsertLocalSale } from './salesSync'
import { upsertLocalSKU, upsertLocalSizeGrade, removeLocalSizeGrade } from './catalogSync'
import { upsertLocalCombination } from './combinationsSync'
import { upsertLocalExhibition, removeLocalExhibition, upsertLocalExpense, removeLocalExpense } from './exhibitionsSync'
import { upsertLocalDiscrepancy } from './discrepanciesSync'
import { upsertLocalFeedback, refreshFeedback } from './feedbackSync'
import { upsertLocalDispatch, refreshDispatches } from './dispatchesSync'
import { upsertLocalInspectionRequest, upsertLocalTestingRequest, upsertLocalLabBatch, refreshLab } from './labSync'
import { upsertLocalImportBatch, refreshImportBatches } from './importSync'
import { refreshProcurement } from './procurementSync'
import { refreshBeads } from './beadsSync'
import { refreshCustomers } from './customersSync'
import { refreshMasters } from './mastersSync'
import { upsertLocalUser, removeLocalUser } from './usersSync'
import { uid } from '@/lib/ids'
import { nowISO } from '@/lib/format'
import { buildBeadBarcode, buildProductBarcode, productPrefix } from '@/lib/barcode'
import type {
  Database, ID, Role, Vendor, Location, PurchaseBatch, Lot, LotState, Bead, BeadState,
  SizeTier, SizeGrade, Certificate, CertificateParams, SKU, ProductCategory, Combination, CombinationType,
  Exhibition, ExhibitionExpense, ExhibitionExpenseCategory, Dispatch, Customer, Sale, SaleChannel, SaleLine, Payment, PaymentMode, ShipmentEvent, ShipmentStatus, ISODate, Feedback, Discrepancy, DiscrepancyType,
  Movement, MovementType, EntityKind, User, TestPriority, TestingRequest, InspectionRequest, LabBatch, ImportBatch,
} from '@/lib/types'

/** Tiny helper for the customer importer — does this row carry ANY billing /
 *  shipping field, or should we skip building an Address object altogether? */
function anyAddressFilled(row: Record<string, string>, kind: 'billing' | 'shipping'): boolean {
  return ['Line1', 'Line2', 'City', 'State', 'Pincode'].some((k) => (row[`${kind}${k}`] || '').trim() !== '')
}

// ============================================================================
// Repository — all domain mutations route through here so that every state
// change also writes a Movement (operational ledger) and AuditLog (compliance).
// ============================================================================

function nextSeq(rows: { length: number }): number {
  return rows.length + 1
}

/**
 * Lot code for a portion split off an existing lot — derived from the original purchased lot
 * so the relationship is visible (e.g. LOT-2026-0008 → LOT-2026-0008-A, -B, …).
 */
function childLotCode(db: Database, rootId: ID): string {
  const root = db.lots.find((l) => l.id === rootId)
  const base = root?.lotCode ?? `LOT-${new Date().getFullYear()}`
  const n = db.lots.filter((l) => l.sourceLotId === rootId).length // 0-based → A, B, C…
  const suffix = n < 26 ? String.fromCharCode(65 + n) : `Z${n - 25}`
  return `${base}-${suffix}`
}

function logMovement(db: Database, m: Omit<Movement, 'id' | 'createdAt'>) {
  db.movements.push({ ...m, id: uid('mv'), createdAt: nowISO() })
}

/**
 * Centralised paid/due rule for a Sale — applied by createSale, addPayment,
 * editSale, and the new clearChequePayment / bouncePayment / recordPayment.
 *   • paidTotal = sum of payments where mode !== 'credit' AND status === 'cleared'
 *   • dueTotal  = max(0, grandTotal - paidTotal)
 * Pending cheques deliberately DON'T count toward paid — that's the whole point
 * of the bill-status taxonomy (Pending clearance vs. Paid in full).
 */
function recomputeSaleTotals(sale: Sale) {
  sale.paidTotal = sale.payments
    .filter((p) => p.mode !== 'credit' && p.status === 'cleared')
    .reduce((s, p) => s + p.amount, 0)
  sale.dueTotal = Math.max(0, sale.grandTotal - sale.paidTotal)
}

function audit(db: Database, actorUserId: ID, action: string, entityKind: string, entityId: ID, meta?: Record<string, unknown>, reason?: string, approvalUsed?: boolean) {
  db.audit.push({ id: uid('au'), actorUserId, action, entityKind, entityId, reason, approvalUsed, meta, createdAt: nowISO() })
}

function locCode(db: Database, locationId: ID): string {
  return db.locations.find((l) => l.id === locationId)?.code ?? 'X'
}

/** Mumbai Main Store — default destination for tested (certified) products. */
function mainStore(db: Database) {
  return db.locations.find((l) => l.code === 'MUM') ?? db.locations.find((l) => l.type === 'retail_store')
}

/** Create a new RRTL lab batch (claim/lock unit). */
function newLabBatch(db: Database, source: string): LabBatch {
  const year = new Date().getFullYear()
  const b: LabBatch = { id: uid('lb'), code: `RRTL-${year}-B${String(db.labBatches.length + 1).padStart(2, '0')}`, source, createdAt: nowISO() }
  db.labBatches.push(b)
  return b
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
export const repo = {
  async createUser(input: Omit<User, 'id' | 'createdAt'> & { password: string }, _actor: ID): Promise<User> {
    void _actor
    const res = await api.post<{ user: User }>('/api/users', input)
    upsertLocalUser(res.user)
    return res.user
  },
  async updateUser(id: ID, patch: Partial<User>, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ user: User }>(`/api/users/${id}`, patch)
    upsertLocalUser(res.user)
  },
  async resetUserPassword(id: ID, newPassword: string, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.post<{ ok: true }>(`/api/users/${id}/reset-password`, { newPassword })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to reset password.' }
    }
  },
  async deactivateUser(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ user: User }>(`/api/users/${id}/deactivate`)
      upsertLocalUser(res.user)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to deactivate.' }
    }
  },
  async activateUser(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ user: User }>(`/api/users/${id}/activate`)
      upsertLocalUser(res.user)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to activate.' }
    }
  },
  async softDeleteUser(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ user: User }>(`/api/users/${id}/soft-delete`)
      upsertLocalUser(res.user)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to delete.' }
    }
  },
  async restoreUser(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ user: User }>(`/api/users/${id}/restore`)
      upsertLocalUser(res.user)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to restore.' }
    }
  },
  async hardDeleteUser(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.del<{ ok: true }>(`/api/users/${id}`)
      removeLocalUser(id)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to hard-delete.' }
    }
  },

  // -------------------------------------------------------------------------
  // Vendors
  // -------------------------------------------------------------------------
  // Vendors — backed by the API (Phase 2). Server allocates the next VND-NNN
  // code when omitted; local cache mirror keeps `db.vendors` in sync.
  async createVendor(input: Omit<Vendor, 'id' | 'createdAt' | 'code'>, _actor: ID): Promise<Vendor> {
    void _actor
    const res = await api.post<{ vendor: Vendor }>('/api/vendors', input)
    upsertLocalVendor(res.vendor)
    return res.vendor
  },
  async updateVendor(id: ID, patch: Partial<Vendor>, _actor: ID): Promise<Vendor> {
    void _actor
    const res = await api.patch<{ vendor: Vendor }>(`/api/vendors/${id}`, patch)
    upsertLocalVendor(res.vendor)
    return res.vendor
  },
  /** Delete a vendor — referential-integrity guard against linked purchase
   *  batches still runs against the local cache because batches aren't
   *  migrated yet. Once batches are on the API the server enforces it too. */
  async deleteVendor(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    // Local-first integrity check — batches still live in the browser store.
    const linked = (await import('./store')).getState().batches.filter((b) => b.vendorId === id).length
    if (linked > 0) {
      return { ok: false, error: `Cannot delete — ${linked} purchase batch(es) reference this vendor. Deactivate it instead.` }
    }
    try {
      await api.del<{ ok: boolean }>(`/api/vendors/${id}`)
      removeLocalVendor(id)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Delete failed.' }
    }
  },

  async createLocation(input: Omit<Location, 'id' | 'createdAt'>, _actor: ID): Promise<Location> {
    void _actor
    const res = await api.post<{ location: Location }>('/api/locations', input)
    upsertLocalLocation(res.location)
    return res.location
  },

  // -------------------------------------------------------------------------
  // Procurement — create a purchase batch plus its bulk lots
  // -------------------------------------------------------------------------
  async createBatch(
    input: { vendorId: ID; locationId?: ID; receivedByUserId: ID; notes?: string },
    lotInputs: { mukhi?: number; varietyName?: string; quantity: number; purchasePrice: number; locationId?: ID }[],
    _actor: ID,
  ): Promise<PurchaseBatch> {
    void _actor
    const res = await api.post<{ batch: PurchaseBatch; lots: Lot[] }>('/api/batches', {
      vendorId: input.vendorId,
      receivedByUserId: input.receivedByUserId,
      locationId: input.locationId,
      notes: input.notes,
      lots: lotInputs.map((li) => ({
        mukhi: li.mukhi,
        varietyName: li.varietyName,
        quantity: li.quantity,
        purchasePrice: li.purchasePrice,
        locationId: li.locationId,
      })),
    })
    upsertLocalBatch(res.batch)
    upsertLocalLots(res.lots)
    return res.batch
  },

  /** Update a lot's counted quantity / purchase price (and grade / store while still uninspected). */
  async updateLot(lotId: ID, patch: { quantity?: number; purchasePrice?: number; mukhi?: number; varietyName?: string; locationId?: ID }, _actor: ID): Promise<Lot> {
    void _actor
    const res = await api.patch<{ lot: Lot }>(`/api/lots/${lotId}`, patch)
    upsertLocalLot(res.lot)
    // Rebalance the parent batch's totalValue locally — the API will do the
    // same on its side once we move the batch.totalValue derivation server-side.
    update((db) => {
      const lot = db.lots.find((l) => l.id === lotId)
      if (!lot) return
      const batch = db.batches.find((b) => b.id === lot.batchId)
      if (batch) batch.totalValue = db.lots.filter((l) => l.batchId === batch.id).reduce((s, l) => s + (l.purchasePrice || 0), 0)
    })
    return res.lot
  },

  /** Edit batch-level details (notes / receivedAt only — server enforces). */
  async updateBatch(id: ID, patch: { vendorId?: ID; locationId?: ID; receivedAt?: string; notes?: string }, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ batch: PurchaseBatch }>(`/api/batches/${id}`, { notes: patch.notes, receivedAt: patch.receivedAt })
    upsertLocalBatch(res.batch)
  },

  /** Super-admin batch deletion. Server-side gated by reconciliation.approve
   *  and refuses if any lot has progressed past uninspected or any beads
   *  have been minted. Cascade-removes lots + their inward Movement rows. */
  async deleteBatch(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.del<{ ok: true }>(`/api/batches/${id}`)
      removeLocalBatch(id)
      return { ok: true }
    } catch (e) {
      if (e instanceof ApiError) return { ok: false, error: e.message }
      return { ok: false, error: 'Could not delete batch.' }
    }
  },

  /** Add a new lot to an existing batch (starts uninspected). */
  async addLotToBatch(batchId: ID, input: { mukhi?: number; varietyName?: string; quantity: number; purchasePrice: number; locationId?: ID }, _actor: ID): Promise<void> {
    void _actor
    const res = await api.post<{ lot: Lot; batch: PurchaseBatch }>(`/api/batches/${batchId}/lots`, input)
    upsertLocalLot(res.lot)
    upsertLocalBatch(res.batch)
  },

  /**
   * Move a non-tested (NT) bulk lot between Store T / Store S / RRTL Lab.
   *
   * Supports partial moves: pass `opts.quantity` < lot.quantity to split off
   * just that many beads — a new child lot is minted (lotCode auto-incremented
   * via `childLotCode`) and moved; the original lot stays at its current
   * location with the remainder. Purchase price is allocated proportionally
   * across the split so reports stay reconciled. `quantity` omitted or equal
   * to the lot's current count → whole-lot move (backward-compatible behaviour).
   */
  async transferLot(lotId: ID, toLocationId: ID, _actor: ID, opts?: { priority?: TestPriority; quantity?: number }): Promise<{ ok: boolean; error?: string; movedLotId?: ID }> {
    void _actor
    try {
      const res = await api.post<{ ok: true; movedLotId: ID; lot: Lot }>(`/api/lots/${lotId}/transfer`, {
        toLocationId, quantity: opts?.quantity, priority: opts?.priority,
      })
      // Refresh procurement so the new/updated lot + any new LabBatch settle.
      refreshProcurement().catch(() => {})
      refreshLab().catch(() => {})
      return { ok: true, movedLotId: res.movedLotId }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to transfer lot.' }
    }
  },

  /**
   * Raise one RRTL testing request covering one or many NT lots (possibly across vendors),
   * each with its own quantity. Partial quantities split the lot — the requested portion goes
   * to RRTL, the remainder stays at the source store. All portions are tagged with the request.
   */
  async createTestingRequest(
    input: { sourceLocationId: ID; priority: TestPriority; notes?: string; lines: { lotId: ID; quantity: number }[] },
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string; request?: TestingRequest }> {
    void _actor
    const lines = input.lines.filter((ln) => ln.quantity > 0)
    if (lines.length === 0) return { ok: false, error: 'Select at least one lot and quantity to send.' }
    try {
      const res = await api.post<{ testingRequest: TestingRequest }>('/api/testing-requests', { ...input, lines })
      upsertLocalTestingRequest(res.testingRequest)
      // Lot states + new LabBatch all flipped server-side — refresh in background.
      refreshProcurement().catch(() => {})
      refreshLab().catch(() => {})
      return { ok: true, request: res.testingRequest }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to create testing request.' }
    }
  },

  /** A lab member claims a batch — atomic on the server (race-safe). */
  async claimBatch(batchId: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ labBatch: LabBatch }>(`/api/lab-batches/${batchId}/claim`)
      upsertLocalLabBatch(res.labBatch)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to claim batch.' }
    }
  },
  /** Release a claimed batch back to the pool. */
  async releaseBatch(batchId: ID, _actor: ID): Promise<void> {
    void _actor
    try {
      const res = await api.post<{ labBatch: LabBatch }>(`/api/lab-batches/${batchId}/release`)
      upsertLocalLabBatch(res.labBatch)
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('releaseBatch failed', e)
    }
  },

  /** RRTL rejects the whole request for a lot: the bulk returns to the source store as normal NT. */
  async rejectRequestLot(lotId: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.post<{ lot: Lot; merged: boolean }>(`/api/lots/${lotId}/reject-request`)
      // Lot may have been deleted (merged into parent) or moved — refresh procurement.
      refreshProcurement().catch(() => {})
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to reject request.' }
    }
  },

  /** RRTL rejects beads during testing (quality fail): split off a rejected portion tagged 'rrtl'. */
  async rejectBeadsAtLab(lotId: ID, count: number, _actor: ID, reason?: string): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.post<{ lot: Lot }>(`/api/lots/${lotId}/reject-rrtl-beads`, { count, reason })
      refreshProcurement().catch(() => {})
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to reject beads.' }
    }
  },

  /** Remove an uninspected lot — server enforces the no-beads gate (409). */
  async removeLot(lotId: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.del<{ ok: true }>(`/api/lots/${lotId}`)
      // Server also recomputed the parent batch's totalValue — refresh procurement.
      refreshProcurement().catch(() => {})
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to remove lot.' }
    }
  },

  // -------------------------------------------------------------------------
  // Visual inspection — store raises a request; inspectors process it incrementally
  // -------------------------------------------------------------------------

  /** Store sends NT lot-portions to the Visual Inspection Bay. */
  async createInspectionRequest(
    input: { sourceLocationId: ID; notes?: string; lines: { lotId: ID; quantity: number }[] },
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string; request?: InspectionRequest }> {
    void _actor
    const lines = input.lines.filter((ln) => ln.quantity > 0)
    if (lines.length === 0) return { ok: false, error: 'Select at least one lot and quantity.' }
    try {
      const res = await api.post<{ inspectionRequest: InspectionRequest }>('/api/inspection-requests', { ...input, lines })
      upsertLocalInspectionRequest(res.inspectionRequest)
      refreshProcurement().catch(() => {})
      return { ok: true, request: res.inspectionRequest }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to create inspection request.' }
    }
  },

  /** Process part (or all) of a lot at the inspection bay. */
  async inspectSession(
    lotId: ID,
    decision: { accepted: number; rejected: number; checklist?: string[]; notes?: string },
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.post<{ lot: Lot }>(`/api/inspection-requests/${lotId}/session`, decision)
      // Lot state + child lots (RRTL split / vendor return) + possibly new
      // LabBatch all changed server-side — refresh in background.
      refreshProcurement().catch(() => {})
      refreshLab().catch(() => {})
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to process inspection.' }
    }
  },

  // -------------------------------------------------------------------------
  // Certification — mint unique beads from a lot
  // -------------------------------------------------------------------------
  async certifyBeads(
    lotId: ID,
    count: number,
    spec: { sizeTier: SizeTier; params: CertificateParams; skuId?: ID; realImageUrls?: string[]; xrayImageUrls?: string[] },
    _actor: ID,
    toLocationId?: ID,
  ): Promise<Bead[]> {
    void _actor
    try {
      const res = await api.post<{ beads: Bead[]; certificates: Certificate[]; lot: Lot }>(`/api/lots/${lotId}/certify`, {
        count, sizeTier: spec.sizeTier, params: spec.params, skuId: spec.skuId,
        realImageUrls: spec.realImageUrls, xrayImageUrls: spec.xrayImageUrls, toLocationId,
      })
      // Beads + certificates + lot state all changed. Refresh both collections.
      refreshBeads().catch(() => {})
      refreshProcurement().catch(() => {})
      return res.beads
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('certifyBeads failed', e)
      return []
    }
  },

  // -------------------------------------------------------------------------
  // Size Grade master — saleable grades + their barcode codes
  // -------------------------------------------------------------------------
  async createSizeGrade(input: { name: string; code: string }, _actor: ID): Promise<SizeGrade> {
    void _actor
    const res = await api.post<{ sizeGrade: SizeGrade }>('/api/sizegrades', input)
    upsertLocalSizeGrade(res.sizeGrade)
    return res.sizeGrade
  },
  async updateSizeGrade(id: ID, patch: { name?: string; code?: string; active?: boolean }, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ sizeGrade: SizeGrade }>(`/api/sizegrades/${id}`, patch)
    upsertLocalSizeGrade(res.sizeGrade)
  },
  async deleteSizeGrade(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.del<{ ok: true }>(`/api/sizegrades/${id}`)
      removeLocalSizeGrade(id)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to delete grade.' }
    }
  },

  // -------------------------------------------------------------------------
  // Productization
  // -------------------------------------------------------------------------
  async createSku(input: { sku: string; title: string; description?: string; category: ProductCategory; mukhi?: number; sizeTier?: SizeTier; basePrice: number; individuallyPriced?: boolean }, _actor: ID): Promise<SKU> {
    void _actor
    const res = await api.post<{ sku: SKU }>('/api/skus', input)
    upsertLocalSKU(res.sku)
    return res.sku
  },
  /** Edit a price-master entry (price/title/active/pricing-mode). Edits reflect live wherever the SKU is used. */
  async updateSku(id: ID, patch: { title?: string; basePrice?: number; active?: boolean; individuallyPriced?: boolean }, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ sku: SKU }>(`/api/skus/${id}`, patch)
    upsertLocalSKU(res.sku)
  },
  /** Super admin sets / updates an individual bead's price (for individually-priced products). Barcode unchanged. */
  async setBeadPrice(beadId: ID, price: number, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ bead: Bead }>(`/api/beads/${beadId}/price`, { price })
    upsertLocalBead(res.bead)
  },
  async productizeBead(beadId: ID, skuId: ID, price: number, toLocationId: ID, _actor: ID): Promise<void> {
    void _actor
    try {
      const res = await api.post<{ bead: Bead }>(`/api/beads/${beadId}/productize`, { skuId, price, toLocationId })
      upsertLocalBead(res.bead)
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('productizeBead failed', e)
    }
  },

  // -------------------------------------------------------------------------
  // Inventory — state transitions, transfers, conversion
  // -------------------------------------------------------------------------
  async transitionBead(beadId: ID, to: BeadState, opts: { reason?: string; locationId?: ID; custodianUserId?: ID }, _actor: ID): Promise<boolean> {
    void _actor
    try {
      const res = await api.patch<{ bead: Bead; ok: true }>(`/api/beads/${beadId}/transition`, { to, ...opts })
      upsertLocalBead(res.bead)
      return true
    } catch {
      return false
    }
  },
  async transferBead(beadId: ID, toLocationId: ID, _actor: ID, custodianUserId?: ID): Promise<void> {
    void _actor
    try {
      const res = await api.patch<{ bead: Bead }>(`/api/beads/${beadId}/transfer`, { toLocationId, custodianUserId })
      upsertLocalBead(res.bead)
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('transferBead failed', e)
    }
  },
  async convertBead(beadId: ID, opts: { toSizeTier?: SizeTier; toSkuId?: ID; price?: number; reason: string }, actor: ID): Promise<Bead> {
    void actor
    // Capture pre-conversion state for the local mirror — server writes its
    // own Conversion ledger row (Phase 4c-3a) so we just mirror it locally
    // for the Bead Passport "Re-graded" timeline event.
    const prev = (await import('./store')).getState().beads.find((b) => b.id === beadId)
    const fromSize = prev?.sizeTier
    const fromSku = prev?.skuId
    const res = await api.patch<{ bead: Bead }>(`/api/beads/${beadId}/convert`, opts)
    upsertLocalBead(res.bead)
    update((db) => {
      db.conversions.push({ id: uid('cv'), beadId, fromSizeTier: fromSize, toSizeTier: opts.toSizeTier, fromSkuId: fromSku, toSkuId: opts.toSkuId, reason: opts.reason, operatorUserId: actor, createdAt: nowISO() })
    })
    return res.bead
  },

  /**
   * Repack — RRTL replaces a bead's packaging after it's already been packed once
   * (damaged pouch, cert card reprint, store-transfer relabel, customer-return
   * restock). Re-stamps packedAt to "now", writes a Movement entry of type 'repack'
   * so the Bead Passport timeline shows it chronologically, and adds an audit log
   * with the mandatory reason. Caller passes the reason verbatim — client decided
   * Repack is the same compliance tier as Bill Edit / Discrepancy.
   */
  async repackBead(beadId: ID, reason: string, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    if (!reason.trim()) return { ok: false, error: 'A reason is required for every repack.' }
    try {
      const res = await api.post<{ bead: Bead }>(`/api/beads/${beadId}/repack`, { reason: reason.trim() })
      upsertLocalBead(res.bead)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Repack failed.' }
    }
  },

  // -------------------------------------------------------------------------
  // Combinations
  // -------------------------------------------------------------------------
  async createCombination(input: { title: string; type: CombinationType; componentBeadIds: ID[]; makerUserId?: ID; price: number; locationId: ID }, _actor: ID): Promise<Combination> {
    void _actor
    const res = await api.post<{ combination: Combination }>('/api/combinations', input)
    upsertLocalCombination(res.combination)
    // Mirror the component-bead state-flips the server performed so reads see
    // recombined+combinationId immediately without a refetch.
    update((db) => {
      for (const bid of res.combination.componentBeadIds) {
        const bead = db.beads.find((b) => b.id === bid)
        if (bead) { bead.combinationId = res.combination.id; bead.state = 'recombined'; bead.updatedAt = nowISO() }
      }
    })
    return res.combination
  },
  // Partial-break (with sold/returned bead breakdown) is no longer used in the
  // UI — the standard break-product flow handles every case. Kept as a thin
  // shim pointing at the same API endpoint with all components marked returned.
  async breakCombination(comboId: ID, opts: { reason: string; returnedBeadIds: ID[]; soldBeadIds: ID[] }, _actor: ID): Promise<void> {
    void _actor
    void opts
    const res = await api.post<{ combination: Combination }>(`/api/combinations/${comboId}/break`, { reason: opts.reason })
    upsertLocalCombination(res.combination)
    update((db) => {
      for (const bid of res.combination.componentBeadIds) {
        const bead = db.beads.find((b) => b.id === bid)
        if (bead) { bead.combinationId = undefined; bead.state = 'sellable'; bead.updatedAt = nowISO() }
      }
    })
  },

  // -------------------------------------------------------------------------
  // Standalone products (Bandhs) — a single saleable unit built at RRTL or the
  // store from individual certified beads. Gets its OWN scannable barcode + a
  // fixed price (from its catalog SKU). NO new certificate — the component
  // beads keep their own certs, viewable on the product, and are restored on
  // break. Builds and breaks happen at both RRTL and the Mumbai store.
  // -------------------------------------------------------------------------
  async createStandaloneProduct(input: { skuId: ID; componentBeadIds: ID[]; toLocationId?: ID }, _actor: ID): Promise<Combination | { error: string }> {
    void _actor
    try {
      const res = await api.post<{ combination: Combination }>('/api/combinations/standalone', input)
      upsertLocalCombination(res.combination)
      const combo = res.combination
      // Mirror the component-bead state-flips the server performed.
      update((db) => {
        for (const bid of combo.componentBeadIds) {
          const bead = db.beads.find((b) => b.id === bid)
          if (bead) { bead.combinationId = combo.id; bead.state = 'recombined'; bead.locationId = combo.locationId; bead.updatedAt = nowISO() }
        }
      })
      return combo
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Could not create product.' }
    }
  },

  /**
   * Break a standalone product back into its component beads. Components land
   * at the destination location (defaults to current combo location on the
   * server — keeps them on-site for exhibition breaks). Mirrors the bead state
   * flips locally so reads see the post-break state immediately.
   */
  async breakStandaloneProduct(comboId: ID, _actor: ID, reason = 'Broken into component beads', toLocationId?: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ combination: Combination }>(`/api/combinations/${comboId}/break`, { reason, toLocationId })
      upsertLocalCombination(res.combination)
      update((db) => {
        for (const bid of res.combination.componentBeadIds) {
          const bead = db.beads.find((b) => b.id === bid)
          if (bead) { bead.combinationId = undefined; bead.state = 'sellable'; bead.locationId = res.combination.locationId; bead.updatedAt = nowISO() }
        }
      })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Could not break product.' }
    }
  },

  // -------------------------------------------------------------------------
  // Exhibitions, dispatch & acceptance
  // -------------------------------------------------------------------------
  async createExhibition(input: Omit<Exhibition, 'id' | 'code' | 'createdAt' | 'status'> & { status?: Exhibition['status'] }, _actor: ID): Promise<Exhibition> {
    void _actor
    const res = await api.post<{ exhibition: Exhibition }>('/api/exhibitions', input)
    upsertLocalExhibition(res.exhibition)
    return res.exhibition
  },
  async updateExhibition(id: ID, patch: Partial<Exhibition>, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ exhibition: Exhibition }>(`/api/exhibitions/${id}`, patch)
    upsertLocalExhibition(res.exhibition)
  },
  /** Delete an exhibition — server enforces stock + sales gates (409 on violation). */
  async deleteExhibition(id: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.del<{ ok: true }>(`/api/exhibitions/${id}`)
      removeLocalExhibition(id)
      // The server also deactivates the exhibition's location — mirror that
      // locally so the locations list updates without a refetch.
      update((db) => {
        const ex = db.exhibitions.find((e) => e.id === id)
        const loc = ex ? db.locations.find((l) => l.id === ex.locationId) : undefined
        if (loc) loc.active = false
      })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to delete exhibition.' }
    }
  },
  /**
   * Replace the rostered team for a Location (retail store or Mumbai HQ).
   * Mirrors the Exhibition Edit-team flow but operates on Location records.
   * Audits with before/after so the founder can see who moved when.
   */
  /** Update a store / location's metadata — name / city / custodian / active.
   *  Roster fields are managed separately via setStoreTeam. */
  async updateLocation(
    locationId: ID,
    patch: { name?: string; city?: string; custodianUserId?: ID; active?: boolean },
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.patch<{ location: Location }>(`/api/locations/${locationId}`, patch)
      upsertLocalLocation(res.location)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to update store.' }
    }
  },

  /** Super-admin location soft-delete. Server flips active=false (so historic
   *  references keep resolving) and refuses if any beads / products / lots /
   *  pending dispatches still reference it. Returns the friendly server error
   *  in `error` when the gate trips. */
  async deleteLocation(locationId: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.del<{ ok: true; location: Location }>(`/api/locations/${locationId}`)
      if (res.location) upsertLocalLocation(res.location)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to delete store.' }
    }
  },

  async setStoreTeam(
    locationId: ID,
    team: { recommenderUserIds?: ID[]; accountantUserIds?: ID[]; malaMakerUserIds?: ID[]; helperUserIds?: ID[] },
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.patch<{ location: Location }>(`/api/locations/${locationId}`, team)
      upsertLocalLocation(res.location)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to update team.' }
    }
  },
  /** Super admin sets/updates a recommender's secret password for this exhibition. */
  async setRecommenderCode(exhibitionId: ID, userId: ID, code: string, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ exhibition: Exhibition }>(`/api/exhibitions/${exhibitionId}/recommender-code`, { userId, code })
    upsertLocalExhibition(res.exhibition)
  },
  /** Super admin sets/updates a recommender's per-store secret password (e.g. Delhi). */
  async setLocationRecommenderCode(locationId: ID, userId: ID, code: string, _actor: ID): Promise<void> {
    void _actor
    const res = await api.patch<{ location: Location }>(`/api/locations/${locationId}/recommender-code`, { userId, code })
    upsertLocalLocation(res.location)
  },
  async createDispatch(fromLocationId: ID, dest: { locationId: ID; exhibitionId?: ID }, items: { kind: EntityKind; id: ID }[], actor: ID, note?: string): Promise<Dispatch | { error: string }> {
    try {
      const res = await api.post<{ dispatch: Dispatch }>('/api/dispatches', {
        fromLocationId, toLocationId: dest.locationId, toExhibitionId: dest.exhibitionId, items, note,
      })
      const dsp = res.dispatch
      upsertLocalDispatch(dsp)
      if (dsp.status === 'accepted') {
        // Founder-vault destination (or any other auto-accept path) — server
        // already flipped beads/combos to sellable@dest. Pull authoritative
        // state instead of writing a stale 'reserved' mirror locally.
        const { refreshBeads } = await import('./beadsSync')
        refreshBeads().catch(() => {})
        const { refreshCombinations } = await import('./combinationsSync')
        refreshCombinations().catch(() => {})
      } else {
        // Mirror the bead/combo reserve state-flips the server performed.
        update((db) => {
          for (const i of items) {
            if (i.kind === 'bead') {
              const bead = db.beads.find((b) => b.id === i.id)
              if (bead && bead.state === 'sellable') { bead.state = 'reserved'; bead.updatedAt = nowISO() }
              logMovement(db, { entityKind: 'bead', entityId: i.id, type: 'dispatch', fromLocationId, byUserId: actor, barcodeScanned: true, note: dsp.code })
            } else if (i.kind === 'combination') {
              const c = db.combinations.find((x) => x.id === i.id)
              if (c && ['sellable', 'assembled'].includes(c.state)) c.state = 'reserved'
              logMovement(db, { entityKind: 'combination', entityId: i.id, type: 'dispatch', fromLocationId, byUserId: actor, note: dsp.code })
            }
          }
        })
      }
      return dsp
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Dispatch failed.' }
    }
  },
  // Recommender physically verifies the dispatch: confirm present (accepted) or mark
  // missing. Requires the recommender's per-exhibition secret password. Accepted stock
  // moves to the exhibition store and leaves Mumbai; missing items stay in Mumbai.
  async acceptDispatch(dispatchId: ID, decisions: { kind: EntityKind; id: ID; accepted: boolean; note?: string }[], code: string, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ dispatch: Dispatch }>(`/api/dispatches/${dispatchId}/accept`, { decisions, code })
      upsertLocalDispatch(res.dispatch)
      // Server already flipped bead + combination state; pull a fresh bead
      // snapshot to keep db.beads consistent (state + location + custodian
      // may all have changed). Background fire — read consistency settles
      // within the same tick.
      const { refreshBeads } = await import('./beadsSync')
      refreshBeads().catch(() => {})
      const { refreshCombinations } = await import('./combinationsSync')
      refreshCombinations().catch(() => {})
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to accept dispatch.' }
    }
  },
  // Transfer In — bring out-of-Mumbai stock back into the Mumbai Main Store as sellable.
  // Two cases: on-site at an exhibition/other store (state 'sellable' but at a non-Mumbai
  // location) OR in transit (state 'reserved' in a pending dispatch) — Mumbai can digitally
  // recall its dispatched items at any time before the recommender accepts them.
  async transferIn(items: { kind: EntityKind; id: ID }[], _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.post<{ ok: true }>('/api/dispatches/transfer-in', { items })
      // Bead + combination state + dispatch state may all have changed —
      // refresh in background to settle reads quickly.
      const { refreshBeads } = await import('./beadsSync')
      refreshBeads().catch(() => {})
      const { refreshCombinations } = await import('./combinationsSync')
      refreshCombinations().catch(() => {})
      refreshDispatches().catch(() => {})
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to receive items.' }
    }
  },

  // -------------------------------------------------------------------------
  // Customers — now backed by the API (Phase 2). Both writers are async; the
  // returned customer is mirrored into the local cache so legacy selectors
  // (db.customers.find...) see the latest state immediately.
  // -------------------------------------------------------------------------
  async createCustomer(input: Omit<Customer, 'id' | 'createdAt'>, _actor: ID): Promise<Customer> {
    void _actor // actor is captured server-side from the auth cookie
    const res = await api.post<{ customer: Customer }>('/api/customers', input)
    upsertLocalCustomer(res.customer)
    return res.customer
  },
  async updateCustomer(id: ID, patch: Partial<Customer>, _actor: ID): Promise<Customer> {
    void _actor
    const res = await api.patch<{ customer: Customer }>(`/api/customers/${id}`, patch)
    upsertLocalCustomer(res.customer)
    return res.customer
  },

  // -------------------------------------------------------------------------
  // Sales / POS
  // -------------------------------------------------------------------------
  /**
   * Create a sale — bill-number allocation, customerSnapshot freeze, bead-state
   * flip to 'sold', Movement + AuditLog rows all happen ATOMICALLY on the API
   * (POST /api/sales). Combination flips + the 45-day feedback row stay local
   * for now (those collections migrate in Phase 4c).
   *
   * Closed-exhibition lock is enforced client-side (UX) AND on the server (the
   * API rejects 4xx if the exhibition is closed — we let that flow through to
   * the caller's existing error-handling path).
   */
  async createSale(
    input: { channel?: SaleChannel; exhibitionId?: ID; websiteOrderId?: string; logisticsProvider?: string; shippingCost?: number; shippingScope?: 'domestic' | 'international'; customerId: ID; recommenderUserId?: ID; accountantUserId?: ID; lines: Omit<SaleLine, 'id'>[]; payments: Omit<Payment, 'id' | 'saleId' | 'receivedAt'>[] },
    actor: ID,
  ): Promise<Sale | { error: string }> {
    // Closed-exhibition lock is enforced server-side (Phase 4c-4) — the API
    // returns the same friendly error copy when the parent exhibition is closed.
    const dbState = (await import('./store')).getState()
    const ex = input.exhibitionId ? dbState.exhibitions.find((e) => e.id === input.exhibitionId) : undefined
    const channel: SaleChannel = ex ? 'exhibition' : (input.channel ?? 'walk_in')

    try {
      const res = await api.post<{ sale: Sale }>('/api/sales', {
        channel,
        exhibitionId: input.exhibitionId,
        websiteOrderId: input.websiteOrderId?.trim() || undefined,
        logisticsProvider: channel === 'website' ? (input.logisticsProvider?.trim() || undefined) : undefined,
        shippingCost: channel === 'website' ? (input.shippingCost && input.shippingCost > 0 ? input.shippingCost : undefined) : undefined,
        shippingScope: channel === 'website' && input.shippingCost && input.shippingCost > 0 ? input.shippingScope : undefined,
        customerId: input.customerId,
        recommenderUserId: input.recommenderUserId,
        accountantUserId: input.accountantUserId,
        lines: input.lines,
        payments: input.payments,
      })
      const sale = res.sale
      upsertLocalSale(sale)

      // Mirror the side-effects the API performed so legacy selectors that
      // read db.beads / db.combinations / db.movements see the post-sale
      // state immediately (no refetch round-trip needed). The Feedback row is
      // also created server-side now (Phase 4c-5b) — refetch the feedback
      // collection so the inbox + dashboard pick it up.
      update((db) => {
        for (const line of sale.lines) {
          if (line.refKind === 'bead') {
            const bead = db.beads.find((b) => b.id === line.refId)
            if (bead) { bead.state = 'sold'; bead.soldSaleId = sale.id; bead.updatedAt = nowISO() }
            // The API already wrote the Movement row; mirror it here so the
            // Bead Passport timeline shows it without waiting for a refresh.
            logMovement(db, { entityKind: 'bead', entityId: line.refId, type: 'sale', toState: 'sold', byUserId: actor, note: sale.billNo })
          } else if (line.refKind === 'combination') {
            // API flipped combo.state on the server (Phase 4c-3b); mirror the
            // state locally so reads see 'sold' immediately + log the Movement
            // row that the API already wrote.
            const c = db.combinations.find((x) => x.id === line.refId)
            if (c) c.state = 'sold'
            logMovement(db, { entityKind: 'combination', entityId: line.refId, type: 'sale', toState: 'sold', byUserId: actor, note: sale.billNo })
          }
        }
      })
      // Pull the newly-spawned Feedback row into the local cache. Done in the
      // background — failure here doesn't fail the sale, the next boot refresh
      // would pick it up anyway.
      refreshFeedback().catch(() => {})
      return sale
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to create sale.'
      return { error: msg }
    }
  },
  /**
   * Dispatch + record an invoice send. POSTs the prepared template params
   * (WhatsApp) or rendered subject/text/html (Email) to the server which
   * picks the env-selected provider (mock by default, AiSensy / DoubleTick /
   * SMTP when env vars are configured), fires the actual send, and on
   * success records to sale.notifications + writes an AuditLog row.
   *
   * Returns { ok, messageId, provider, error? } — UI surfaces error inline
   * + chips success with the provider id once the real BSP is wired.
   */
  async recordInvoiceSend(
    saleId: ID,
    input: {
      channel: 'whatsapp' | 'email'
      recipient: string
      whatsappTemplateParams?: string[]
      whatsappPreviewBody?: string
      whatsappTemplateName?: string
      emailSubject?: string
      emailText?: string
      emailHtml?: string
    },
    _actor: ID,
  ): Promise<{ ok: boolean; messageId?: string; provider?: string; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ ok: boolean; sale?: Sale; messageId?: string; provider?: string; error?: string }>(
        `/api/sales/${saleId}/send-invoice`, input,
      )
      if (res.sale) upsertLocalSale(res.sale)
      return { ok: res.ok, messageId: res.messageId, provider: res.provider, error: res.error }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to send.' }
    }
  },

  /**
   * Record a website-order shipment status transition (packed → shipped → delivered).
   * Linear progression: each status can only follow its immediate predecessor. The
   * Mark Shipped step also locks in the courier + AWB + expected delivery date that
   * the customer notification template needs. Provider/tracking can be passed at
   * Mark Packed too if the team already knows them; they're only ENFORCED at Shipped.
   * Returns the new event index so the UI can record notifications against it.
   */
  async recordShipmentStatus(
    saleId: ID,
    input: { status: ShipmentStatus; note?: string; logisticsProvider?: string; trackingNumber?: string; expectedDeliveryDate?: ISODate },
    _actor: ID,
  ): Promise<{ ok: boolean; eventIndex?: number; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ sale: Sale; eventIndex: number }>(`/api/sales/${saleId}/shipments`, input)
      upsertLocalSale(res.sale)
      return { ok: true, eventIndex: res.eventIndex }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to update shipment status.' }
    }
  },

  /** Dispatch + record a shipment notification. Same shape as
   *  recordInvoiceSend but writes onto the specific shipmentEvents[idx]
   *  so the timeline shows what was dispatched at packed / shipped / delivered. */
  async recordShipmentNotification(
    saleId: ID,
    eventIndex: number,
    input: {
      channel: 'whatsapp' | 'email'
      recipient: string
      whatsappTemplateParams?: string[]
      whatsappPreviewBody?: string
      whatsappTemplateName?: string
      emailSubject?: string
      emailText?: string
      emailHtml?: string
    },
    _actor: ID,
  ): Promise<{ ok: boolean; messageId?: string; provider?: string; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ ok: boolean; sale?: Sale; messageId?: string; provider?: string; error?: string }>(
        `/api/sales/${saleId}/shipments/${eventIndex}/send`, input,
      )
      if (res.sale) upsertLocalSale(res.sale)
      return { ok: res.ok, messageId: res.messageId, provider: res.provider, error: res.error }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to send.' }
    }
  },

  // -------------------------------------------------------------------------
  // Feedback — 45-day customer follow-up loop
  //
  //   recordFeedbackRequestSent   — admin clicked "Send now" → log the dispatch
  //   submitFeedback              — public form posts the customer's rating
  //   respondToFeedback           — recommender / support adds a reply note
  //   resolveFeedback             — close the row
  // -------------------------------------------------------------------------

  /** Dispatch + record a 45-day feedback request — same shape as
   *  recordInvoiceSend; writes into feedback.sentRequests on success. */
  async recordFeedbackRequestSent(
    feedbackId: ID,
    input: {
      channel: 'whatsapp' | 'email'
      recipient: string
      whatsappTemplateParams?: string[]
      whatsappPreviewBody?: string
      whatsappTemplateName?: string
      emailSubject?: string
      emailText?: string
      emailHtml?: string
    },
    _actor: ID,
  ): Promise<{ ok: boolean; messageId?: string; provider?: string; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ ok: boolean; feedback?: Feedback; messageId?: string; provider?: string; error?: string }>(
        `/api/feedback/${feedbackId}/send-request`, input,
      )
      if (res.feedback) upsertLocalFeedback(res.feedback)
      return { ok: res.ok, messageId: res.messageId, provider: res.provider, error: res.error }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to send.' }
    }
  },

  /** Public form submission — token-gated, no auth. Hits the public
   *  `/api/feedback/:saleId/submit` route which validates the token + derives
   *  sentiment from the rating server-side. Note: this is the ONLY repo call
   *  that works without a session cookie (the public form page calls it). */
  async submitFeedback(
    input: { saleId: ID; token: string; rating: number; comment?: string; channel?: 'email' | 'whatsapp' },
  ): Promise<{ ok: boolean; feedbackId?: ID; error?: string }> {
    try {
      const res = await api.post<{ feedback: Feedback }>(`/api/feedback/${input.saleId}/submit`, {
        token: input.token, rating: input.rating, comment: input.comment, channel: input.channel,
      })
      upsertLocalFeedback(res.feedback)
      return { ok: true, feedbackId: res.feedback.id }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to submit.' }
    }
  },

  /** Recommender / support inbox: respond to a submitted feedback with a note. */
  async respondToFeedback(feedbackId: ID, input: { note: string }, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    if (!input.note.trim()) return { ok: false, error: 'A response note is required.' }
    try {
      const res = await api.post<{ feedback: Feedback }>(`/api/feedback/${feedbackId}/respond`, { note: input.note.trim() })
      upsertLocalFeedback(res.feedback)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to respond.' }
    }
  },

  /** Dispatch + record a weekly digest send for one recommender. */
  async recordFeedbackDigestSent(
    recommenderUserId: ID,
    input: {
      channel: 'whatsapp' | 'email'
      recipient: string
      itemCount: number
      whatsappTemplateParams?: string[]
      whatsappPreviewBody?: string
      whatsappTemplateName?: string
      emailSubject?: string
      emailText?: string
      emailHtml?: string
    },
    _actor: ID,
  ): Promise<{ ok: boolean; messageId?: string; provider?: string; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ ok: boolean; messageId?: string; provider?: string; error?: string }>(
        '/api/feedback/send-digest', { recommenderUserId, ...input },
      )
      return { ok: res.ok, messageId: res.messageId, provider: res.provider, error: res.error }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to send digest.' }
    }
  },

  /** Inbox: close out a feedback row once it's been actioned. */
  async resolveFeedback(feedbackId: ID, _actor: ID, resolution?: string): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ feedback: Feedback }>(`/api/feedback/${feedbackId}/resolve`, { resolution })
      upsertLocalFeedback(res.feedback)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to resolve.' }
    }
  },

  async addPayment(saleId: ID, payment: Omit<Payment, 'id' | 'saleId' | 'receivedAt'>, _actor: ID): Promise<void> {
    void _actor
    const res = await api.post<{ sale: Sale }>(`/api/sales/${saleId}/payments`, payment)
    upsertLocalSale(res.sale)
  },

  // -------------------------------------------------------------------------
  // Payment lifecycle — pending cheques get cleared (or bounced) here, and
  // walk-in follow-up payments are recorded here. All three actions recompute
  // paidTotal / dueTotal via the shared helper so the rule (only CLEARED, non-
  // credit payments count toward paid) stays consistent.
  // -------------------------------------------------------------------------

  /** Mark a pending cheque (or any pending payment) cleared at deposit time. */
  async clearChequePayment(saleId: ID, paymentId: ID, _actor: ID, opts?: { depositDate?: string }): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.patch<{ sale: Sale }>(`/api/sales/${saleId}/payments/${paymentId}/clear`, opts ?? {})
      upsertLocalSale(res.sale)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to clear payment.' }
    }
  },

  /** Flag a payment as bounced — re-opens the due automatically via recompute. */
  async bouncePayment(saleId: ID, paymentId: ID, _actor: ID, reason?: string): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.patch<{ sale: Sale }>(`/api/sales/${saleId}/payments/${paymentId}/bounce`, { reason })
      upsertLocalSale(res.sale)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to bounce payment.' }
    }
  },

  /**
   * Receive a follow-up payment on a previously partial bill — customer walks
   * back in and settles the gap. Same API endpoint as addPayment (POST
   * /api/sales/:id/payments); the optional explicit `status` lets the caller
   * override the auto-derived cheque-pending/everything-else-cleared rule.
   */
  async recordPayment(
    saleId: ID,
    input: { mode: PaymentMode; amount: number; chequeNo?: string; chequeDate?: string; depositDate?: string; status?: 'pending' | 'cleared' },
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string; paymentId?: ID }> {
    void _actor
    if (input.amount <= 0) return { ok: false, error: 'Amount must be greater than zero.' }
    try {
      const res = await api.post<{ sale: Sale }>(`/api/sales/${saleId}/payments`, input)
      upsertLocalSale(res.sale)
      // The new payment is whatever the server appended at the tail of payments.
      const last = res.sale.payments[res.sale.payments.length - 1]
      return { ok: true, paymentId: last?.id }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to record payment.' }
    }
  },
  /** Bill edit — gated by recommender secret code; fully audited. */
  /**
   * Bill edit — recommender-code gated. Supports line changes + recommender
   * swap. Server applies the changes + appends a SaleEdit entry with before/
   * after diff. Closed-exhibition lock is a client-side pre-flight since
   * Exhibitions haven't migrated to the API yet.
   */
  async editSale(saleId: ID, patch: { lines?: SaleLine[]; recommenderUserId?: ID; reason: string; approverUserId: ID; approverCode: string }, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    // Closed-exhibition lock + exhibition-roster check on recommender swap
    // are both enforced server-side (Phase 4c-4). Just round-trip the request
    // and surface the API's error copy.
    try {
      const res = await api.patch<{ sale: Sale }>(`/api/sales/${saleId}/edit`, patch)
      upsertLocalSale(res.sale)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to edit sale.' }
    }
  },

  // -------------------------------------------------------------------------
  // Discrepancies & reconciliation
  // -------------------------------------------------------------------------
  async reportDiscrepancy(input: { beadId: ID; type: DiscrepancyType; reason: string; imageUrls?: string[]; responsibleUserId?: ID; locationId?: ID; exhibitionId?: ID }, actor: ID): Promise<Discrepancy> {
    const res = await api.post<{ discrepancy: Discrepancy }>('/api/discrepancies', input)
    const disc = res.discrepancy
    upsertLocalDiscrepancy(disc)
    // Mirror the server-side bead-state flip + Movement row so reads see the
    // post-state immediately. The toState is the same rule the server used.
    update((db) => {
      const bead = db.beads.find((b) => b.id === input.beadId)
      const toState = input.type === 'missing' ? 'missing' : 'broken'
      if (bead) { bead.state = toState; bead.updatedAt = nowISO() }
      logMovement(db, { entityKind: 'bead', entityId: input.beadId, type: 'discrepancy', toState, byUserId: actor, reason: input.reason })
    })
    return disc
  },
  async updateDiscrepancy(
    discId: ID,
    patch: { reason?: string; responsibleUserId?: ID | null },
    editReason: string,
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.patch<{ discrepancy: Discrepancy }>(`/api/discrepancies/${discId}`, { ...patch, editReason })
      upsertLocalDiscrepancy(res.discrepancy)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to update discrepancy.' }
    }
  },
  async approveDiscrepancy(discId: ID, _actor: ID, writeOffNote: string): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ discrepancy: Discrepancy }>(`/api/discrepancies/${discId}/approve`, { writeOffNote })
      upsertLocalDiscrepancy(res.discrepancy)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to approve write-off.' }
    }
  },
  /**
   * Re-open a closed exhibition. Used by super admin when a team flags pending
   * post-event billing or returns that must still happen on the original
   * exhibition. Status flips closed → active; the closedAt stamp is cleared so
   * the lifecycle view treats it as live again. Audit-logged.
   */
  async reopenExhibition(exhibitionId: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      const res = await api.post<{ exhibition: Exhibition }>(`/api/exhibitions/${exhibitionId}/reopen`)
      upsertLocalExhibition(res.exhibition)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to reopen.' }
    }
  },
  async closeExhibition(exhibitionId: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    // Server enforces both gates (open discrepancies + pending dues) and
    // returns the same friendly error copy via 409. No client pre-flight needed.
    try {
      const res = await api.post<{ exhibition: Exhibition }>(`/api/exhibitions/${exhibitionId}/close`)
      upsertLocalExhibition(res.exhibition)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to close.' }
    }
  },

  /**
   * Return one or more lines from an existing invoice — creates a linked
   * Credit Note (Sale of kind='credit_note', billNo CN-...) that records the
   * refund. The original invoice STAYS IMMUTABLE; per-line returned qty is
   * derived on read via `returnedQuantities(db, saleId)`. Inventory flips back:
   * sold beads/combos → sellable at the bill's original location
   * (Mumbai-sellable for walk-in/website, assigned-to-exhibition for on-site).
   *
   * Gated by:
   *   • Recommender approval code (matches the bill-edit flow exactly).
   *   • Closed-exhibition lock — same rule as createSale/editSale.
   * Reason is mandatory. Refund amount defaults to the sum of returned line
   * totals; an explicit `refundAmount` can override (covers manual adjustments).
   */
  /**
   * Return one or more lines — server creates a linked Credit Note Sale +
   * flips bead state back to sellable at the original bill's location.
   * Combinations stay local-first until that collection migrates (Phase 4c-3).
   * Closed-exhibition lock + bead-roster validation stay client-side.
   */
  async returnSaleLines(
    input: {
      originalSaleId: ID
      lines: { saleLineId: ID; qty: number }[]
      reason: string
      approverUserId: ID
      approverCode: string
      refundMode: PaymentMode
      refundAmount?: number
    },
    actor: ID,
  ): Promise<{ ok: boolean; error?: string; creditNoteId?: ID }> {
    // Closed-exhibition lock enforced server-side (Phase 4c-4).
    const dbState = (await import('./store')).getState()
    const orig = dbState.sales.find((s) => s.id === input.originalSaleId)
    if (!orig) return { ok: false, error: 'Original bill not found.' }
    try {
      const res = await api.post<{ sale: Sale }>(`/api/sales/${input.originalSaleId}/returns`, {
        lines: input.lines,
        reason: input.reason,
        approverUserId: input.approverUserId,
        approverCode: input.approverCode,
        refundMode: input.refundMode,
        refundAmount: input.refundAmount,
      })
      const cn = res.sale
      upsertLocalSale(cn)

      // Mirror the bead state-flips the server performed. The Movement rows are
      // already on the API; this keeps reads (Bead Passport, Mumbai inventory)
      // consistent without a refetch.
      update((db) => {
        const dest = orig.exhibitionId
          ? (dbState.exhibitions.find((e) => e.id === orig.exhibitionId)?.locationId ?? 'loc_mum')
          : (mainStore(db)?.id ?? 'loc_mum')
        for (const line of cn.lines) {
          if (line.refKind === 'bead') {
            const bead = db.beads.find((b) => b.id === line.refId)
            if (bead) {
              bead.state = 'sellable'
              bead.locationId = dest
              bead.soldSaleId = undefined
              bead.updatedAt = nowISO()
            }
            logMovement(db, { entityKind: 'bead', entityId: line.refId, type: 'state_change', toState: 'sellable', toLocationId: dest, byUserId: actor, note: `Returned via credit note · ${input.reason}` })
          } else if (line.refKind === 'combination') {
            // API flipped combination state back + relocated server-side; we
            // mirror the post-state locally for selectors that read db.combinations.
            const c = db.combinations.find((x) => x.id === line.refId)
            if (c) { c.state = 'sellable'; c.locationId = dest }
            logMovement(db, { entityKind: 'combination', entityId: line.refId, type: 'state_change', toState: 'sellable', toLocationId: dest, byUserId: actor, note: `Returned via credit note · ${input.reason}` })
          }
        }
      })
      return { ok: true, creditNoteId: cn.id }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to process return.' }
    }
  },

  // -------------------------------------------------------------------------
  // Exhibition expenses — per-event spend by category (marketing, dakshina,
  // travel, etc.). Comment is optional. Audit-logged on every create / update /
  // delete so the operations review trail captures who entered what & when.
  // -------------------------------------------------------------------------
  async addExhibitionExpense(
    input: { exhibitionId: ID; category: ExhibitionExpenseCategory; amount: number; comment?: string },
    _actor: ID,
  ): Promise<ExhibitionExpense | { error: string }> {
    void _actor
    if (!input.amount || input.amount <= 0) return { error: 'Amount must be greater than zero.' }
    try {
      const res = await api.post<{ exhibitionExpense: ExhibitionExpense }>('/api/exhibition-expenses', input)
      upsertLocalExpense(res.exhibitionExpense)
      return res.exhibitionExpense
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Failed to add expense.' }
    }
  },
  async updateExhibitionExpense(
    expenseId: ID,
    patch: { category?: ExhibitionExpenseCategory; amount?: number; comment?: string },
    _actor: ID,
  ): Promise<{ ok: boolean; error?: string }> {
    void _actor
    if (patch.amount !== undefined && patch.amount <= 0) return { ok: false, error: 'Amount must be greater than zero.' }
    try {
      const res = await api.patch<{ exhibitionExpense: ExhibitionExpense }>(`/api/exhibition-expenses/${expenseId}`, patch)
      upsertLocalExpense(res.exhibitionExpense)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to update expense.' }
    }
  },
  async deleteExhibitionExpense(expenseId: ID, _actor: ID): Promise<{ ok: boolean; error?: string }> {
    void _actor
    try {
      await api.del<{ ok: true }>(`/api/exhibition-expenses/${expenseId}`)
      removeLocalExpense(expenseId)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to delete expense.' }
    }
  },

  // -------------------------------------------------------------------------
  // Legacy data import — bulk CSV migration from the client's previous system.
  // Two entrypoints: customers + beads. Each returns a per-row summary so the
  // UI can show "47 OK · 3 skipped · 2 errors". Every imported row carries
  // importBatchId so undoImportBatch can cascade-delete cleanly.
  // -------------------------------------------------------------------------

  /**
   * Import legacy customers from a parsed CSV row array. Dedup rules:
   *   • Skip rows where phone-digits collide with an existing customer
   *   • Skip rows where email (case-insensitive) collides
   *   • Skip rows missing name or phone
   * Returns a summary the UI can display directly.
   */
  async importCustomers(
    rows: Record<string, string>[],
    _actor: ID,
    sourceFileName: string | undefined,
  ): Promise<{ batchId: ID; created: number; skipped: number; issues: string[] }> {
    void _actor
    try {
      const res = await api.post<{ importBatch: ImportBatch; created: number; skipped: number; issues: string[] }>('/api/import/customers', { rows, sourceFileName })
      upsertLocalImportBatch(res.importBatch)
      // Server created the new customers — refresh in background.
      refreshCustomers().catch(() => {})
      return { batchId: res.importBatch.id, created: res.created, skipped: res.skipped, issues: res.issues ?? [] }
    } catch (e) {
      return { batchId: '', created: 0, skipped: 0, issues: [e instanceof Error ? e.message : 'Import failed.'] }
    }
  },
  /**
   * Import legacy certified beads — every row becomes a sellable Bead at
   * Mumbai Main Store with a placeholder Certificate. Synthetic Vendor +
   * Batch + per-Mukhi consumed Lots are created lazily on the server so the
   * foreign keys on Bead always resolve. Foreign barcodes are kept as-is so
   * the client's existing printed labels still scan.
   */
  async importLegacyBeads(
    rows: Record<string, string>[],
    _actor: ID,
    sourceFileName: string | undefined,
  ): Promise<{ batchId: ID; created: number; skipped: number; issues: string[] }> {
    void _actor
    try {
      const res = await api.post<{ importBatch: ImportBatch; created: number; skipped: number; issues: string[] }>('/api/import/beads', { rows, sourceFileName })
      upsertLocalImportBatch(res.importBatch)
      // Synthetic anchors + beads + certificates all materialised server-side.
      refreshMasters().catch(() => {})
      refreshProcurement().catch(() => {})
      refreshBeads().catch(() => {})
      return { batchId: res.importBatch.id, created: res.created, skipped: res.skipped, issues: res.issues ?? [] }
    } catch (e) {
      return { batchId: '', created: 0, skipped: 0, issues: [e instanceof Error ? e.message : 'Import failed.'] }
    }
  },

  /**
   * Wholesale undo — cascade-delete every entity tagged with this batchId.
   * The batch itself is kept (marked status:'reverted') so the audit trail
   * survives. Safe to call only on the most recent batch — if subsequent
   * activity references imported entities (e.g. a bead was sold), the row
   * is dropped from the bead list but the linked Sale's foreign key dangles.
   * The UI surfaces the most-recent-only constraint by hiding Undo on older
   * batches. (Add a stricter pre-flight here if the safety net grows.)
   */
  async undoImportBatch(batchId: ID, _actor: ID): Promise<{ ok: boolean; error?: string; removed?: number }> {
    void _actor
    try {
      const res = await api.post<{ importBatch: ImportBatch; removed: number }>(`/api/import-batches/${batchId}/undo`)
      upsertLocalImportBatch(res.importBatch)
      // Server cascade-deleted the tagged rows — refresh both customer + bead caches.
      const batch = res.importBatch
      if (batch.kind === 'customers') refreshCustomers().catch(() => {})
      else refreshBeads().catch(() => {})
      return { ok: true, removed: res.removed }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to undo import.' }
    }
  },
}

export type Repo = typeof repo
export type { Role, EntityKind, MovementType }
