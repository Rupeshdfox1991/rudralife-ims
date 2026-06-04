// ============================================================================
// seedDemo.ts — Full 6-month presenter demo state for Rudralife IMS.
//
// Wipes every transactional collection + base masters that are demo-relevant,
// then re-creates a coherent multi-week story across procurement, inspection,
// RRTL certification, exhibitions, sales, feedback, and risk so a presenter
// can walk a founder through the entire app with rich, realistic data.
//
// 5 "live demo hooks" are intentionally left for the presenter to action on
// stage:
//   1. Open inspection request at the bay (presenter inspects as Deepak)
//   2. Pending dispatch to Pune Expo (presenter accepts as Yash with PIN 4321)
//   3. Pending cheque on a Pune sale (presenter clears as founder)
//   4. Open discrepancy at Pune (presenter approves as founder)
//   5. Pending 45-day feedback request (presenter sends WhatsApp as Yash)
//
// Idempotent: re-run to refresh the demo state at any time. Founder + staff
// passwords are NOT touched (so the presenter's existing logins keep working).
//
// Usage (from apps/api):  npm run seed:demo
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { hashPassword } from '../utils/passwords.js'
import { User } from '../models/User.js'
import { Location } from '../models/Location.js'
import { Vendor } from '../models/Vendor.js'
import { Customer } from '../models/Customer.js'
import { SizeGrade } from '../models/SizeGrade.js'
import { SKU } from '../models/SKU.js'
import { PurchaseBatch } from '../models/PurchaseBatch.js'
import { Lot } from '../models/Lot.js'
import { InspectionRequest } from '../models/InspectionRequest.js'
import { LabBatch } from '../models/LabBatch.js'
import { Bead } from '../models/Bead.js'
import { Certificate } from '../models/Certificate.js'
import { Movement } from '../models/Movement.js'
import { AuditLog } from '../models/AuditLog.js'
import { Exhibition } from '../models/Exhibition.js'
import { ExhibitionExpense } from '../models/ExhibitionExpense.js'
import { Dispatch } from '../models/Dispatch.js'
import { Sale } from '../models/Sale.js'
import { Discrepancy } from '../models/Discrepancy.js'
import { Feedback, feedbackToken } from '../models/Feedback.js'
import { Combination } from '../models/Combination.js'
import { Conversion } from '../models/Conversion.js'
import { TestingRequest } from '../models/TestingRequest.js'
import { ImportBatch } from '../models/ImportBatch.js'

// ─── Time helpers — everything is backdated relative to "now" so reports
//     + dashboards show realistic recency for the demo. ─────────────────────
const N = Date.now()
const ago = (days: number, hours = 12) => new Date(N - days * 86400000 + hours * 3600000)
const future = (days: number) => new Date(N + days * 86400000)
const yyyymm = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`

// Lazy id mint for collections we don't care about deterministically
let seq = 0
const next = (prefix: string) => `${prefix}_${(++seq).toString(36)}${Math.random().toString(36).slice(2, 7)}`

async function main() {
  await connectMongo()
  console.log('[seed:demo] Connected to Mongo. Wiping demo-relevant collections…')

  // ─── 0. Wipe everything transactional + masters we recreate ──────────────
  // Keep: User (preserves passwords). Drop everything else demo-relevant.
  await Promise.all([
    Location.deleteMany({}),
    Vendor.deleteMany({}),
    Customer.deleteMany({}),
    SizeGrade.deleteMany({}),
    SKU.deleteMany({}),
    PurchaseBatch.deleteMany({}),
    Lot.deleteMany({}),
    InspectionRequest.deleteMany({}),
    TestingRequest.deleteMany({}),
    LabBatch.deleteMany({}),
    Bead.deleteMany({}),
    Certificate.deleteMany({}),
    Movement.deleteMany({}),
    AuditLog.deleteMany({}),
    Exhibition.deleteMany({}),
    ExhibitionExpense.deleteMany({}),
    Dispatch.deleteMany({}),
    Sale.deleteMany({}),
    Discrepancy.deleteMany({}),
    Feedback.deleteMany({}),
    Combination.deleteMany({}),
    Conversion.deleteMany({}),
    ImportBatch.deleteMany({}),
  ])
  // For users, only ensure the demo-roster users exist. Don't touch founder password.
  console.log('[seed:demo] Collections cleared. Re-creating base masters…')

  // ─── 1. Users — ensure demo roster exists. Founder created elsewhere. ────
  // Read existing founder for actor references. If missing, fail loudly.
  const founder = await User.findOne({ role: 'founder' })
  if (!founder) {
    throw new Error('No founder exists. Run `npm run seed:founder` first with FOUNDER_PASSWORD set.')
  }
  // Give the founder additionalRoles.recommender for the Pune expo cameo.
  await User.updateOne(
    { _id: founder._id },
    { $set: { additionalRoles: ['recommender'], secretCode: '0000' } },
  )

  // Define the rest of the team. Re-create every time so role/PIN changes
  // from earlier sessions don't bleed through into the demo.
  const STAFF: Array<{
    _id: string; name: string; email: string; phone: string; role: string; secretCode?: string;
    additionalRoles?: string[]; avatarColor: string;
  }> = [
    { _id: 'u_admin', name: 'Priya Nair', email: 'admin@rudralife.com', phone: '+91 99887 76601', role: 'admin', avatarColor: '#8b5cf6' },
    { _id: 'u_wh', name: 'Vikram Rao', email: 'warehouse@rudralife.com', phone: '+91 99887 76602', role: 'warehouse_manager', avatarColor: '#0ea5e9' },
    { _id: 'u_store', name: 'Sunita Patil', email: 'store@rudralife.com', phone: '+91 99887 76603', role: 'store_team', avatarColor: '#10b981' },
    { _id: 'u_insp1', name: 'Deepak Joshi', email: 'inspector1@rudralife.com', phone: '+91 99887 76604', role: 'inspection_team', avatarColor: '#f59e0b' },
    { _id: 'u_insp2', name: 'Anjali Desai', email: 'inspector2@rudralife.com', phone: '+91 99887 76605', role: 'inspection_team', avatarColor: '#f59e0b' },
    { _id: 'u_lab', name: 'Dr. Kavita Iyer', email: 'lab1@rudralife.com', phone: '+91 99887 76606', role: 'lab_team', avatarColor: '#8b5cf6' },
    { _id: 'u_lab2', name: 'Rahul Menon', email: 'lab2@rudralife.com', phone: '+91 99887 76607', role: 'lab_team', avatarColor: '#8b5cf6' },
    { _id: 'u_lab3', name: 'Sneha Rao', email: 'lab3@rudralife.com', phone: '+91 99887 76608', role: 'lab_team', avatarColor: '#8b5cf6' },
    { _id: 'u_rec1', name: 'Yash Seetha', email: 'yash@rudralife.com', phone: '+91 99887 76609', role: 'recommender', secretCode: '4321', avatarColor: '#dc2626' },
    { _id: 'u_rec2', name: 'Saumil Seetha', email: 'saumil@rudralife.com', phone: '+91 99887 76610', role: 'recommender', secretCode: '8765', avatarColor: '#dc2626' },
    { _id: 'u_rec3', name: 'Hemlata Sojitra', email: 'hemlata@rudralife.com', phone: '+91 99887 76611', role: 'recommender', secretCode: '7777', avatarColor: '#dc2626' },
    { _id: 'u_rec4', name: 'Dhruv Prakash Sinha', email: 'dhruv@rudralife.com', phone: '+91 99887 76612', role: 'recommender', secretCode: '5511', avatarColor: '#dc2626' },
    { _id: 'u_rec5', name: 'Shruti Sharma', email: 'shruti@rudralife.com', phone: '+91 99887 76613', role: 'recommender', secretCode: '9922', avatarColor: '#dc2626' },
    { _id: 'u_rec6', name: 'Madhulika Namboodiri', email: 'madhulika@rudralife.com', phone: '+91 99887 76614', role: 'recommender', secretCode: '6633', avatarColor: '#dc2626' },
    { _id: 'u_rec7', name: 'Shilpa Aggarwal', email: 'shilpa@rudralife.com', phone: '+91 99887 76615', role: 'recommender', secretCode: '4444', avatarColor: '#dc2626' },
    { _id: 'u_acc1', name: 'Sanjay Gupta', email: 'accountant@rudralife.com', phone: '+91 99887 76616', role: 'accountant', avatarColor: '#f97316' },
    { _id: 'u_maker', name: 'Lata Shinde', email: 'malamaker@rudralife.com', phone: '+91 99887 76617', role: 'mala_maker', avatarColor: '#06b6d4' },
    { _id: 'u_support', name: 'Anil Verma', email: 'support@rudralife.com', phone: '+91 99887 76618', role: 'support', avatarColor: '#0891b2' },
  ]
  const staffPwd = await hashPassword(process.env.STAFF_PASSWORD || 'rudralife123')
  for (const s of STAFF) {
    await User.findOneAndUpdate(
      { _id: s._id },
      {
        $set: {
          name: s.name, email: s.email, phone: s.phone, role: s.role,
          secretCode: s.secretCode, additionalRoles: s.additionalRoles ?? [],
          avatarColor: s.avatarColor, active: true,
          passwordHash: staffPwd, // reset password to known demo value
        },
      },
      { upsert: true, new: true },
    )
  }
  console.log(`[seed:demo] Users: founder + ${STAFF.length} staff ready.`)

  // ─── 2. Locations ────────────────────────────────────────────────────────
  // Mumbai HQ retail + the two stocks (T = founder vault, S = central warehouse)
  // + inspection bay + lab + Delhi retail. Pune + Bangalore exhibition locations
  // are created later alongside their exhibitions.
  await Location.create([
    { _id: 'loc_mum', code: 'MUM', name: 'Mumbai Main Store', type: 'retail_store', city: 'Mumbai', custodianUserId: 'u_store', recommenderUserIds: ['u_rec1', 'u_rec2'], accountantUserIds: ['u_acc1'], helperUserIds: ['u_store'], malaMakerUserIds: ['u_maker'], recommenderCodes: [{ userId: 'u_rec1', code: '4321' }, { userId: 'u_rec2', code: '8765' }], active: true },
    { _id: 'loc_t', code: 'T', name: 'Founder Vault — Store T', type: 'founder_store', city: 'Mumbai', custodianUserId: 'u_founder', active: true },
    { _id: 'loc_s', code: 'S', name: 'Central Warehouse — Store S', type: 'warehouse', city: 'Mumbai', custodianUserId: 'u_wh', active: true },
    { _id: 'loc_insp', code: 'INSP', name: 'Inspection Bay', type: 'inspection', city: 'Mumbai', active: true },
    { _id: 'loc_lab', code: 'LAB', name: 'RRTL Lab', type: 'lab', city: 'Mumbai', custodianUserId: 'u_lab', active: true },
    { _id: 'loc_del', code: 'DEL', name: 'Delhi Retail Store', type: 'retail_store', city: 'Delhi', custodianUserId: 'u_rec3', recommenderUserIds: ['u_rec3'], accountantUserIds: ['u_acc1'], recommenderCodes: [{ userId: 'u_rec3', code: '7777' }], active: true },
  ])

  // ─── 3. Vendors ──────────────────────────────────────────────────────────
  // Names + contact people match the live DB state. The client renamed these
  // through the Procurement → Vendors UI during real onboarding (2026-06-03);
  // re-seeds preserve the renames so a fresh demo doesn't undo their edits.
  await Vendor.create([
    { _id: 'ven_1', code: 'VND-001', name: 'Sachin Sources',      contactPerson: 'Sachin P',        phone: '+977 999999999',  email: 'sachinl@abc.com', address: 'Kathmandu, Nepal',          gstin: '27ASAPP9081G1ZG', rating: 5, notes: 'Premium source, 12-year relationship. Best for 5-7 Mukhi.' },
    { _id: 'ven_2', code: 'VND-002', name: 'Nepal Origin',        contactPerson: 'Asha Tamang',     phone: '+977 8898002303', email: 'amar@abc.com',    address: 'Pokhara, Nepal',            gstin: '27ASAPP9081G1ZG', rating: 4, notes: 'Specialises in rare 14M+ Mukhi.' },
    { _id: 'ven_3', code: 'VND-003', name: 'Sahyadri Farm House', contactPerson: 'Mayur Khairnar',  phone: '+91 8657433009',  email: 'mayur@abc.com',   address: 'Nashik, Maharashtra',       gstin: '27ABCDE1234F1Z5', rating: 4, notes: 'Domestic alternative for 5-6 Mukhi.' },
    { _id: 'ven_4', code: 'VND-004', name: 'Saraswati',           contactPerson: 'Rupesh',          phone: '+91 8888888888',  email: 'rupesh@abc.com',  address: 'Bangalore, Karnataka',      gstin: '29MNOPQ5678G1Z2', rating: 3, notes: 'Bandh-grade beads, good 11M+.' },
    { _id: 'ven_5', code: 'VND-005', name: 'Mt. Kailash',         contactPerson: 'Hyadri',          phone: '+91 99100 55510', email: 'test@abc.com',    address: 'Dehradun, Uttarakhand',     gstin: '05XYZAB9999H2Z9', rating: 5, notes: 'Reserved for 14M+ ultra-rare; small batches.' },
  ])

  // ─── 4. Catalog: SizeGrades + SKUs ───────────────────────────────────────
  await SizeGrade.create([
    { _id: 'grade_s', name: 'Small', code: 'S', order: 1 },
    { _id: 'grade_r', name: 'Regular', code: 'R', order: 2 },
    { _id: 'grade_l', name: 'Large', code: 'L', order: 3 },
    { _id: 'grade_xl', name: 'XL', code: 'XL', order: 4 },
    { _id: 'grade_xlc', name: 'XLC', code: 'XLC', order: 5 },
    { _id: 'grade_sxl', name: 'Super XL', code: 'SXL', order: 6 },
  ])

  // Pricing per Mukhi × Grade. Note: 1M + 14M flagged individuallyPriced so
  // each bead's price is set per-bead by the founder.
  const SKUS: Array<{ _id: string; sku: string; category: string; mukhi?: number; sizeTier?: string; title: string; basePrice: number; barcodePrefix?: string; individuallyPriced?: boolean }> = [
    // Singles
    { _id: 'sku_1m_sxl', sku: 'RUD-1M-SXL', category: 'single', mukhi: 1, sizeTier: 'Super XL', title: '1 Mukhi Rudraksha — Super XL', basePrice: 285000, individuallyPriced: true },
    { _id: 'sku_3m_r', sku: 'RUD-3M-REG', category: 'single', mukhi: 3, sizeTier: 'Regular', title: '3 Mukhi Rudraksha — Regular', basePrice: 350 },
    { _id: 'sku_4m_r', sku: 'RUD-4M-REG', category: 'single', mukhi: 4, sizeTier: 'Regular', title: '4 Mukhi Rudraksha — Regular', basePrice: 500 },
    { _id: 'sku_5m_r', sku: 'RUD-5M-REG', category: 'single', mukhi: 5, sizeTier: 'Regular', title: '5 Mukhi Rudraksha — Regular', basePrice: 550 },
    { _id: 'sku_5m_xl', sku: 'RUD-5M-XL', category: 'single', mukhi: 5, sizeTier: 'XL', title: '5 Mukhi Rudraksha — XL', basePrice: 1500 },
    { _id: 'sku_6m_r', sku: 'RUD-6M-REG', category: 'single', mukhi: 6, sizeTier: 'Regular', title: '6 Mukhi Rudraksha — Regular', basePrice: 900 },
    { _id: 'sku_7m_r', sku: 'RUD-7M-REG', category: 'single', mukhi: 7, sizeTier: 'Regular', title: '7 Mukhi Rudraksha — Regular', basePrice: 1850 },
    { _id: 'sku_8m_r', sku: 'RUD-8M-REG', category: 'single', mukhi: 8, sizeTier: 'Regular', title: '8 Mukhi Rudraksha — Regular', basePrice: 2750 },
    { _id: 'sku_11m_r', sku: 'RUD-11M-REG', category: 'single', mukhi: 11, sizeTier: 'Regular', title: '11 Mukhi Rudraksha — Regular', basePrice: 8500 },
    { _id: 'sku_12m_r', sku: 'RUD-12M-REG', category: 'single', mukhi: 12, sizeTier: 'Regular', title: '12 Mukhi Rudraksha — Regular', basePrice: 11000 },
    { _id: 'sku_14m_xl', sku: 'RUD-14M-XL', category: 'single', mukhi: 14, sizeTier: 'XL', title: '14 Mukhi Rudraksha — XL', basePrice: 1250000, individuallyPriced: true },
    // Bandhs
    { _id: 'sku_saraswati', sku: 'RUD-BANDH-SARASWATI', category: 'bandh', title: 'Saraswati Bandh', basePrice: 1350, barcodePrefix: 'SAR' },
    { _id: 'sku_swasthya', sku: 'RUD-BANDH-SWASTHYA', category: 'bandh', title: 'Swasthya Bandh', basePrice: 4050, barcodePrefix: 'SWA' },
    { _id: 'sku_wealth', sku: 'RUD-CMB-WEALTH', category: 'combination', title: 'Wealth Pendant', basePrice: 2500, barcodePrefix: 'WEA' },
  ]
  await SKU.create(SKUS)

  // ─── 5. Customers ───────────────────────────────────────────────────────
  const CUSTOMERS = [
    { _id: 'cust_1', name: 'Ramesh Iyer', phone: '+91 99000 11111', phoneDigits: '919900011111', email: 'ramesh.iyer@gmail.com', gotra: 'Bharadwaj', city: 'Mumbai', billingAddress: { line1: '12 Sea View', line2: 'Bandra West', city: 'Mumbai', state: 'Maharashtra', pincode: '400050', country: 'India' }, spiritualPreferences: ['health', 'peace'], tags: ['first-time'], createdAt: ago(140) },
    { _id: 'cust_2', name: 'Sneha Kapoor', phone: '+91 98765 43210', phoneDigits: '919876543210', email: 'sneha.kapoor@gmail.com', gotra: 'Kashyap', city: 'Mumbai', billingAddress: { line1: 'A-204', line2: 'Lokhandwala', city: 'Mumbai', state: 'Maharashtra', pincode: '400053', country: 'India' }, spiritualPreferences: ['wealth'], tags: ['repeat'], createdAt: ago(155) },
    { _id: 'cust_3', name: 'Arjun Singh', phone: '+91 90000 12345', phoneDigits: '919000012345', email: 'arjun@arjunco.in', gotra: 'Vatsa', city: 'Gurgaon', billingAddress: { line1: 'D-1402', line2: 'DLF Cyber City', city: 'Gurgaon', state: 'Haryana', pincode: '122002', country: 'India' }, spiritualPreferences: ['wealth', 'protection', 'career'], tags: ['VIP', 'repeat'], createdAt: ago(165) },
    { _id: 'cust_4', name: 'Lakshmi Rao', phone: '+91 99220 33344', phoneDigits: '919922033344', email: 'lakshmi.rao@yahoo.com', gotra: 'Vasishta', city: 'Bangalore', billingAddress: { line1: '47 MG Road', city: 'Bangalore', state: 'Karnataka', pincode: '560001', country: 'India' }, spiritualPreferences: ['career', 'protection'], tags: ['VIP'], createdAt: ago(130) },
    { _id: 'cust_5', name: 'Vivek Sharma', phone: '+91 98112 22233', phoneDigits: '919811222233', email: 'vivek.s@gmail.com', city: 'Delhi', billingAddress: { city: 'Delhi', state: 'Delhi', pincode: '110001', country: 'India' }, spiritualPreferences: ['health'], tags: [], createdAt: ago(95) },
    { _id: 'cust_6', name: 'Priya Krishnan', phone: '+91 97123 11234', phoneDigits: '919712311234', email: 'priya.k@hotmail.com', city: 'Chennai', billingAddress: { city: 'Chennai', state: 'Tamil Nadu', pincode: '600028', country: 'India' }, spiritualPreferences: ['peace'], tags: ['repeat'], createdAt: ago(110) },
    { _id: 'cust_7', name: 'Anand Patel', phone: '+91 98220 55667', phoneDigits: '919822055667', email: 'anand.patel@yahoo.in', city: 'Ahmedabad', billingAddress: { city: 'Ahmedabad', state: 'Gujarat', pincode: '380009', country: 'India' }, spiritualPreferences: ['wealth'], tags: [], createdAt: ago(80) },
    { _id: 'cust_8', name: 'Suresh Menon', phone: '+91 99462 77788', phoneDigits: '919946277788', email: 'sm@gmail.com', city: 'Kochi', billingAddress: { city: 'Kochi', state: 'Kerala', pincode: '682011', country: 'India' }, spiritualPreferences: ['protection'], tags: ['first-time'], createdAt: ago(45) },
    { _id: 'cust_9', name: 'Meena Joshi', phone: '+91 99876 12399', phoneDigits: '919987612399', city: 'Pune', billingAddress: { city: 'Pune', state: 'Maharashtra', pincode: '411001', country: 'India' }, spiritualPreferences: ['peace', 'health'], tags: [], createdAt: ago(40) },
    { _id: 'cust_10', name: 'Karan Malhotra', phone: '+91 98765 99988', phoneDigits: '919876599988', email: 'karan.m@gmail.com', city: 'Delhi', billingAddress: { city: 'Delhi', state: 'Delhi', pincode: '110017', country: 'India' }, spiritualPreferences: ['career'], tags: ['repeat'], createdAt: ago(60) },
    { _id: 'cust_11', name: 'Divya Iyer', phone: '+91 99004 77711', phoneDigits: '919900477711', email: 'divya.iyer@gmail.com', city: 'Mumbai', billingAddress: { city: 'Mumbai', state: 'Maharashtra', pincode: '400028', country: 'India' }, spiritualPreferences: ['wealth'], tags: [], createdAt: ago(25) },
    { _id: 'cust_12', name: 'Rohit Gupta', phone: '+91 98112 99988', phoneDigits: '919811299988', email: 'rohit.gupta@email.com', city: 'Mumbai', billingAddress: { city: 'Mumbai', state: 'Maharashtra', pincode: '400006', country: 'India' }, spiritualPreferences: ['protection'], tags: [], createdAt: ago(15) },
    { _id: 'cust_13', name: 'Rajesh Kumar', phone: '+91 98220 11788', phoneDigits: '919822011788', email: 'rajesh.k@yahoo.com', city: 'Mumbai', billingAddress: { city: 'Mumbai', state: 'Maharashtra', pincode: '400067', country: 'India' }, spiritualPreferences: ['peace'], tags: [], createdAt: ago(8) },
  ]
  await Customer.create(CUSTOMERS)
  console.log(`[seed:demo] Locations + Vendors + Catalog + ${CUSTOMERS.length} customers seeded.`)

  // ─── 6. Procurement, inspection, certification (5+ months of activity) ──
  // We build a small helper that:
  //  - Creates a PurchaseBatch + child Lots (uninspected at the given store)
  //  - Optionally walks the lots through inspection (split into accepted-at-RRTL
  //    + a vendor-return slice) and RRTL certification (mint Beads + Certificates).
  // All timestamps backdate consistently so reports + dashboard look realistic.

  let batchSeq = 0
  let lotSeq = 0
  let inspSeq = 0
  let labBatchSeq = 0
  let beadSeq = 0
  let certSeq = 0
  const batchCode = () => `INW-2025-${String(++batchSeq).padStart(4, '0')}`
  const lotCode = () => `LOT-2025-${String(++lotSeq).padStart(4, '0')}`
  const inspCode = () => `INSP-2025-${String(++inspSeq).padStart(4, '0')}`
  const labBatchCode = () => `RRTL-2025-B${String(++labBatchSeq).padStart(2, '0')}`

  const allBeads: Array<{ id: string; barcode: string; mukhi: number; sizeTier: string; price: number; state: string; locationId: string; lotId: string; batchId: string; vendorId: string; createdAt: Date; packedAt: Date }> = []

  interface ProcureSpec {
    vendorId: string
    receivedAt: Date
    locationId: 'loc_t' | 'loc_s'
    notes?: string
    lots: Array<{
      mukhi: number
      quantity: number
      unitCost: number // per bead cost
      // Lifecycle: where this lot ends up by demo "now". 'uninspected' = still NT.
      // 'inspected_partial' = some accepted, some rejected. 'certified' = walked
      // all the way through. 'rrtl_pending' = at RRTL but not certified yet.
      flow: 'uninspected' | 'inspected_partial' | 'certified' | 'rrtl_pending'
      acceptQty?: number       // when partial: how many accepted to RRTL
      rejectQty?: number       // when partial: how many returned to vendor
      certifyQty?: number      // when certified: how many beads minted
      rrtlRejectQty?: number   // when certified: how many rejected at RRTL
      defaultPrice?: number    // price per bead in catalogue terms
      sizeTier?: string        // override size tier
      grade?: string           // override single-grade for cert
    }>
  }

  const PROCUREMENT: ProcureSpec[] = [
    // Month 6 (180 days ago) — first batches that have fully consumed by now
    { vendorId: 'ven_1', receivedAt: ago(178), locationId: 'loc_s', notes: 'First batch of Q1', lots: [
      { mukhi: 5, quantity: 30, unitCost: 80, flow: 'certified', certifyQty: 28, rrtlRejectQty: 2, defaultPrice: 550, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 6, quantity: 15, unitCost: 130, flow: 'certified', certifyQty: 14, rrtlRejectQty: 1, defaultPrice: 900, sizeTier: 'Regular', grade: 'R' },
    ]},
    { vendorId: 'ven_2', receivedAt: ago(165), locationId: 'loc_t', notes: 'Rare 1M for vault', lots: [
      { mukhi: 1, quantity: 2, unitCost: 200000, flow: 'certified', certifyQty: 2, defaultPrice: 285000, sizeTier: 'Super XL', grade: 'SXL' },
    ]},
    { vendorId: 'ven_4', receivedAt: ago(155), locationId: 'loc_s', lots: [
      { mukhi: 4, quantity: 10, unitCost: 70, flow: 'certified', certifyQty: 9, rrtlRejectQty: 1, defaultPrice: 500, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 3, quantity: 8, unitCost: 50, flow: 'certified', certifyQty: 8, defaultPrice: 350, sizeTier: 'Regular', grade: 'R' },
    ]},
    // Month 5
    { vendorId: 'ven_5', receivedAt: ago(140), locationId: 'loc_t', notes: 'Ultra-rare 14M', lots: [
      { mukhi: 14, quantity: 2, unitCost: 900000, flow: 'certified', certifyQty: 2, defaultPrice: 1250000, sizeTier: 'XL', grade: 'XL' },
    ]},
    { vendorId: 'ven_1', receivedAt: ago(125), locationId: 'loc_s', lots: [
      { mukhi: 5, quantity: 40, unitCost: 80, flow: 'certified', certifyQty: 38, rrtlRejectQty: 2, defaultPrice: 550, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 6, quantity: 20, unitCost: 130, flow: 'certified', certifyQty: 19, rrtlRejectQty: 1, defaultPrice: 900, sizeTier: 'Regular', grade: 'R' },
    ]},
    // Month 4
    { vendorId: 'ven_2', receivedAt: ago(110), locationId: 'loc_t', lots: [
      { mukhi: 7, quantity: 15, unitCost: 280, flow: 'certified', certifyQty: 14, rrtlRejectQty: 1, defaultPrice: 1850, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 8, quantity: 10, unitCost: 380, flow: 'certified', certifyQty: 10, defaultPrice: 2750, sizeTier: 'Regular', grade: 'R' },
    ]},
    { vendorId: 'ven_3', receivedAt: ago(95), locationId: 'loc_s', lots: [
      { mukhi: 5, quantity: 50, unitCost: 75, flow: 'certified', certifyQty: 47, rrtlRejectQty: 3, defaultPrice: 550, sizeTier: 'Regular', grade: 'R' },
    ]},
    // Month 3
    { vendorId: 'ven_4', receivedAt: ago(75), locationId: 'loc_t', lots: [
      { mukhi: 11, quantity: 5, unitCost: 1200, flow: 'certified', certifyQty: 5, defaultPrice: 8500, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 12, quantity: 3, unitCost: 1800, flow: 'certified', certifyQty: 3, defaultPrice: 11000, sizeTier: 'Regular', grade: 'R' },
    ]},
    { vendorId: 'ven_1', receivedAt: ago(65), locationId: 'loc_s', lots: [
      { mukhi: 5, quantity: 30, unitCost: 80, flow: 'certified', certifyQty: 28, rrtlRejectQty: 2, defaultPrice: 550, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 4, quantity: 15, unitCost: 70, flow: 'certified', certifyQty: 14, rrtlRejectQty: 1, defaultPrice: 500, sizeTier: 'Regular', grade: 'R' },
    ]},
    // Month 2
    { vendorId: 'ven_3', receivedAt: ago(45), locationId: 'loc_s', lots: [
      { mukhi: 5, quantity: 40, unitCost: 75, flow: 'certified', certifyQty: 37, rrtlRejectQty: 3, defaultPrice: 550, sizeTier: 'Regular', grade: 'R' },
    ]},
    { vendorId: 'ven_2', receivedAt: ago(35), locationId: 'loc_t', lots: [
      { mukhi: 6, quantity: 25, unitCost: 130, flow: 'certified', certifyQty: 24, rrtlRejectQty: 1, defaultPrice: 900, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 7, quantity: 15, unitCost: 280, flow: 'certified', certifyQty: 14, rrtlRejectQty: 1, defaultPrice: 1850, sizeTier: 'Regular', grade: 'R' },
    ]},
    // Month 1 — recent activity
    { vendorId: 'ven_1', receivedAt: ago(20), locationId: 'loc_s', lots: [
      { mukhi: 5, quantity: 40, unitCost: 80, flow: 'certified', certifyQty: 38, rrtlRejectQty: 2, defaultPrice: 550, sizeTier: 'Regular', grade: 'R' },
      { mukhi: 6, quantity: 20, unitCost: 130, flow: 'certified', certifyQty: 19, rrtlRejectQty: 1, defaultPrice: 900, sizeTier: 'Regular', grade: 'R' },
    ]},
    { vendorId: 'ven_4', receivedAt: ago(10), locationId: 'loc_s', lots: [
      { mukhi: 4, quantity: 25, unitCost: 70, flow: 'rrtl_pending', acceptQty: 24, rejectQty: 1, defaultPrice: 500, sizeTier: 'Regular', grade: 'R' },
    ]},
    // LIVE DEMO HOOK #1 — uninspected lot just arrived, at inspection bay
    { vendorId: 'ven_5', receivedAt: ago(5), locationId: 'loc_s', notes: 'DEMO HOOK: presenter inspects on stage', lots: [
      { mukhi: 5, quantity: 15, unitCost: 75, flow: 'uninspected', sizeTier: 'Regular', grade: 'R' },
    ]},
    { vendorId: 'ven_3', receivedAt: ago(2), locationId: 'loc_t', lots: [
      { mukhi: 7, quantity: 10, unitCost: 280, flow: 'uninspected', sizeTier: 'Regular', grade: 'R' },
    ]},
  ]

  // Walk every spec and lay down all the underlying records.
  for (const spec of PROCUREMENT) {
    const bId = `batch_${String(batchSeq + 1).padStart(3, '0')}`
    const code = batchCode()
    const totalValue = spec.lots.reduce((s, l) => s + l.unitCost * l.quantity, 0)
    await PurchaseBatch.create({
      _id: bId, batchCode: code, vendorId: spec.vendorId, receivedByUserId: 'u_wh',
      locationId: spec.locationId, totalValue, currency: 'INR', notes: spec.notes,
      receivedAt: spec.receivedAt, createdAt: spec.receivedAt, updatedAt: spec.receivedAt,
    })
    // Movement.entityKind only allows lot/bead/combination — batch-level inward
    // is captured by the AuditLog row alone (Movement gets a lot-level row when
    // each lot is created below).
    await AuditLog.create({ _id: next('aud'), actorUserId: 'u_wh', action: 'batch.create', entityKind: 'batch', entityId: bId, meta: { code, totalValue, lots: spec.lots.length }, createdAt: spec.receivedAt })

    for (const ls of spec.lots) {
      const lotId = `lot_${String(lotSeq + 1).padStart(3, '0')}`
      const lCode = lotCode()
      const lotPrice = ls.unitCost * ls.quantity
      const lotCreated = spec.receivedAt

      if (ls.flow === 'uninspected') {
        // Lot stays at source store (NT) OR (for the "live demo hook" most recent
        // batches) sits at inspection bay attached to an open InspectionRequest.
        // Choose bay for the most recent ones so the demo flow works cleanly.
        const sendForInsp = (Date.now() - lotCreated.getTime()) / 86400000 < 7
        if (sendForInsp) {
          // Create InspectionRequest + put lot at bay tagged to it.
          const irId = next('insp')
          const reqCode = inspCode()
          await InspectionRequest.create({
            _id: irId, code: reqCode, sourceLocationId: spec.locationId,
            requestedByUserId: 'u_wh', createdAt: lotCreated, updatedAt: lotCreated,
            notes: 'Routine NT inspection',
          })
          await Lot.create({
            _id: lotId, lotCode: lCode, batchId: bId, vendorId: spec.vendorId,
            mukhi: ls.mukhi, quantity: ls.quantity, initialQuantity: ls.quantity,
            purchasePrice: lotPrice, state: 'uninspected',
            locationId: 'loc_insp', inspectionRequestId: irId,
            createdAt: lotCreated, updatedAt: lotCreated,
          })
          await AuditLog.create({ _id: next('aud'), actorUserId: 'u_wh', action: 'inspection_request.create', entityKind: 'inspection_request', entityId: irId, meta: { code: reqCode, lots: 1 }, createdAt: lotCreated })
        } else {
          await Lot.create({
            _id: lotId, lotCode: lCode, batchId: bId, vendorId: spec.vendorId,
            mukhi: ls.mukhi, quantity: ls.quantity, initialQuantity: ls.quantity,
            purchasePrice: lotPrice, state: 'uninspected', locationId: spec.locationId,
            createdAt: lotCreated, updatedAt: lotCreated,
          })
        }
        continue
      }

      // For all flows beyond uninspected: original lot is fully consumed by being
      // split into accepted (sent to lab) + rejected (vendor return) children.
      // We model the original lot as consumed (quantity=0) and create child lots
      // with the proper sourceLotId backlinks.
      //
      // CRITICAL: when the parent is fully split, BOTH quantity AND
      // initialQuantity must go to 0 — children carry the original portions
      // in their own initialQuantity fields. Otherwise the lineBreakdown
      // helper in Procurement.tsx (which sums initialQuantity across the
      // lineage to derive "bought") double-counts and the header "bought N"
      // disagrees with the per-stage breakdown rows below it.
      await Lot.create({
        _id: lotId, lotCode: lCode, batchId: bId, vendorId: spec.vendorId,
        mukhi: ls.mukhi, quantity: 0, initialQuantity: 0,
        purchasePrice: 0, state: 'consumed', locationId: spec.locationId,
        createdAt: lotCreated, updatedAt: spec.receivedAt,
      })

      const acceptDate = new Date(lotCreated.getTime() + 3 * 86400000)
      const acceptedQty = ls.acceptQty ?? (ls.certifyQty ?? 0) + (ls.rrtlRejectQty ?? 0)
      const rejectedQty = ls.rejectQty ?? Math.max(0, ls.quantity - acceptedQty)

      // Accept-split (→ lab)
      let acceptedLotId: string | null = null
      let labBId: string | null = null
      if (acceptedQty > 0) {
        labBId = next('lb')
        await LabBatch.create({ _id: labBId, code: labBatchCode(), source: `${spec.vendorId} intake`, createdAt: acceptDate, updatedAt: acceptDate, claimedByUserId: 'u_lab' })
        acceptedLotId = `lot_${String(lotSeq + 1).padStart(3, '0')}`
        lotSeq++
        await Lot.create({
          _id: acceptedLotId, lotCode: lotCode(), batchId: bId, vendorId: spec.vendorId,
          mukhi: ls.mukhi, quantity: ls.flow === 'rrtl_pending' ? acceptedQty : 0,
          initialQuantity: acceptedQty,
          purchasePrice: Math.round(ls.unitCost * acceptedQty),
          state: ls.flow === 'rrtl_pending' ? 'sent_to_lab' : 'consumed',
          locationId: 'loc_lab', sourceLotId: lotId,
          inspectedByUserId: 'u_insp1', labBatchId: labBId,
          preLabState: 'visually_inspected',
          createdAt: acceptDate, updatedAt: acceptDate,
        })
        await Movement.create({ _id: next('mov'), entityKind: 'lot', entityId: acceptedLotId, type: 'inspection', toState: 'sent_to_lab', byUserId: 'u_insp1', note: `${acceptedQty} accepted → RRTL`, createdAt: acceptDate })
        await AuditLog.create({ _id: next('aud'), actorUserId: 'u_insp1', action: 'lot.inspect_session', entityKind: 'lot', entityId: lotId, meta: { accepted: acceptedQty, rejected: rejectedQty }, createdAt: acceptDate })
      }
      // Reject-split (vendor return)
      if (rejectedQty > 0) {
        const rejLotId = `lot_${String(lotSeq + 1).padStart(3, '0')}`
        lotSeq++
        await Lot.create({
          _id: rejLotId, lotCode: lotCode(), batchId: bId, vendorId: spec.vendorId,
          mukhi: ls.mukhi, quantity: rejectedQty, initialQuantity: rejectedQty,
          purchasePrice: Math.round(ls.unitCost * rejectedQty),
          state: 'vendor_return', rejectStage: 'visual', sourceLotId: lotId,
          inspectedByUserId: 'u_insp1',
          createdAt: acceptDate, updatedAt: acceptDate,
        })
      }

      // Stop here for 'rrtl_pending' — beads not minted yet.
      if (ls.flow === 'rrtl_pending') continue

      // Certify into beads — mint them.
      const certDate = new Date(acceptDate.getTime() + 5 * 86400000)
      const ym = yyyymm(certDate)
      const gradeCode = ls.grade ?? 'R'
      const certifyQty = ls.certifyQty ?? 0
      const rrtlRejectQty = ls.rrtlRejectQty ?? 0

      for (let i = 0; i < certifyQty; i++) {
        const beadSeqStr = String(++beadSeq).padStart(5, '0')
        const beadId = `bead_${beadSeqStr}`
        const barcode = `RUD${ls.mukhi}M${gradeCode}${ym}${beadSeqStr}`
        const certId = `cert_${String(++certSeq).padStart(5, '0')}`
        const certNo = `RRTL-2025-${beadSeqStr}`
        const packedAt = new Date(certDate.getTime() + i * 60000)
        // Distribute final location: high-Mukhi (>=11) to founder vault, 14M to vault, 1M to vault. Rest to Mumbai retail except some seeded for upcoming dispatches.
        let finalLocation: string = 'loc_mum'
        if (ls.mukhi === 1 || ls.mukhi === 14 || ls.mukhi >= 11) finalLocation = 'loc_t'
        await Bead.create({
          _id: beadId, barcode, lotId: acceptedLotId!, batchId: bId, vendorId: spec.vendorId,
          mukhi: ls.mukhi, sizeTier: ls.sizeTier ?? 'Regular',
          state: 'sellable', locationId: finalLocation,
          custodianUserId: finalLocation === 'loc_t' ? 'u_founder' : undefined,
          costValue: ls.unitCost, price: ls.defaultPrice, highValue: ls.mukhi === 1 || ls.mukhi >= 14,
          certificateId: certId, packedAt,
          createdAt: certDate, updatedAt: certDate,
        })
        await Certificate.create({
          _id: certId, certNo, beadId, issuedByUserId: 'u_lab',
          params: { productName: `${ls.mukhi} Mukhi Rudraksha`, faces: ls.mukhi, origin: 'Nepal Himalayas', weightGrams: 1.2 + Math.random() * 0.6, diameterMm: 18 + Math.random() * 4, specifications: `${ls.sizeTier ?? 'Regular'} grade` },
          issuedAt: certDate, testedAt: certDate,
          createdAt: certDate, updatedAt: certDate,
        })
        await Movement.create({ _id: next('mov'), entityKind: 'bead', entityId: beadId, type: 'certified', toState: 'sellable', byUserId: 'u_lab', createdAt: certDate })
        allBeads.push({ id: beadId, barcode, mukhi: ls.mukhi, sizeTier: ls.sizeTier ?? 'Regular', price: ls.defaultPrice ?? 0, state: 'sellable', locationId: finalLocation, lotId: acceptedLotId!, batchId: bId, vendorId: spec.vendorId, createdAt: certDate, packedAt })
      }
      if (certifyQty > 0) {
        await AuditLog.create({ _id: next('aud'), actorUserId: 'u_lab', action: 'lot.certify', entityKind: 'lot', entityId: acceptedLotId!, meta: { count: certifyQty }, createdAt: certDate })
      }

      // RRTL rejects — create as rejected child lot.
      if (rrtlRejectQty > 0) {
        const rrejLotId = `lot_${String(lotSeq + 1).padStart(3, '0')}`
        lotSeq++
        await Lot.create({
          _id: rrejLotId, lotCode: lotCode(), batchId: bId, vendorId: spec.vendorId,
          mukhi: ls.mukhi, quantity: rrtlRejectQty, initialQuantity: rrtlRejectQty,
          purchasePrice: Math.round(ls.unitCost * rrtlRejectQty),
          state: 'rejected', rejectStage: 'rrtl', sourceLotId: acceptedLotId!,
          rejectedByUserId: 'u_lab', rejectedAt: certDate,
          createdAt: certDate, updatedAt: certDate,
        })
        await AuditLog.create({ _id: next('aud'), actorUserId: 'u_lab', action: 'lot.reject_rrtl', entityKind: 'lot', entityId: acceptedLotId!, meta: { qty: rrtlRejectQty }, createdAt: certDate })
      }
    }
    batchSeq++
  }
  console.log(`[seed:demo] Procurement complete: ${batchSeq} batches · ${allBeads.length} beads minted.`)

  // ─── 7. Aged-stock badge — backdate a few beads to 200+ days for the
  //     "Aged stock" report bucket to demo non-empty. ─────────────────────
  const agedBeads = allBeads.filter((b) => b.mukhi === 5 || b.mukhi === 6).slice(0, 4)
  for (const b of agedBeads) {
    const agedDate = ago(220 + Math.floor(Math.random() * 30))
    await Bead.updateOne({ _id: b.id }, { $set: { packedAt: agedDate, createdAt: agedDate } })
    await Certificate.updateOne({ beadId: b.id }, { $set: { testedAt: agedDate, issuedAt: agedDate, createdAt: agedDate } })
  }

  // ─── 8. Exhibitions ─────────────────────────────────────────────────────
  // Mumbai Shivratri (closed), Pune Spiritual Expo (active — demo hooks), Bangalore (planned).
  const shivLoc = 'loc_exh_shiv'
  const puneLoc = 'loc_exh_pune'
  const blrLoc = 'loc_exh_blr'

  await Location.create([
    { _id: shivLoc, code: 'EXH-SHIV', name: 'Mahashivratri Expo Ground', type: 'exhibition', city: 'Mumbai', active: false, exhibitionId: 'exh_shiv' },
    { _id: puneLoc, code: 'EXH-PUNE', name: 'Pune Spiritual Expo Ground', type: 'exhibition', city: 'Pune', active: true, exhibitionId: 'exh_pune' },
    { _id: blrLoc, code: 'EXH-BLR', name: 'Bangalore Yoga Sangam Ground', type: 'exhibition', city: 'Bangalore', active: true, exhibitionId: 'exh_blr' },
  ])

  // Exhibition 1: Mumbai Shivratri (CLOSED)
  const shivStart = ago(45)
  const shivEnd = ago(32)
  const shivClosed = ago(28)
  await Exhibition.create({
    _id: 'exh_shiv', code: 'EXH-2025-SHIV', name: 'Mumbai Mahashivratri 2025', city: 'Mumbai',
    venue: 'YB Chavan Hall, Mumbai', startDate: shivStart, endDate: shivEnd,
    locationId: shivLoc, status: 'closed', closedAt: shivClosed,
    recommenderUserIds: ['u_rec1', 'u_rec2'], accountantUserIds: ['u_acc1'],
    malaMakerUserIds: ['u_maker'], helperUserIds: ['u_store'],
    recommenderCodes: [{ userId: 'u_rec1', code: '4321' }, { userId: 'u_rec2', code: '8765' }],
    createdAt: ago(60), updatedAt: shivClosed,
  })

  // Exhibition 2: Pune Spiritual Expo (ACTIVE — demo focus)
  const puneStart = ago(12)
  const puneEnd = future(5)
  await Exhibition.create({
    _id: 'exh_pune', code: 'EXH-2026-PUNE', name: 'Pune Spiritual Expo 2026', city: 'Pune',
    venue: 'Agriculture College Ground, Pune', startDate: puneStart, endDate: puneEnd,
    locationId: puneLoc, status: 'active',
    recommenderUserIds: ['u_rec1', 'u_rec2', 'u_rec3', 'u_founder'],
    accountantUserIds: ['u_acc1'],
    malaMakerUserIds: ['u_maker'],
    helperUserIds: ['u_store', 'u_support'],
    recommenderCodes: [
      { userId: 'u_rec1', code: '4321' },
      { userId: 'u_rec2', code: '8765' },
      { userId: 'u_rec3', code: '7777' },
      { userId: 'u_founder', code: '0000' },
    ],
    createdAt: ago(20), updatedAt: ago(12),
  })

  // Exhibition 3: Bangalore Yoga Sangam (PLANNED — future)
  await Exhibition.create({
    _id: 'exh_blr', code: 'EXH-2026-BLR', name: 'Bangalore Yoga Sangam 2026', city: 'Bangalore',
    venue: 'Palace Grounds, Bangalore', startDate: future(15), endDate: future(28),
    locationId: blrLoc, status: 'planned',
    recommenderUserIds: ['u_rec3', 'u_rec5'], accountantUserIds: ['u_acc1'],
    malaMakerUserIds: ['u_maker'], helperUserIds: ['u_store'],
    recommenderCodes: [{ userId: 'u_rec3', code: '7777' }, { userId: 'u_rec5', code: '9922' }],
    createdAt: ago(5), updatedAt: ago(5),
  })

  // ─── 9. Mumbai Shivratri lifecycle (closed) ─────────────────────────────
  // Move a chunk of Mumbai beads to Shivratri (dispatch, accept, sell some, close)
  const shivBeads = allBeads.filter((b) => b.locationId === 'loc_mum').slice(0, 20)
  if (shivBeads.length > 0) {
    const shivDispId = 'dsp_shiv'
    await Dispatch.create({
      _id: shivDispId, code: 'DSP-2025-S01',
      fromLocationId: 'loc_mum', toLocationId: shivLoc, toExhibitionId: 'exh_shiv',
      status: 'accepted', dispatchedByUserId: 'u_wh', dispatchedAt: ago(46),
      acceptedByUserId: 'u_rec1', acceptedAt: ago(45),
      items: shivBeads.map((b) => ({ kind: 'bead', id: b.id, accepted: true })),
      createdAt: ago(46), updatedAt: ago(45),
    })
    // Mark the dispatched beads as having lived at the expo at that time. After
    // closure 18 stay sold, 2 returned. (Some beads we then "move back" by setting
    // current state.) For demo purposes: 16 sold, 2 returned (back at Mumbai), 2 missing/broken.
    for (let i = 0; i < shivBeads.length; i++) {
      const b = shivBeads[i]
      const movedAt = ago(45)
      if (i < 16) {
        // Sold within the expo — set as sold + tied to a sale created below.
        await Bead.updateOne({ _id: b.id }, { $set: { state: 'sold' } })
      } else if (i < 18) {
        // Returned to Mumbai post-expo — keep as sellable.
        // (state already sellable)
      } else if (i < 19) {
        // Broken
        await Bead.updateOne({ _id: b.id }, { $set: { state: 'broken', locationId: shivLoc } })
      } else {
        // Missing
        await Bead.updateOne({ _id: b.id }, { $set: { state: 'missing', locationId: shivLoc } })
      }
      await Movement.create({ _id: next('mov'), entityKind: 'bead', entityId: b.id, type: 'dispatch', toLocationId: shivLoc, byUserId: 'u_wh', createdAt: ago(46) })
      await Movement.create({ _id: next('mov'), entityKind: 'bead', entityId: b.id, type: 'accept', toLocationId: shivLoc, byUserId: 'u_rec1', createdAt: movedAt })
    }
    // Shiv expo broken discrepancy — resolved
    const shivBroken = shivBeads[18]
    await Discrepancy.create({
      _id: 'disc_shiv', beadId: shivBroken.id, type: 'broken',
      locationId: shivLoc, exhibitionId: 'exh_shiv',
      reportedByUserId: 'u_rec1', reportedAt: ago(38), status: 'approved',
      approvedByUserId: 'u_founder', resolvedAt: ago(36),
      reason: 'Cracked during stringing trial', writeOffValue: shivBroken.price,
      createdAt: ago(38), updatedAt: ago(36),
    })
    await AuditLog.create({ _id: next('aud'), actorUserId: 'u_rec1', action: 'discrepancy.report', entityKind: 'discrepancy', entityId: 'disc_shiv', meta: { type: 'broken' }, createdAt: ago(38) })
    await AuditLog.create({ _id: next('aud'), actorUserId: 'u_founder', action: 'discrepancy.approve', entityKind: 'discrepancy', entityId: 'disc_shiv', meta: { status: 'approved' }, createdAt: ago(36) })

    // Shiv expo expenses
    const SHIV_EXP = [
      { category: 'offline_marketing', amount: 8500, comment: 'Hoardings near venue' },
      { category: 'decoration', amount: 4500, comment: 'Marigold + diyas' },
      { category: 'pandit_dakshina', amount: 5100, comment: 'Opening puja' },
      { category: 'food', amount: 3200, comment: 'Team lunch x 3 days' },
      { category: 'travelling', amount: 7800, comment: 'Founder visit' },
      { category: 'online_marketing', amount: 5600, comment: 'Meta + Google ads' },
    ]
    for (const e of SHIV_EXP) {
      await ExhibitionExpense.create({ _id: next('exp'), exhibitionId: 'exh_shiv', category: e.category, amount: e.amount, comment: e.comment, enteredByUserId: 'u_acc1', createdAt: ago(40 + Math.floor(Math.random() * 8)) })
    }
  }

  // ─── 10. Sales at Shivratri (4) ────────────────────────────────────────
  let saleSeq = 0
  const saleId = () => `sale_${String(++saleSeq).padStart(4, '0')}`
  let billMumSeq = 0
  let billShivSeq = 0
  let billPuneSeq = 0
  let billWebSeq = 0
  let billDelSeq = 0
  const billNo = (prefix: string, seqFn: () => number) => `BILL-${prefix}-${String(seqFn()).padStart(4, '0')}`
  const nextShivBill = () => ++billShivSeq
  const nextMumBill = () => ++billMumSeq
  const nextPuneBill = () => ++billPuneSeq
  const nextWebBill = () => ++billWebSeq
  const nextDelBill = () => ++billDelSeq

  // Helper: customer snapshot
  const snap = (cId: string) => {
    const c = CUSTOMERS.find((c) => c._id === cId)!
    return { name: c.name, phone: c.phone, email: c.email, gotra: c.gotra, billingAddress: c.billingAddress }
  }

  const soldShiv = shivBeads.slice(0, 16) // indexes 0..15
  const SHIV_SALES = [
    { cust: 'cust_2', recs: 'u_rec1', beads: [soldShiv[0]], date: ago(42), mode: 'cash' as const },
    { cust: 'cust_3', recs: 'u_rec1', beads: [soldShiv[1], soldShiv[2], soldShiv[3]], date: ago(40), mode: 'card' as const },
    { cust: 'cust_4', recs: 'u_rec2', beads: [soldShiv[4], soldShiv[5], soldShiv[6], soldShiv[7], soldShiv[8]], date: ago(39), mode: 'upi' as const },
    { cust: 'cust_6', recs: 'u_rec2', beads: soldShiv.slice(9, 16), date: ago(37), mode: 'cash' as const },
  ]
  for (const s of SHIV_SALES) {
    const sid = saleId()
    const lines = s.beads.map((b, i) => ({ id: `${sid}_l${i}`, refKind: 'bead' as const, refId: b.id, title: `${b.mukhi} Mukhi Rudraksha — ${b.sizeTier}`, mukhi: b.mukhi, qty: 1, unitPrice: b.price, discount: 0, lineTotal: b.price }))
    const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0)
    await Sale.create({
      _id: sid, billNo: billNo('SHIV', nextShivBill), kind: 'invoice', channel: 'exhibition', exhibitionId: 'exh_shiv',
      customerId: s.cust, customerSnapshot: snap(s.cust),
      recommenderUserId: s.recs, accountantUserId: 'u_acc1',
      lines, subtotal, discountTotal: 0, grandTotal: subtotal, paidTotal: subtotal, dueTotal: 0,
      status: 'finalized',
      payments: [{ id: `${sid}_p1`, saleId: sid, mode: s.mode, amount: subtotal, status: 'cleared', receivedAt: s.date }],
      editLog: [], notifications: [],
      createdAt: s.date, finalizedAt: s.date,
    })
    // Update bead state with sale id
    for (const b of s.beads) {
      await Bead.updateOne({ _id: b.id }, { $set: { soldSaleId: sid } })
    }
  }

  // ─── 11. Walk-in sales at Mumbai (8 over 6 months) ─────────────────────
  const mumSellable = allBeads.filter((b) => b.locationId === 'loc_mum' && !shivBeads.includes(b))
  const arjun1m = allBeads.find((b) => b.mukhi === 1 && b.locationId === 'loc_t')
  const founderBeads = allBeads.filter((b) => b.locationId === 'loc_t' && b.mukhi !== 1).slice(0, 6)
  // Famous Arjun ₹2.85L 1 Mukhi sale
  if (arjun1m) {
    const sid = saleId()
    const arjunDate = ago(8)
    await Sale.create({
      _id: sid, billNo: billNo('MUM', nextMumBill), kind: 'invoice', channel: 'walk_in',
      customerId: 'cust_3', customerSnapshot: snap('cust_3'),
      recommenderUserId: 'u_rec2', accountantUserId: 'u_acc1',
      lines: [{ id: `${sid}_l1`, refKind: 'bead', refId: arjun1m.id, title: '1 Mukhi Rudraksha — Super XL', mukhi: 1, qty: 1, unitPrice: 285000, discount: 0, lineTotal: 285000 }],
      subtotal: 285000, discountTotal: 0, grandTotal: 285000, paidTotal: 100000, dueTotal: 185000,
      status: 'finalized',
      payments: [
        { id: `${sid}_p1`, saleId: sid, mode: 'cash', amount: 100000, status: 'cleared', receivedAt: arjunDate },
        // LIVE DEMO HOOK #3 — pending cheque for presenter to clear
        { id: `${sid}_p2`, saleId: sid, mode: 'cheque', amount: 185000, chequeNo: '004521', chequeDate: arjunDate, status: 'pending', receivedAt: arjunDate },
      ],
      editLog: [], notifications: [],
      createdAt: arjunDate, finalizedAt: arjunDate,
    })
    await Bead.updateOne({ _id: arjun1m.id }, { $set: { state: 'sold', soldSaleId: sid } })
  }

  // 5 more walk-ins spread over the months — mostly Mumbai beads
  const WALK_INS = [
    { cust: 'cust_1', recs: 'u_rec1', date: ago(105), beadIdx: 0, qty: 1 },
    { cust: 'cust_2', recs: 'u_rec1', date: ago(72), beadIdx: 1, qty: 1 },
    { cust: 'cust_5', recs: 'u_rec2', date: ago(50), beadIdx: 2, qty: 1 },
    { cust: 'cust_11', recs: 'u_rec1', date: ago(22), beadIdx: 3, qty: 2 },
    { cust: 'cust_12', recs: 'u_rec2', date: ago(14), beadIdx: 5, qty: 1 },
    { cust: 'cust_13', recs: 'u_rec1', date: ago(6), beadIdx: 7, qty: 1 },
  ]
  let beadOffset = 0
  for (const w of WALK_INS) {
    const idx = w.beadIdx + beadOffset
    const slice = mumSellable.slice(idx, idx + w.qty)
    if (slice.length === 0) continue
    const sid = saleId()
    const lines = slice.map((b, i) => ({ id: `${sid}_l${i}`, refKind: 'bead' as const, refId: b.id, title: `${b.mukhi} Mukhi Rudraksha — ${b.sizeTier}`, mukhi: b.mukhi, qty: 1, unitPrice: b.price, discount: 0, lineTotal: b.price }))
    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0)
    await Sale.create({
      _id: sid, billNo: billNo('MUM', nextMumBill), kind: 'invoice', channel: 'walk_in',
      customerId: w.cust, customerSnapshot: snap(w.cust),
      recommenderUserId: w.recs, accountantUserId: 'u_acc1',
      lines, subtotal, discountTotal: 0, grandTotal: subtotal, paidTotal: subtotal, dueTotal: 0,
      status: 'finalized',
      payments: [{ id: `${sid}_p1`, saleId: sid, mode: 'upi', amount: subtotal, status: 'cleared', receivedAt: w.date }],
      editLog: [], notifications: [],
      createdAt: w.date, finalizedAt: w.date,
    })
    for (const b of slice) await Bead.updateOne({ _id: b.id }, { $set: { state: 'sold', soldSaleId: sid } })
  }

  // ─── 12. Website orders (5 with shipment states) ────────────────────────
  const WEBSITE_ORDERS = [
    { cust: 'cust_4', rec: 'u_rec2', date: ago(82), mukhi: 5, qty: 4, shipment: 'delivered' },
    { cust: 'cust_6', rec: 'u_rec1', date: ago(55), mukhi: 6, qty: 2, shipment: 'delivered' },
    { cust: 'cust_7', rec: 'u_rec2', date: ago(28), mukhi: 7, qty: 1, shipment: 'shipped' },
    { cust: 'cust_8', rec: 'u_rec5', date: ago(12), mukhi: 5, qty: 3, shipment: 'packed' },
    { cust: 'cust_10', rec: 'u_rec1', date: ago(4), mukhi: 6, qty: 2, shipment: 'none' },
  ] as const
  let webOffset = 0
  for (const o of WEBSITE_ORDERS) {
    const candidates = mumSellable.filter((b) => b.mukhi === o.mukhi).slice(webOffset, webOffset + o.qty)
    if (candidates.length === 0) continue
    webOffset += o.qty
    const sid = saleId()
    const lines = candidates.map((b, i) => ({ id: `${sid}_l${i}`, refKind: 'bead' as const, refId: b.id, title: `${b.mukhi} Mukhi Rudraksha — ${b.sizeTier}`, mukhi: b.mukhi, qty: 1, unitPrice: b.price, discount: 0, lineTotal: b.price }))
    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0)
    const shipmentEvents: Array<{ status: string; at: Date; byUserId: string; provider?: string; trackingNumber?: string; notifications: never[] }> = []
    if (o.shipment === 'packed' || o.shipment === 'shipped' || o.shipment === 'delivered') {
      shipmentEvents.push({ status: 'packed', at: new Date(o.date.getTime() + 86400000), byUserId: 'u_wh', notifications: [] })
    }
    if (o.shipment === 'shipped' || o.shipment === 'delivered') {
      shipmentEvents.push({ status: 'shipped', at: new Date(o.date.getTime() + 2 * 86400000), byUserId: 'u_wh', provider: 'Bluedart', trackingNumber: `BD${Math.floor(Math.random() * 9000000) + 1000000}`, notifications: [] })
    }
    if (o.shipment === 'delivered') {
      shipmentEvents.push({ status: 'delivered', at: new Date(o.date.getTime() + 4 * 86400000), byUserId: 'u_wh', notifications: [] })
    }
    await Sale.create({
      _id: sid, billNo: billNo('WEB', nextWebBill), kind: 'invoice', channel: 'website',
      customerId: o.cust, customerSnapshot: snap(o.cust),
      recommenderUserId: o.rec, accountantUserId: 'u_acc1',
      websiteOrderId: `ORD-WEB-${String(Math.floor(Math.random() * 100000)).padStart(5, '0')}`,
      logisticsProvider: shipmentEvents.find((e) => e.status === 'shipped')?.provider,
      trackingNumber: shipmentEvents.find((e) => e.status === 'shipped')?.trackingNumber,
      lines, subtotal, discountTotal: 0, grandTotal: subtotal, paidTotal: subtotal, dueTotal: 0,
      status: 'finalized', shipmentEvents,
      payments: [{ id: `${sid}_p1`, saleId: sid, mode: 'razorpay', gatewayRef: `pay_${Math.random().toString(36).slice(2, 12)}`, amount: subtotal, status: 'cleared', receivedAt: o.date }],
      editLog: [], notifications: [],
      createdAt: o.date, finalizedAt: o.date,
    })
    for (const b of candidates) await Bead.updateOne({ _id: b.id }, { $set: { state: 'sold', soldSaleId: sid } })
  }

  // ─── 13. Pune Expo lifecycle (active) ───────────────────────────────────
  // Dispatch 1: already accepted, 12 days ago — gives the expo on-site stock + sales
  const puneAcceptedBeads = allBeads.filter((b) => b.locationId === 'loc_mum').slice(WALK_INS.length + 10, WALK_INS.length + 25)
  if (puneAcceptedBeads.length > 0) {
    await Dispatch.create({
      _id: 'dsp_pune1', code: 'DSP-2026-P01',
      fromLocationId: 'loc_mum', toLocationId: puneLoc, toExhibitionId: 'exh_pune',
      status: 'accepted', dispatchedByUserId: 'u_wh', dispatchedAt: ago(13),
      acceptedByUserId: 'u_rec1', acceptedAt: ago(12),
      items: puneAcceptedBeads.map((b) => ({ kind: 'bead', id: b.id, accepted: true })),
      createdAt: ago(13), updatedAt: ago(12),
    })
    for (const b of puneAcceptedBeads) {
      await Bead.updateOne({ _id: b.id }, { $set: { locationId: puneLoc } })
      await Movement.create({ _id: next('mov'), entityKind: 'bead', entityId: b.id, type: 'accept', toLocationId: puneLoc, byUserId: 'u_rec1', createdAt: ago(12) })
    }
  }

  // LIVE DEMO HOOK #2 — pending dispatch from Mumbai to Pune (presenter accepts on stage)
  const pendingPuneBeads = allBeads.filter((b) => b.locationId === 'loc_mum').slice(WALK_INS.length + 25, WALK_INS.length + 30)
  if (pendingPuneBeads.length > 0) {
    await Dispatch.create({
      _id: 'dsp_pune2', code: 'DSP-2026-P02',
      fromLocationId: 'loc_mum', toLocationId: puneLoc, toExhibitionId: 'exh_pune',
      status: 'dispatched', dispatchedByUserId: 'u_wh', dispatchedAt: ago(1),
      items: pendingPuneBeads.map((b) => ({ kind: 'bead', id: b.id })),
      createdAt: ago(1), updatedAt: ago(1),
    })
    for (const b of pendingPuneBeads) await Bead.updateOne({ _id: b.id }, { $set: { state: 'reserved' } })
  }

  // Pune sales (4 finalized, 1 with pending feedback hook)
  const puneSoldBeads = puneAcceptedBeads.slice(0, 8)
  const PUNE_SALES_DATA = [
    { cust: 'cust_9', recs: 'u_rec1', beadCount: 1, daysAgo: 10 },
    { cust: 'cust_11', recs: 'u_rec2', beadCount: 2, daysAgo: 8 },
    { cust: 'cust_12', recs: 'u_rec1', beadCount: 1, daysAgo: 6 },
    { cust: 'cust_13', recs: 'u_rec3', beadCount: 1, daysAgo: 3 },
  ]
  let puneOffset = 0
  const puneSaleIds: string[] = []
  for (const p of PUNE_SALES_DATA) {
    const beads = puneSoldBeads.slice(puneOffset, puneOffset + p.beadCount)
    if (beads.length === 0) continue
    puneOffset += p.beadCount
    const sid = saleId()
    puneSaleIds.push(sid)
    const lines = beads.map((b, i) => ({ id: `${sid}_l${i}`, refKind: 'bead' as const, refId: b.id, title: `${b.mukhi} Mukhi Rudraksha — ${b.sizeTier}`, mukhi: b.mukhi, qty: 1, unitPrice: b.price, discount: 0, lineTotal: b.price }))
    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0)
    const date = ago(p.daysAgo)
    await Sale.create({
      _id: sid, billNo: billNo('PUNE', nextPuneBill), kind: 'invoice', channel: 'exhibition', exhibitionId: 'exh_pune',
      customerId: p.cust, customerSnapshot: snap(p.cust),
      recommenderUserId: p.recs, accountantUserId: 'u_acc1',
      lines, subtotal, discountTotal: 0, grandTotal: subtotal, paidTotal: subtotal, dueTotal: 0,
      status: 'finalized',
      payments: [{ id: `${sid}_p1`, saleId: sid, mode: 'upi', amount: subtotal, status: 'cleared', receivedAt: date }],
      editLog: [], notifications: [],
      createdAt: date, finalizedAt: date,
    })
    for (const b of beads) await Bead.updateOne({ _id: b.id }, { $set: { state: 'sold', soldSaleId: sid } })
  }

  // Pune expenses (5)
  for (const e of [
    { category: 'online_marketing', amount: 12000, comment: 'Meta + Google Pune campaign' },
    { category: 'offline_marketing', amount: 6500, comment: 'Sakal newspaper insert' },
    { category: 'pandit_dakshina', amount: 5100, comment: 'Opening puja' },
    { category: 'decoration', amount: 4200, comment: 'Marigold + diyas' },
    { category: 'hotel_stay', amount: 8800, comment: 'Lemon Tree Pune x 4 nights' },
  ]) {
    await ExhibitionExpense.create({ _id: next('exp'), exhibitionId: 'exh_pune', category: e.category, amount: e.amount, comment: e.comment, enteredByUserId: 'u_acc1', createdAt: ago(8 + Math.floor(Math.random() * 5)) })
  }

  // LIVE DEMO HOOK #4 — Open discrepancy at Pune (broken bead, awaiting founder approval)
  const broken = puneAcceptedBeads.find((b) => !puneSoldBeads.includes(b))
  if (broken) {
    await Bead.updateOne({ _id: broken.id }, { $set: { state: 'broken' } })
    await Discrepancy.create({
      _id: 'disc_pune_demo', beadId: broken.id, type: 'broken',
      locationId: puneLoc, exhibitionId: 'exh_pune',
      reportedByUserId: 'u_rec1', reportedAt: ago(2), status: 'open',
      reason: 'Cracked during pre-sale display handover', writeOffValue: broken.price,
      imageUrls: ['data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22150%22><rect width=%22200%22 height=%22150%22 fill=%22%23f3f4f6%22/><text x=%2250%22 y=%2275%22 fill=%22%23dc2626%22>Broken bead</text></svg>'],
      createdAt: ago(2), updatedAt: ago(2),
    })
    await AuditLog.create({ _id: next('aud'), actorUserId: 'u_rec1', action: 'discrepancy.report', entityKind: 'discrepancy', entityId: 'disc_pune_demo', meta: { type: 'broken' }, createdAt: ago(2) })
  }

  // ─── 14. Delhi store sales (3 walk-ins) ─────────────────────────────────
  // First move a few beads to Delhi via accepted dispatch
  const delhiBeads = allBeads.filter((b) => b.locationId === 'loc_mum' && !puneAcceptedBeads.includes(b) && !pendingPuneBeads.includes(b)).slice(60, 70)
  if (delhiBeads.length > 0) {
    await Dispatch.create({
      _id: 'dsp_del1', code: 'DSP-2026-D01',
      fromLocationId: 'loc_mum', toLocationId: 'loc_del',
      status: 'accepted', dispatchedByUserId: 'u_wh', dispatchedAt: ago(70),
      acceptedByUserId: 'u_rec3', acceptedAt: ago(69),
      items: delhiBeads.map((b) => ({ kind: 'bead', id: b.id, accepted: true })),
      createdAt: ago(70), updatedAt: ago(69),
    })
    for (const b of delhiBeads) await Bead.updateOne({ _id: b.id }, { $set: { locationId: 'loc_del' } })
  }
  const DEL_SALES = [
    { cust: 'cust_5', beadCount: 1, daysAgo: 65 },
    { cust: 'cust_10', beadCount: 2, daysAgo: 35 },
    { cust: 'cust_5', beadCount: 1, daysAgo: 18 },
  ]
  let delOffset = 0
  for (const d of DEL_SALES) {
    const beads = delhiBeads.slice(delOffset, delOffset + d.beadCount)
    if (beads.length === 0) continue
    delOffset += d.beadCount
    const sid = saleId()
    const lines = beads.map((b, i) => ({ id: `${sid}_l${i}`, refKind: 'bead' as const, refId: b.id, title: `${b.mukhi} Mukhi Rudraksha — ${b.sizeTier}`, mukhi: b.mukhi, qty: 1, unitPrice: b.price, discount: 0, lineTotal: b.price }))
    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0)
    const date = ago(d.daysAgo)
    await Sale.create({
      _id: sid, billNo: billNo('DEL', nextDelBill), kind: 'invoice', channel: 'walk_in',
      customerId: d.cust, customerSnapshot: snap(d.cust),
      recommenderUserId: 'u_rec3', accountantUserId: 'u_acc1',
      lines, subtotal, discountTotal: 0, grandTotal: subtotal, paidTotal: subtotal, dueTotal: 0,
      status: 'finalized',
      payments: [{ id: `${sid}_p1`, saleId: sid, mode: 'card', amount: subtotal, status: 'cleared', receivedAt: date }],
      editLog: [], notifications: [],
      createdAt: date, finalizedAt: date,
    })
    for (const b of beads) await Bead.updateOne({ _id: b.id }, { $set: { state: 'sold', soldSaleId: sid } })
  }

  // ─── 15. Feedback rows ──────────────────────────────────────────────────
  // Some Shivratri feedback closed, Pune feedback at various stages incl. live hook.
  const allSales = await Sale.find({}).sort({ createdAt: -1 }).lean()
  let fbCreated = 0
  for (const s of allSales.slice(0, 20)) {
    const ageDays = (Date.now() - new Date(s.createdAt).getTime()) / 86400000
    if (ageDays < 5) continue // too early for feedback
    const dueDate = new Date(new Date(s.createdAt).getTime() + 45 * 86400000)
    const token = feedbackToken()
    let status: string = 'pending'
    let submittedAt: Date | undefined
    let rating: number | undefined
    let comment: string | undefined
    let sentiment: string | undefined
    let responseNote: string | undefined
    let respondedAt: Date | undefined
    let respondedByUserId: string | undefined
    let resolution: string | undefined
    let sentRequests: Array<{ channel: string; recipient: string; sentAt: Date; byUserId: string }> = []

    if (ageDays > 55 && fbCreated < 4) {
      // Old: closed positive
      sentRequests = [{ channel: 'whatsapp', recipient: s.customerSnapshot?.phone?.replace(/\D/g, '') ?? '919999999999', sentAt: dueDate, byUserId: 'u_acc1' }]
      submittedAt = new Date(dueDate.getTime() + 86400000)
      rating = 5
      comment = 'Beautiful bead, has brought peace.'
      sentiment = 'positive'
      status = 'closed'
      respondedByUserId = (s.recommenderUserId ?? 'u_rec1') as string
      respondedAt = new Date(submittedAt.getTime() + 3600000)
      responseNote = 'Thank you for trusting Rudralife.'
      resolution = 'Customer happy, no follow-up needed.'
    } else if (ageDays > 50 && fbCreated < 6) {
      // Closed negative — responded
      sentRequests = [{ channel: 'whatsapp', recipient: s.customerSnapshot?.phone?.replace(/\D/g, '') ?? '919999999999', sentAt: dueDate, byUserId: 'u_acc1' }]
      submittedAt = new Date(dueDate.getTime() + 3 * 86400000)
      rating = 2
      comment = 'Bead appears smaller than expected.'
      sentiment = 'negative'
      status = 'closed'
      respondedByUserId = 'u_rec1'
      respondedAt = new Date(submittedAt.getTime() + 7200000)
      responseNote = 'Offered free exchange; customer accepted alternative.'
      resolution = 'Exchanged, customer satisfied.'
    } else if (ageDays > 30 && fbCreated < 8) {
      // Submitted — awaiting reply
      sentRequests = [{ channel: 'email', recipient: s.customerSnapshot?.email ?? 'customer@example.com', sentAt: dueDate, byUserId: 'u_acc1' }]
      submittedAt = new Date(dueDate.getTime() + 86400000)
      rating = 4
      comment = 'Good experience overall.'
      sentiment = 'positive'
      status = 'positive'
    } else if (ageDays > 25 && fbCreated < 10) {
      // Sent but not submitted
      sentRequests = [{ channel: 'whatsapp', recipient: s.customerSnapshot?.phone?.replace(/\D/g, '') ?? '919999999999', sentAt: dueDate, byUserId: 'u_acc1' }]
      status = 'sent'
    } else if (ageDays > 12 && fbCreated < 12) {
      // LIVE DEMO HOOK #5 — pending, presenter sends WhatsApp on stage
      status = 'pending'
    } else {
      continue
    }

    const recId = (s.recommenderUserId ?? 'u_rec1') as string
    await Feedback.create({
      _id: next('fb'), saleId: s._id, customerId: s.customerId, token,
      dueDate, status,
      sentRequests, submittedAt, rating, comment, sentiment,
      respondedByUserId, respondedAt, responseNote, resolution,
      routedToUserId: recId, routedKind: 'recommender',
      createdAt: new Date(s.createdAt), updatedAt: respondedAt ?? submittedAt ?? new Date(s.createdAt),
    })
    fbCreated++
  }

  // ─── 16. Final touches ──────────────────────────────────────────────────
  // Bead Passport: ensure aged-stock beads have their Lot timestamps backdated too
  for (const b of agedBeads) {
    await Lot.updateOne({ _id: b.lotId }, { $set: { createdAt: ago(225) } })
  }

  // Confirm everything written
  const counts = {
    users: await User.countDocuments(),
    vendors: await Vendor.countDocuments(),
    customers: await Customer.countDocuments(),
    batches: await PurchaseBatch.countDocuments(),
    lots: await Lot.countDocuments(),
    inspectionRequests: await InspectionRequest.countDocuments(),
    labBatches: await LabBatch.countDocuments(),
    beads: await Bead.countDocuments(),
    certificates: await Certificate.countDocuments(),
    sales: await Sale.countDocuments(),
    exhibitions: await Exhibition.countDocuments(),
    expenses: await ExhibitionExpense.countDocuments(),
    dispatches: await Dispatch.countDocuments(),
    discrepancies: await Discrepancy.countDocuments(),
    feedback: await Feedback.countDocuments(),
    audit: await AuditLog.countDocuments(),
    movements: await Movement.countDocuments(),
  }
  console.log('[seed:demo] Done. Final counts:', counts)
  console.log('\n[seed:demo] LIVE DEMO HOOKS for presenter:')
  console.log('  1. /inspection — uninspected request awaiting Deepak')
  console.log('  2. /exhibitions/exh_pune/dispatches — DSP-2026-P02 awaiting Yash (PIN 4321)')
  console.log('  3. /bills (Arjun BILL-MUM-0001) — pending cheque ready to clear')
  console.log('  4. /reconciliation — open Pune broken bead awaiting founder approval')
  console.log('  5. /feedback — pending 45-day request ready to send via WhatsApp')

  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
