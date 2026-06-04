// ============================================================================
// Seed the masters that every other collection references: vendors + locations.
// Idempotent — re-runs skip rows whose id already exists.
//
// Usage (from apps/api): npm run seed:masters
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Vendor } from '../models/Vendor.js'
import { Location } from '../models/Location.js'

// Vendor master — current names + contacts. The client renamed the original
// stub vendors (Himalayan / Java / Haridwar) through the Procurement UI on
// 2026-06-03; this seed mirrors that live state so a fresh `seed:masters` run
// doesn't bring the old names back. Idempotent — existing rows are skipped.
const VENDORS = [
  { _id: 'ven_1', code: 'VND-001', name: 'Sachin Sources',      contactPerson: 'Sachin P',        phone: '+977 999999999',  email: 'sachinl@abc.com', address: 'Kathmandu, Nepal',          gstin: '27ASAPP9081G1ZG', rating: 5, notes: 'Premium source, 12-year relationship. Best for 5-7 Mukhi.' },
  { _id: 'ven_2', code: 'VND-002', name: 'Nepal Origin',        contactPerson: 'Asha Tamang',     phone: '+977 8898002303', email: 'amar@abc.com',    address: 'Pokhara, Nepal',            gstin: '27ASAPP9081G1ZG', rating: 4, notes: 'Specialises in rare 14M+ Mukhi.' },
  { _id: 'ven_3', code: 'VND-003', name: 'Sahyadri Farm House', contactPerson: 'Mayur Khairnar',  phone: '+91 8657433009',  email: 'mayur@abc.com',   address: 'Nashik, Maharashtra',       gstin: '27ABCDE1234F1Z5', rating: 4, notes: 'Domestic alternative for 5-6 Mukhi.' },
  { _id: 'ven_4', code: 'VND-004', name: 'Saraswati',           contactPerson: 'Rupesh',          phone: '+91 8888888888',  email: 'rupesh@abc.com',  address: 'Bangalore, Karnataka',      gstin: '29MNOPQ5678G1Z2', rating: 3, notes: 'Bandh-grade beads, good 11M+.' },
  { _id: 'ven_5', code: 'VND-005', name: 'Mt. Kailash',         contactPerson: 'Hyadri',          phone: '+91 99100 55510', email: 'test@abc.com',    address: 'Dehradun, Uttarakhand',     gstin: '05XYZAB9999H2Z9', rating: 5, notes: 'Reserved for 14M+ ultra-rare; small batches.' },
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
