// ============================================================================
// Seed sample purchase batches + lots so the Procurement and NT views demo
// non-empty after a fresh DB. Lot IDs and codes mirror the original web seed
// so any localStorage-side data referencing them keeps resolving.
//
// Usage (from apps/api): npm run seed:procurement
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { PurchaseBatch } from '../models/PurchaseBatch.js'
import { Lot } from '../models/Lot.js'

const BATCHES = [
  { _id: 'batch_1', batchCode: 'INW-2026-0001', vendorId: 'ven_1', receivedByUserId: 'u_founder', locationId: 'loc_s', totalValue: 39000, currency: 'INR' as const, notes: 'Mixed Mukhi lot, monsoon shipment.' },
  { _id: 'batch_2', batchCode: 'INW-2026-0002', vendorId: 'ven_1', receivedByUserId: 'u_founder', locationId: 'loc_s', totalValue: 4300000, currency: 'INR' as const, notes: 'Rare high-Mukhi consignment — founder review.' },
  { _id: 'batch_3', batchCode: 'INW-2026-0003', vendorId: 'ven_2', receivedByUserId: 'u_founder', locationId: 'loc_s', totalValue: 7300, currency: 'INR' as const, notes: 'Indonesian small beads for malas.' },
]

const LOTS = [
  { _id: 'lot_5m', lotCode: 'LOT-2026-0001', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, quantity: 168, initialQuantity: 180, purchasePrice: 7560, state: 'partially_certified' as const, locationId: 'loc_lab', testPriority: 'high' as const, sentFromLocationId: 'loc_s' },
  { _id: 'lot_6m', lotCode: 'LOT-2026-0002', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 6, quantity: 4, initialQuantity: 4, purchasePrice: 320, state: 'uninspected' as const, locationId: 'loc_t' },
  { _id: 'lot_1m', lotCode: 'LOT-2026-0003', batchId: 'batch_2', vendorId: 'ven_1', mukhi: 1, quantity: 0, initialQuantity: 1, purchasePrice: 200000, state: 'consumed' as const, locationId: 'loc_t' },
  { _id: 'lot_14m', lotCode: 'LOT-2026-0007', batchId: 'batch_2', vendorId: 'ven_1', mukhi: 14, quantity: 2, initialQuantity: 3, purchasePrice: 2700000, state: 'partially_certified' as const, locationId: 'loc_t', custodianUserId: 'u_founder' },
  { _id: 'lot_4m_un', lotCode: 'LOT-2026-0006', batchId: 'batch_3', vendorId: 'ven_2', mukhi: 4, quantity: 4, initialQuantity: 4, purchasePrice: 200, state: 'uninspected' as const, locationId: 'loc_s' },
  { _id: 'lot_3m_un', lotCode: 'LOT-2026-0008', batchId: 'batch_3', vendorId: 'ven_2', mukhi: 3, quantity: 4, initialQuantity: 4, purchasePrice: 180, state: 'uninspected' as const, locationId: 'loc_s' },
]

async function main() {
  await connectMongo()
  let bCreated = 0, bSkipped = 0, lCreated = 0, lSkipped = 0
  for (const row of BATCHES) {
    if (await PurchaseBatch.findById(row._id)) { bSkipped++; continue }
    await PurchaseBatch.create(row)
    bCreated++
  }
  for (const row of LOTS) {
    if (await Lot.findById(row._id)) { lSkipped++; continue }
    await Lot.create(row)
    lCreated++
  }
  // eslint-disable-next-line no-console
  console.log(`Batches: ${bCreated} created, ${bSkipped} already existed.`)
  // eslint-disable-next-line no-console
  console.log(`Lots:    ${lCreated} created, ${lSkipped} already existed.`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
