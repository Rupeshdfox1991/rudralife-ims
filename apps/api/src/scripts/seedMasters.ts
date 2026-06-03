// ============================================================================
// Seed the masters that every other collection references: vendors + locations.
// Idempotent — re-runs skip rows whose id already exists.
//
// Usage (from apps/api): npm run seed:masters
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Vendor } from '../models/Vendor.js'
import { Location } from '../models/Location.js'

const VENDORS = [
  { _id: 'ven_1', code: 'VND-001', name: 'Himalayan Rudraksha Traders', contactPerson: 'Bishnu Thapa', phone: '+977 980 1234567', email: 'sales@himalayanrudraksha.np', address: 'Kathmandu, Nepal', rating: 5, notes: 'Premium Nepali sourcing, reliable on rare Mukhi.' },
  { _id: 'ven_2', code: 'VND-002', name: 'Java Bead Imports', contactPerson: 'Andi Pratama', phone: '+62 812 3456 7890', email: 'andi@javabead.id', address: 'Surabaya, Indonesia', rating: 4, notes: 'Indonesian small-bead supply, good for combinations.' },
  { _id: 'ven_3', code: 'VND-003', name: 'Haridwar Spiritual Supplies', contactPerson: 'Mahesh Sharma', phone: '+91 99999 88888', email: 'mahesh@haridwarspiritual.in', address: 'Haridwar, Uttarakhand', gstin: '05ABCDE1234F1Z5', rating: 3, notes: 'Domestic backup vendor.' },
]

const LOCATIONS = [
  { _id: 'loc_t', code: 'T', name: 'Store T — Founder Vault', type: 'founder_store', city: 'Mumbai', custodianUserId: 'u_founder', isHighValueVault: true, active: true },
  { _id: 'loc_s', code: 'S', name: 'Store S — Central Warehouse', type: 'warehouse', city: 'Mumbai', active: true },
  { _id: 'loc_mum', code: 'MUM', name: 'Mumbai Retail Store', type: 'retail_store', city: 'Mumbai', active: true },
  { _id: 'loc_insp', code: 'INSP', name: 'Visual Inspection Bay', type: 'inspection', city: 'Mumbai', active: true },
  { _id: 'loc_lab', code: 'RRTL', name: 'RRTL Certification Lab', type: 'lab', city: 'Mumbai', active: true },
  {
    _id: 'loc_del', code: 'DEL', name: 'Delhi Retail Store', type: 'retail_store', city: 'Delhi', active: true,
    custodianUserId: 'u_rec3',
    recommenderUserIds: ['u_rec3'],
    accountantUserIds: ['u_acc1'],
    recommenderCodes: [{ userId: 'u_rec3', code: '7777' }],
  },
]

async function main() {
  await connectMongo()
  let vCreated = 0, vSkipped = 0, lCreated = 0, lSkipped = 0
  for (const row of VENDORS) {
    if (await Vendor.findById(row._id)) { vSkipped++; continue }
    await Vendor.create(row)
    vCreated++
  }
  for (const row of LOCATIONS) {
    if (await Location.findById(row._id)) { lSkipped++; continue }
    await Location.create(row)
    lCreated++
  }
  // eslint-disable-next-line no-console
  console.log(`Vendors: ${vCreated} created, ${vSkipped} already existed.`)
  // eslint-disable-next-line no-console
  console.log(`Locations: ${lCreated} created, ${lSkipped} already existed.`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
