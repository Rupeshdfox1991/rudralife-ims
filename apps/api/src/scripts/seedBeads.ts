// ============================================================================
// Seed sample beads + their certificates so the Inventory + Reports views
// demo non-empty after a fresh DB. IDs match the original web seed shape so
// any localStorage data referencing them keeps resolving.
//
// Usage (from apps/api): npm run seed:beads
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Bead } from '../models/Bead.js'
import { Certificate } from '../models/Certificate.js'

interface SeedBead {
  _id: string
  barcode: string
  lotId: string
  batchId: string
  vendorId: string
  mukhi: number
  sizeTier: string
  state: string
  locationId: string
  custodianUserId?: string
  costValue: number
  price?: number
  highValue?: boolean
  certificateId?: string
  packedAt?: Date
  soldSaleId?: string
}

const N = new Date()
const ago = (d: number) => new Date(N.getTime() - d * 86400000)
const yyyymm = `${N.getFullYear()}${String(N.getMonth() + 1).padStart(2, '0')}`

const BEADS: SeedBead[] = [
  // 5 Mukhi — first four from lot_5m at Mumbai retail. bead_5_4 is sold.
  { _id: 'bead_5_1', barcode: `RUD5MR${yyyymm}00001`, lotId: 'lot_5m', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, sizeTier: 'Regular', state: 'sellable', locationId: 'loc_mum', certificateId: 'cert_5_1', costValue: 50, price: 550, highValue: false, packedAt: ago(88) },
  { _id: 'bead_5_2', barcode: `RUD5MR${yyyymm}00002`, lotId: 'lot_5m', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, sizeTier: 'Regular', state: 'sellable', locationId: 'loc_mum', certificateId: 'cert_5_2', costValue: 50, price: 550, highValue: false, packedAt: ago(86) },
  { _id: 'bead_5_3', barcode: `RUD5MR${yyyymm}00003`, lotId: 'lot_5m', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, sizeTier: 'Regular', state: 'missing', locationId: 'loc_mum', certificateId: 'cert_5_3', costValue: 50, price: 550, highValue: false, packedAt: ago(85) },
  { _id: 'bead_5_4', barcode: `RUD5MR${yyyymm}00004`, lotId: 'lot_5m', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, sizeTier: 'Regular', state: 'sold', locationId: 'loc_mum', certificateId: 'cert_5_4', costValue: 50, price: 550, highValue: false, packedAt: ago(82), soldSaleId: 'sale_4' },
  // 1 Mukhi — founder vault, sold
  { _id: 'bead_1_1', barcode: `RUD1MSXL${yyyymm}00001`, lotId: 'lot_1m', batchId: 'batch_2', vendorId: 'ven_1', mukhi: 1, sizeTier: 'Super XL', state: 'sold', locationId: 'loc_t', custodianUserId: 'u_founder', certificateId: 'cert_1_1', costValue: 200000, price: 285000, highValue: true, packedAt: ago(50), soldSaleId: 'sale_2' },
  // 14 Mukhi — extremely rare, founder vault
  { _id: 'bead_14_1', barcode: `RUD14MXL${yyyymm}00001`, lotId: 'lot_14m', batchId: 'batch_2', vendorId: 'ven_1', mukhi: 14, sizeTier: 'XL', state: 'sellable', locationId: 'loc_t', custodianUserId: 'u_founder', certificateId: 'cert_14_1', costValue: 900000, price: 1250000, highValue: true, packedAt: ago(48) },
  // Aged stock — long-shelf beads for Bead Passport mode 2
  { _id: 'bead_aged_1', barcode: `RUD5MR${yyyymm}00010`, lotId: 'lot_5m', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, sizeTier: 'Regular', state: 'sellable', locationId: 'loc_mum', certificateId: 'cert_aged_1', costValue: 50, price: 550, highValue: false, packedAt: ago(220) },
  { _id: 'bead_aged_2', barcode: `RUD6MR${yyyymm}00010`, lotId: 'lot_6m', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 6, sizeTier: 'Regular', state: 'sellable', locationId: 'loc_mum', certificateId: 'cert_aged_2', costValue: 80, price: 900, highValue: false, packedAt: ago(240) },
]

interface SeedCert {
  _id: string
  certNo: string
  beadId: string
  issuedByUserId: string
  issuedAt: Date
  testedAt: Date
  params: { productName: string; faces: number; origin?: string; weightGrams?: number; diameterMm?: number; specifications?: string }
}

const CERTS: SeedCert[] = [
  { _id: 'cert_5_1', certNo: 'RRTL-2026-00001', beadId: 'bead_5_1', issuedByUserId: 'u_founder', issuedAt: ago(88), testedAt: ago(88), params: { productName: '5 Mukhi Regular', faces: 5, origin: 'Nepal', weightGrams: 5.2, diameterMm: 17 } },
  { _id: 'cert_5_2', certNo: 'RRTL-2026-00002', beadId: 'bead_5_2', issuedByUserId: 'u_founder', issuedAt: ago(86), testedAt: ago(86), params: { productName: '5 Mukhi Regular', faces: 5, origin: 'Nepal', weightGrams: 5.3, diameterMm: 17 } },
  { _id: 'cert_5_3', certNo: 'RRTL-2026-00003', beadId: 'bead_5_3', issuedByUserId: 'u_founder', issuedAt: ago(85), testedAt: ago(85), params: { productName: '5 Mukhi Regular', faces: 5, origin: 'Nepal', weightGrams: 5.0, diameterMm: 17 } },
  { _id: 'cert_5_4', certNo: 'RRTL-2026-00004', beadId: 'bead_5_4', issuedByUserId: 'u_founder', issuedAt: ago(82), testedAt: ago(82), params: { productName: '5 Mukhi Regular', faces: 5, origin: 'Nepal', weightGrams: 5.4, diameterMm: 17 } },
  { _id: 'cert_1_1', certNo: 'RRTL-2026-00005', beadId: 'bead_1_1', issuedByUserId: 'u_founder', issuedAt: ago(50), testedAt: ago(50), params: { productName: '1 Mukhi Super XL', faces: 1, origin: 'Nepal', weightGrams: 12.3, diameterMm: 25 } },
  { _id: 'cert_14_1', certNo: 'RRTL-2026-00006', beadId: 'bead_14_1', issuedByUserId: 'u_founder', issuedAt: ago(48), testedAt: ago(48), params: { productName: '14 Mukhi XL — Deva Mani', faces: 14, origin: 'Nepal', weightGrams: 9.8, diameterMm: 22 } },
  { _id: 'cert_aged_1', certNo: 'RRTL-2025-00200', beadId: 'bead_aged_1', issuedByUserId: 'u_founder', issuedAt: ago(220), testedAt: ago(220), params: { productName: '5 Mukhi Regular', faces: 5, origin: 'Nepal', weightGrams: 5.1, diameterMm: 17 } },
  { _id: 'cert_aged_2', certNo: 'RRTL-2025-00150', beadId: 'bead_aged_2', issuedByUserId: 'u_founder', issuedAt: ago(240), testedAt: ago(240), params: { productName: '6 Mukhi Regular', faces: 6, origin: 'Nepal', weightGrams: 6.0, diameterMm: 18 } },
]

async function main() {
  await connectMongo()
  let bCreated = 0, bSkipped = 0, cCreated = 0, cSkipped = 0
  for (const row of BEADS) {
    if (await Bead.findById(row._id)) { bSkipped++; continue }
    await Bead.create(row)
    bCreated++
  }
  for (const row of CERTS) {
    if (await Certificate.findById(row._id)) { cSkipped++; continue }
    await Certificate.create(row)
    cCreated++
  }
  // eslint-disable-next-line no-console
  console.log(`Beads:        ${bCreated} created, ${bSkipped} already existed.`)
  // eslint-disable-next-line no-console
  console.log(`Certificates: ${cCreated} created, ${cSkipped} already existed.`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
