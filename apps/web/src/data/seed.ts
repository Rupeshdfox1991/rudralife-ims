import type {
  Database, User, Vendor, Location, PurchaseBatch, Lot, Bead, Certificate, SKU,
  Combination, Exhibition, Dispatch, Customer, Sale, Payment, Feedback, Discrepancy,
  Movement, BeadState, SizeTier, TestingRequest, InspectionRequest, SizeGrade, LabBatch, AuditLog,
} from '@/lib/types'
import { buildBeadBarcode, buildProductBarcode, productPrefix } from '@/lib/barcode'
import { addDays } from '@/lib/format'

// Deterministic demo dataset covering the entire Rudraksha lifecycle so every
// module has meaningful data on first load.

function ago(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return d.toISOString()
}
const NOW = new Date().toISOString()

export function seedDatabase(): Database {
  const users: User[] = [
    { id: 'u_founder', name: 'Dr. Tanay Seetha', email: 'founder@rudralife.com', phone: '+91 98200 11111', role: 'founder', additionalRoles: ['recommender'], active: true, secretCode: '0000', avatarColor: '#c25716', createdAt: ago(400) },
    { id: 'u_admin', name: 'Priya Nair', email: 'admin@rudralife.com', role: 'admin', active: true, avatarColor: '#4c5a74', createdAt: ago(380) },
    { id: 'u_wh', name: 'Vikram Rao', email: 'warehouse@rudralife.com', phone: '+91 98201 22222', role: 'warehouse_manager', active: true, avatarColor: '#0f766e', createdAt: ago(360) },
    { id: 'u_store', name: 'Sunita Patil', email: 'store@rudralife.com', role: 'store_team', active: true, avatarColor: '#2563eb', createdAt: ago(350) },
    { id: 'u_insp1', name: 'Deepak Joshi', email: 'inspect1@rudralife.com', role: 'inspection_team', active: true, avatarColor: '#0d9488', createdAt: ago(345) },
    { id: 'u_insp2', name: 'Anjali Desai', email: 'inspect2@rudralife.com', role: 'inspection_team', active: true, avatarColor: '#ca8a04', createdAt: ago(344) },
    { id: 'u_lab', name: 'Dr. Kavita Iyer', email: 'lab@rudralife.com', role: 'lab_team', active: true, avatarColor: '#7c3aed', createdAt: ago(340) },
    { id: 'u_lab2', name: 'Rahul Menon', email: 'lab2@rudralife.com', role: 'lab_team', active: true, avatarColor: '#6d28d9', createdAt: ago(335) },
    { id: 'u_lab3', name: 'Sneha Rao', email: 'lab3@rudralife.com', role: 'lab_team', active: true, avatarColor: '#9333ea', createdAt: ago(334) },
    { id: 'u_rec1', name: 'Yash Seetha', email: 'yash@rudralife.com', phone: '+91 98202 33333', role: 'recommender', active: true, secretCode: '4321', exhibitionIds: ['exh1'], avatarColor: '#d96f1e', createdAt: ago(300) },
    { id: 'u_rec2', name: 'Saumil Seetha', email: 'saumil@rudralife.com', role: 'recommender', active: true, secretCode: '8765', avatarColor: '#db2777', createdAt: ago(290) },
    { id: 'u_rec3', name: 'Hemlata Sojitra', email: 'hemlata@rudralife.com', phone: '+91 98115 44444', role: 'recommender', active: true, secretCode: '7777', avatarColor: '#0ea5e9', createdAt: ago(285) },
    { id: 'u_rec4', name: 'Dhruv Prakash Sinha', email: 'dhruv@rudralife.com', phone: '+91 98115 55555', role: 'recommender', active: true, secretCode: '5544', avatarColor: '#16a34a', createdAt: ago(280) },
    { id: 'u_rec5', name: 'Shruti Sharma', email: 'shruti@rudralife.com', role: 'recommender', active: true, secretCode: '6622', avatarColor: '#f43f5e', createdAt: ago(275) },
    { id: 'u_rec6', name: 'Madhulika Namboodiri', email: 'madhulika@rudralife.com', role: 'recommender', active: true, secretCode: '3311', avatarColor: '#8b5cf6', createdAt: ago(270) },
    { id: 'u_rec7', name: 'Shilpa Aggarwal', email: 'shilpa@rudralife.com', role: 'recommender', active: true, secretCode: '9988', avatarColor: '#0284c7', createdAt: ago(265) },
    { id: 'u_acc1', name: 'Sanjay Gupta', email: 'accounts@rudralife.com', role: 'accountant', active: true, exhibitionIds: ['exh1'], avatarColor: '#059669', createdAt: ago(280) },
    { id: 'u_maker', name: 'Lata Shinde', email: 'maker@rudralife.com', role: 'mala_maker', active: true, avatarColor: '#9333ea', createdAt: ago(270) },
    { id: 'u_support', name: 'Anil Verma', email: 'support@rudralife.com', role: 'support', active: true, avatarColor: '#0891b2', createdAt: ago(260) },
  ]

  // Legacy local-first vendor seed — only fills the browser's in-memory db
  // BEFORE the post-login refreshMasters() pulls live MongoDB data. Kept in
  // sync with the API seed so the brief pre-refresh paint doesn't show the
  // original Himalayan / Java / Haridwar names.
  const vendors: Vendor[] = [
    { id: 'ven_1', code: 'VND-001', name: 'Sachin Sources',      contactPerson: 'Sachin P',        phone: '+977 999999999',  email: 'sachinl@abc.com', address: 'Kathmandu, Nepal',          gstin: '27ASAPP9081G1ZG', rating: 5, notes: 'Premium source, 12-year relationship. Best for 5-7 Mukhi.', createdAt: ago(390) },
    { id: 'ven_2', code: 'VND-002', name: 'Nepal Origin',        contactPerson: 'Asha Tamang',     phone: '+977 8898002303', email: 'amar@abc.com',    address: 'Pokhara, Nepal',            gstin: '27ASAPP9081G1ZG', rating: 4, notes: 'Specialises in rare 14M+ Mukhi.',                              createdAt: ago(380) },
    { id: 'ven_3', code: 'VND-003', name: 'Sahyadri Farm House', contactPerson: 'Mayur Khairnar',  phone: '+91 8657433009',  email: 'mayur@abc.com',   address: 'Nashik, Maharashtra',       gstin: '27ABCDE1234F1Z5', rating: 4, notes: 'Domestic alternative for 5-6 Mukhi.',                          createdAt: ago(370) },
  ]

  const locations: Location[] = [
    { id: 'loc_t', code: 'T', name: 'Store T — Founder Vault', type: 'founder_store', city: 'Mumbai', custodianUserId: 'u_founder', isHighValueVault: true, active: true, createdAt: ago(400) },
    { id: 'loc_s', code: 'S', name: 'Store S — Central Warehouse', type: 'warehouse', city: 'Mumbai', custodianUserId: 'u_wh', active: true, createdAt: ago(400) },
    { id: 'loc_mum', code: 'MUM', name: 'Mumbai Retail Store', type: 'retail_store', city: 'Mumbai', custodianUserId: 'u_store', malaMakerUserIds: ['u_maker'], active: true, createdAt: ago(400) },
    {
      id: 'loc_del', code: 'DEL', name: 'Delhi Retail Store', type: 'retail_store', city: 'Delhi', active: true,
      custodianUserId: 'u_rec3',
      recommenderUserIds: ['u_rec3'],
      accountantUserIds: ['u_acc1'],
      recommenderCodes: [{ userId: 'u_rec3', code: '7777' }],
      createdAt: ago(400),
    },
    { id: 'loc_insp', code: 'INSP', name: 'Visual Inspection Bay', type: 'inspection', city: 'Mumbai', active: true, createdAt: ago(400) },
    { id: 'loc_lab', code: 'RRTL', name: 'RRTL Certification Lab', type: 'lab', city: 'Mumbai', custodianUserId: 'u_lab', active: true, createdAt: ago(400) },
    { id: 'loc_exh1', code: 'EXH1', name: 'Pune Spiritual Expo — Store', type: 'exhibition', city: 'Pune', exhibitionId: 'exh1', custodianUserId: 'u_rec1', active: true, createdAt: ago(20) },
  ]

  const batches: PurchaseBatch[] = [
    { id: 'batch_1', batchCode: 'INW-2026-0001', vendorId: 'ven_1', receivedByUserId: 'u_store', locationId: 'loc_s', receivedAt: ago(120), totalValue: 39000, currency: 'INR', notes: 'Mixed Mukhi lot, monsoon shipment.', createdAt: ago(120) },
    { id: 'batch_2', batchCode: 'INW-2026-0002', vendorId: 'ven_1', receivedByUserId: 'u_wh', locationId: 'loc_s', receivedAt: ago(60), totalValue: 4300000, currency: 'INR', notes: 'Rare high-Mukhi consignment — founder review.', createdAt: ago(60) },
    { id: 'batch_3', batchCode: 'INW-2026-0003', vendorId: 'ven_2', receivedByUserId: 'u_store', locationId: 'loc_s', receivedAt: ago(15), totalValue: 7300, currency: 'INR', notes: 'Indonesian small beads for malas.', createdAt: ago(15) },
  ]

  const lots: Lot[] = [
    // 5 Mukhi: bought 200 → 180 accepted (12 certified, 168 still at lab), 20 rejected at visual inspection.
    { id: 'lot_5m', lotCode: 'LOT-2026-0001', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, quantity: 168, initialQuantity: 180, purchasePrice: 7560, state: 'partially_certified', locationId: 'loc_lab', custodianUserId: 'u_lab', testPriority: 'high', sentFromLocationId: 'loc_s', testRequestId: 'req_2', preLabState: 'visually_inspected', labBatchId: 'lb_2', createdAt: ago(120) },
    { id: 'lot_5m_rej', lotCode: 'LOT-2026-0001-A', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 5, quantity: 20, initialQuantity: 20, purchasePrice: 840, state: 'rejected', locationId: 'loc_s', sourceLotId: 'lot_5m', createdAt: ago(119) },
    // 6 Mukhi: bought 80, all accepted, 4 certified → 76 still at lab.
    { id: 'lot_6m', lotCode: 'LOT-2026-0002', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 6, quantity: 76, initialQuantity: 80, purchasePrice: 6400, state: 'partially_certified', locationId: 'loc_lab', custodianUserId: 'u_lab', testPriority: 'high', sentFromLocationId: 'loc_s', testRequestId: 'req_2', preLabState: 'visually_inspected', labBatchId: 'lb_2', createdAt: ago(120) },
    // 7 Mukhi: 60 accepted at visual inspection, awaiting dispatch to RRTL (still at Store S).
    { id: 'lot_7m', lotCode: 'LOT-2026-0003', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 7, quantity: 60, initialQuantity: 60, purchasePrice: 7200, state: 'visually_inspected', locationId: 'loc_s', custodianUserId: 'u_wh', createdAt: ago(118) },
    { id: 'lot_2m', lotCode: 'LOT-2026-0004', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 2, quantity: 40, initialQuantity: 40, purchasePrice: 8000, state: 'uninspected', locationId: 'loc_s', createdAt: ago(118) },
    // 11 Mukhi: bought 10, all rejected at visual inspection.
    { id: 'lot_11m', lotCode: 'LOT-2026-0005', batchId: 'batch_1', vendorId: 'ven_1', mukhi: 11, quantity: 10, initialQuantity: 10, purchasePrice: 9000, state: 'rejected', locationId: 'loc_s', createdAt: ago(118) },
    // 1 Mukhi: bought 5, all accepted, 1 certified → 4 still at lab.
    { id: 'lot_1m', lotCode: 'LOT-2026-0006', batchId: 'batch_2', vendorId: 'ven_1', mukhi: 1, quantity: 4, initialQuantity: 5, purchasePrice: 1000000, state: 'partially_certified', locationId: 'loc_lab', custodianUserId: 'u_lab', testPriority: 'medium', sentFromLocationId: 'loc_t', testRequestId: 'req_1', preLabState: 'uninspected', labBatchId: 'lb_1', createdAt: ago(60) },
    // 14 Mukhi: bought 3, all accepted, 1 certified → 2 still at lab (founder vault custody).
    { id: 'lot_14m', lotCode: 'LOT-2026-0007', batchId: 'batch_2', vendorId: 'ven_1', mukhi: 14, quantity: 2, initialQuantity: 3, purchasePrice: 2700000, state: 'partially_certified', locationId: 'loc_t', custodianUserId: 'u_founder', createdAt: ago(60) },
    // Untested high-Mukhi stock held in the founder vault — available for a direct RRTL testing request.
    { id: 'lot_16m', lotCode: 'LOT-2026-0011', batchId: 'batch_2', vendorId: 'ven_1', mukhi: 16, quantity: 6, initialQuantity: 6, purchasePrice: 600000, state: 'uninspected', locationId: 'loc_t', custodianUserId: 'u_founder', createdAt: ago(40) },
    { id: 'lot_3m', lotCode: 'LOT-2026-0008', batchId: 'batch_3', vendorId: 'ven_2', mukhi: 3, quantity: 80, initialQuantity: 80, purchasePrice: 3200, state: 'uninspected', locationId: 'loc_s', createdAt: ago(15) },
    // 40 of the 3 Mukhi sent from Store S to the Visual Inspection Bay (awaiting inspection).
    { id: 'lot_3m_insp', lotCode: 'LOT-2026-0008-A', batchId: 'batch_3', vendorId: 'ven_2', mukhi: 3, quantity: 40, initialQuantity: 40, purchasePrice: 1600, state: 'uninspected', locationId: 'loc_insp', sourceLotId: 'lot_3m', inspectionRequestId: 'insp_req_1', createdAt: ago(7) },
    // Recent purchase received but not yet assigned to a store (Unassigned bucket).
    { id: 'lot_4m_un', lotCode: 'LOT-2026-0010', batchId: 'batch_3', vendorId: 'ven_2', mukhi: 4, quantity: 50, initialQuantity: 50, purchasePrice: 2500, state: 'uninspected', locationId: '', createdAt: ago(8) },
  ]

  const skus: SKU[] = [
    { id: 'sku_5m_reg', sku: 'RUD-5M-REG', title: '5 Mukhi Rudraksha — Regular', description: 'Certified 5 Mukhi (Panchmukhi) — peace & health.', category: 'single', mukhi: 5, sizeTier: 'Regular', basePrice: 550, currency: 'INR', active: true, createdAt: ago(110) },
    { id: 'sku_5m_xl', sku: 'RUD-5M-XL', title: '5 Mukhi Rudraksha — XL', description: 'Premium large 5 Mukhi bead.', category: 'single', mukhi: 5, sizeTier: 'XL', basePrice: 1500, currency: 'INR', active: true, createdAt: ago(110) },
    { id: 'sku_6m_reg', sku: 'RUD-6M-REG', title: '6 Mukhi Rudraksha — Regular', description: 'Certified 6 Mukhi — focus & willpower.', category: 'single', mukhi: 6, sizeTier: 'Regular', basePrice: 900, currency: 'INR', active: true, createdAt: ago(110) },
    { id: 'sku_1m', sku: 'RUD-1M-SXL', title: '1 Mukhi Rudraksha — Super XL', description: 'Rare round 1 Mukhi — the king of Rudraksha.', category: 'single', mukhi: 1, sizeTier: 'Super XL', basePrice: 285000, individuallyPriced: true, currency: 'INR', active: true, createdAt: ago(55) },
    { id: 'sku_14m', sku: 'RUD-14M-XL', title: '14 Mukhi Rudraksha — XL', description: 'Deva Mani — extremely rare, founder-custody.', category: 'single', mukhi: 14, sizeTier: 'XL', basePrice: 1250000, individuallyPriced: true, currency: 'INR', active: true, createdAt: ago(55) },
    { id: 'sku_combo_wealth', sku: 'RUD-CMB-WEALTH', title: 'Wealth & Protection Combination', description: '5+6+7 Mukhi spiritual combination mala.', category: 'combination', basePrice: 4200, currency: 'INR', active: true, createdAt: ago(80) },
    { id: 'sku_3m_reg', sku: 'RUD-3M-REG', title: '3 Mukhi Rudraksha — Regular', description: 'Certified 3 Mukhi — confidence & vitality.', category: 'single', mukhi: 3, sizeTier: 'Regular', basePrice: 450, currency: 'INR', active: true, createdAt: ago(15) },
    { id: 'sku_4m_reg', sku: 'RUD-4M-REG', title: '4 Mukhi Rudraksha — Regular', description: 'Certified 4 Mukhi — knowledge & focus.', category: 'single', mukhi: 4, sizeTier: 'Regular', basePrice: 500, currency: 'INR', active: true, createdAt: ago(8) },
    // Standalone products (Bandhs) — built from individual certified beads at RRTL or the store.
    { id: 'sku_saraswati', sku: 'RUD-BANDH-SARASWATI', title: 'Saraswati Bandh', description: '2× 4 Mukhi + 1× 6 Mukhi — knowledge & wisdom.', category: 'bandh', basePrice: 1350, currency: 'INR', active: true, createdAt: ago(80) },
    { id: 'sku_swasthya', sku: 'RUD-BANDH-SWASTHYA', title: 'Swasthya Bandh', description: '2× 3 Mukhi + 3× 5 Mukhi — health & wellbeing.', category: 'bandh', basePrice: 4050, currency: 'INR', active: true, createdAt: ago(80) },
  ]

  // ---- Mint certified beads -------------------------------------------------
  const beads: Bead[] = []
  const certificates: Certificate[] = []
  // Immutable audit entries for the historical RRTL certifications (so the Audit
  // log's date-range testing pull has sample data, mirroring repo.certifyBeads).
  const auditSeed: AuditLog[] = []
  let seq5 = 0
  let seq6 = 0

  function mintBead(opts: {
    id: string; mukhi: number; lotId: string; batchId: string; locCode: string; locId: string;
    state: BeadState; size: SizeTier; cost: number; price?: number; skuId?: string;
    highValue?: boolean; certified?: boolean; createdDaysAgo: number; custodian?: string;
    soldSaleId?: string; combinationId?: string;
  }) {
    const seqMap: Record<number, () => number> = {
      5: () => ++seq5,
      6: () => ++seq6,
    }
    const n = (seqMap[opts.mukhi]?.() ?? beads.filter((b) => b.mukhi === opts.mukhi).length + 1)
    const GRADE_CODE: Record<string, string> = { Small: 'S', Regular: 'R', Large: 'L', XL: 'XLC', 'Super XL': 'SXLC' }
    const barcode = buildBeadBarcode(opts.mukhi, GRADE_CODE[opts.size] ?? opts.size, n, new Date(ago(opts.createdDaysAgo)))
    const certId = opts.certified ? `cert_${opts.id}` : undefined
    if (opts.certified) {
      certificates.push({
        id: certId!, certNo: `RRTL-2026-${String(certificates.length + 1).padStart(5, '0')}`,
        beadId: opts.id, issuedByUserId: 'u_lab', issuedAt: ago(opts.createdDaysAgo), testedAt: ago(opts.createdDaysAgo),
        params: {
          weightGrams: +(2 + Math.random() * 6).toFixed(2),
          diameterMm: +(14 + Math.random() * 12).toFixed(1),
          origin: 'Nepal', faces: opts.mukhi, authenticity: 'genuine',
          xrayObservations: 'Natural internal compartments consistent with stated Mukhi count.',
          remarks: 'Authentic, untreated.',
        },
        realImageUrls: [], xrayImageUrls: [],
      })
      auditSeed.push({
        id: `aud_cert_${opts.id}`, actorUserId: 'u_lab', action: 'lot.certify',
        entityKind: 'lot', entityId: opts.lotId, meta: { count: 1 }, createdAt: ago(opts.createdDaysAgo),
      })
    }
    beads.push({
      id: opts.id, barcode, lotId: opts.lotId, batchId: opts.batchId, vendorId: 'ven_1',
      mukhi: opts.mukhi, sizeTier: opts.size, state: opts.state, locationId: opts.locId,
      custodianUserId: opts.custodian, skuId: opts.skuId, certificateId: certId,
      costValue: opts.cost, price: opts.price, highValue: !!opts.highValue,
      combinationId: opts.combinationId,
      soldSaleId: opts.soldSaleId,
      createdAt: ago(opts.createdDaysAgo), updatedAt: ago(Math.max(0, opts.createdDaysAgo - 5)),
    })
  }

  // 5 Mukhi — bulk certified, spread across states/locations
  for (let i = 0; i < 12; i++) {
    const size: SizeTier = i % 4 === 0 ? 'XL' : 'Regular'
    let state: BeadState = 'sellable'
    let locId = 'loc_mum'
    let locCode = 'MUM'
    let soldSaleId: string | undefined
    if (i === 2) { state = 'missing'; locId = 'loc_exh1'; locCode = 'EXH1' } // bead_5_3 — reported missing at Pune (disc_1); state must match the discrepancy
    else if (i < 3) { state = 'sellable'; locId = 'loc_exh1'; locCode = 'EXH1' }
    else if (i === 3) { state = 'sold'; locId = 'loc_exh1'; locCode = 'EXH1'; soldSaleId = 'sale_1' }
    else if (i === 4) { state = 'reserved' }
    mintBead({
      id: `bead_5_${i + 1}`, mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode, locId,
      state, size, cost: 50, price: size === 'XL' ? 1500 : 550, skuId: size === 'XL' ? 'sku_5m_xl' : 'sku_5m_reg',
      certified: true, createdDaysAgo: 90 - i, soldSaleId,
    })
  }
  // 6 Mukhi — a few sellable + one in a combination
  for (let i = 0; i < 4; i++) {
    mintBead({
      id: `bead_6_${i + 1}`, mukhi: 6, lotId: 'lot_6m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum',
      state: i === 0 || i === 1 ? 'recombined' : 'sellable', size: 'Regular', cost: 80, price: 900, skuId: 'sku_6m_reg',
      certified: true, createdDaysAgo: 85 - i, combinationId: i === 0 ? 'cmb_1' : i === 1 ? 'cmb_saraswati' : undefined,
    })
  }
  // Website demo bead — sold via the seeded BILL-WEB-0001 below so the website
  // shipment lifecycle (packed → shipped → delivered) demos non-empty on a fresh
  // boot. Bead is `state: 'sold'` + `soldSaleId: 'sale_web_demo'` to keep the
  // inventory / sales ledger consistent.
  mintBead({ id: 'bead_web_demo', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'sold', soldSaleId: 'sale_web_demo', size: 'XL', cost: 50, price: 1500, skuId: 'sku_5m_xl', certified: true, createdDaysAgo: 5 })
  // Aged stock — two long-shelf beads that demo the Bead Passport mode 2
  // "180+ days" bucket. Real-world equivalents: stock the founder forgets about
  // until the aged-stock dashboard surfaces them for repricing / conversion.
  mintBead({ id: 'bead_aged_1', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'sellable', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 220 })
  mintBead({ id: 'bead_aged_2', mukhi: 6, lotId: 'lot_6m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'sellable', size: 'Regular', cost: 80, price: 900, skuId: 'sku_6m_reg', certified: true, createdDaysAgo: 240 })
  // Delhi store opening — 2 beads en route from Mumbai. Reserved at Mumbai, awaiting
  // Vikas's scan-and-accept at the Delhi inward page (dsp_del1 below).
  mintBead({ id: 'bead_del_1', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'reserved', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 4 })
  mintBead({ id: 'bead_del_2', mukhi: 6, lotId: 'lot_6m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'reserved', size: 'Regular', cost: 80, price: 900, skuId: 'sku_6m_reg', certified: true, createdDaysAgo: 4 })
  // 1 Mukhi — rare, founder vault
  // bead_1_1 was sold to Arjun Singh via sale_2 (BILL-MUM-0007, ₹2,85,000 walk-in,
  // ₹1L cash + ₹1.85L cheque pending). Keep state + soldSaleId consistent with the sale.
  mintBead({ id: 'bead_1_1', mukhi: 1, lotId: 'lot_1m', batchId: 'batch_2', locCode: 'T', locId: 'loc_t', state: 'sold', soldSaleId: 'sale_2', size: 'Super XL', cost: 200000, price: 285000, skuId: 'sku_1m', highValue: true, certified: true, createdDaysAgo: 50, custodian: 'u_founder' })
  // 14 Mukhi — extremely rare, founder vault
  mintBead({ id: 'bead_14_1', mukhi: 14, lotId: 'lot_14m', batchId: 'batch_2', locCode: 'T', locId: 'loc_t', state: 'sellable', size: 'XL', cost: 900000, price: 1250000, skuId: 'sku_14m', highValue: true, certified: true, createdDaysAgo: 48, custodian: 'u_founder' })
  // 4 Mukhi — certified sellable (component stock for Bandhs). bead_4_1/2 consumed by the demo Saraswati Bandh below.
  for (let i = 0; i < 4; i++) {
    mintBead({
      id: `bead_4_${i + 1}`, mukhi: 4, lotId: 'lot_4m_un', batchId: 'batch_3', locCode: 'MUM', locId: 'loc_mum',
      state: i < 2 ? 'recombined' : 'sellable', size: 'Regular', cost: 50, price: 500, skuId: 'sku_4m_reg',
      certified: true, createdDaysAgo: 12 - i, combinationId: i < 2 ? 'cmb_saraswati' : undefined,
    })
  }
  // 3 Mukhi — certified sellable (component stock for Swasthya Bandh).
  for (let i = 0; i < 4; i++) {
    mintBead({
      id: `bead_3_${i + 1}`, mukhi: 3, lotId: 'lot_3m', batchId: 'batch_3', locCode: 'MUM', locId: 'loc_mum',
      state: 'sellable', size: 'Regular', cost: 40, price: 450, skuId: 'sku_3m_reg',
      certified: true, createdDaysAgo: 11 - i,
    })
  }
  // Components for a ready product assembled ON-SITE at the Pune exhibition (cmb_pune) — recombined at loc_exh1.
  mintBead({ id: 'bead_px_1', mukhi: 4, lotId: 'lot_4m_un', batchId: 'batch_3', locCode: 'EXH1', locId: 'loc_exh1', state: 'recombined', size: 'Regular', cost: 50, price: 500, skuId: 'sku_4m_reg', certified: true, createdDaysAgo: 9, combinationId: 'cmb_pune' })
  mintBead({ id: 'bead_px_2', mukhi: 4, lotId: 'lot_4m_un', batchId: 'batch_3', locCode: 'EXH1', locId: 'loc_exh1', state: 'recombined', size: 'Regular', cost: 50, price: 500, skuId: 'sku_4m_reg', certified: true, createdDaysAgo: 9, combinationId: 'cmb_pune' })
  mintBead({ id: 'bead_px_3', mukhi: 6, lotId: 'lot_6m', batchId: 'batch_1', locCode: 'EXH1', locId: 'loc_exh1', state: 'recombined', size: 'Regular', cost: 80, price: 900, skuId: 'sku_6m_reg', certified: true, createdDaysAgo: 9, combinationId: 'cmb_pune' })
  // Reserved (in transit) — a PENDING dispatch to Pune awaiting the recommender's scan-and-accept (dsp_2).
  mintBead({ id: 'bead_pd_1', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'reserved', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 6 })
  mintBead({ id: 'bead_pd_2', mukhi: 6, lotId: 'lot_6m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'reserved', size: 'Regular', cost: 80, price: 900, skuId: 'sku_6m_reg', certified: true, createdDaysAgo: 6 })
  // Historic CANCELLED dispatch — Mumbai recalled every item via Transfer In before acceptance (dsp_3).
  mintBead({ id: 'bead_dsp3_1', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'sellable', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 5 })
  mintBead({ id: 'bead_dsp3_2', mukhi: 6, lotId: 'lot_6m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'sellable', size: 'Regular', cost: 80, price: 900, skuId: 'sku_6m_reg', certified: true, createdDaysAgo: 5 })
  // Lifecycle showcase — one accepted dispatch (dsp_4) whose 5 beads exhibit every post-acceptance
  // outcome so the Received Inventory reconciliation renders all status chips by default.
  // bead_d4_1: still on-site at Pune (sellable, located at the exhibition store).
  mintBead({ id: 'bead_d4_1', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'EXH1', locId: 'loc_exh1', state: 'sellable', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 8 })
  // bead_d4_2: came back to Mumbai (Transfer In) — unsold return.
  mintBead({ id: 'bead_d4_2', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'sellable', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 8 })
  // bead_d4_3: grade-converted on-site (Regular → XL) — audit entry added below; bead stays on-site.
  mintBead({ id: 'bead_d4_3', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'EXH1', locId: 'loc_exh1', state: 'sellable', size: 'XL', cost: 50, price: 1500, skuId: 'sku_5m_xl', certified: true, createdDaysAgo: 8 })
  // bead_d4_4: consumed into an on-site combination (cmb_pune2) — recombined at Pune.
  mintBead({ id: 'bead_d4_4', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'EXH1', locId: 'loc_exh1', state: 'recombined', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 8, combinationId: 'cmb_pune2' })
  // bead_d4_5: broken on-site.
  mintBead({ id: 'bead_d4_5', mukhi: 5, lotId: 'lot_5m', batchId: 'batch_1', locCode: 'EXH1', locId: 'loc_exh1', state: 'broken', size: 'Regular', cost: 50, price: 550, skuId: 'sku_5m_reg', certified: true, createdDaysAgo: 8 })
  // Audit entry — Pune recommender used the on-site Convert flow to upgrade bead_d4_3's grade.
  auditSeed.push({
    id: 'aud_conv_d4_3', actorUserId: 'u_rec1', action: 'bead.convert', entityKind: 'bead', entityId: 'bead_d4_3',
    meta: { fromSize: 'Regular', toSize: 'XL' }, reason: 'On-site re-grade after closer inspection.', createdAt: ago(4),
  })
  // Audit trail for the seeded credit note — recommender approval recorded so the
  // Refunds tab can surface the reason directly under the CN row.
  auditSeed.push({
    id: 'aud_cn1_return', actorUserId: 'u_acc1', action: 'sale.return', entityKind: 'sale', entityId: 'sale_cn1',
    meta: { originalSaleId: 'sale_3', refundAmount: 1500, mode: 'cash', lines: 1 },
    reason: 'Customer requested upgrade to 6 Mukhi — refunded XL line in cash; new bill to be issued separately.',
    approvalUsed: true, createdAt: ago(30),
  })
  // Broken-on-site Saraswati Bandh (cmb_brk) — dispatched as a product, broken into 3 components
  // at the exhibition, and each component went a different way. Demonstrates the nested
  // parent→children lifecycle row on Received Inventory.
  // bead_cb_1: 4M — sold individually at Pune (sale_4).
  mintBead({ id: 'bead_cb_1', mukhi: 4, lotId: 'lot_4m_un', batchId: 'batch_3', locCode: 'EXH1', locId: 'loc_exh1', state: 'sold', size: 'Regular', cost: 50, price: 500, skuId: 'sku_4m_reg', certified: true, createdDaysAgo: 7, soldSaleId: 'sale_4' })
  // bead_cb_2: 4M — grade-converted Regular → XL on-site (audit log) and still on-site for return.
  mintBead({ id: 'bead_cb_2', mukhi: 4, lotId: 'lot_4m_un', batchId: 'batch_3', locCode: 'EXH1', locId: 'loc_exh1', state: 'sellable', size: 'XL', cost: 50, price: 1200, skuId: 'sku_4m_reg', certified: true, createdDaysAgo: 7 })
  // bead_cb_3: 6M — returned to Mumbai via Transfer In after the event.
  mintBead({ id: 'bead_cb_3', mukhi: 6, lotId: 'lot_6m', batchId: 'batch_1', locCode: 'MUM', locId: 'loc_mum', state: 'sellable', size: 'Regular', cost: 80, price: 900, skuId: 'sku_6m_reg', certified: true, createdDaysAgo: 7 })
  auditSeed.push({
    id: 'aud_conv_cb_2', actorUserId: 'u_rec1', action: 'bead.convert', entityKind: 'bead', entityId: 'bead_cb_2',
    meta: { fromSize: 'Regular', toSize: 'XL' }, reason: 'Component released from broken Bandh, re-graded.', createdAt: ago(3),
  })

  const combinations: Combination[] = [
    {
      id: 'cmb_1', code: 'CMB-2026-0001', barcode: buildProductBarcode(productPrefix('Wealth & Protection Combination'), 1, new Date(ago(80))),
      title: 'Wealth & Protection Combination', type: 'combination',
      componentBeadIds: ['bead_6_1'], makerUserId: 'u_maker', createdByUserId: 'u_maker', state: 'sellable', price: 4200,
      locationId: 'loc_mum', createdAt: ago(80),
    },
    // Standalone product (Bandh) assembled from individual certified beads — its own scannable barcode, no separate certificate.
    {
      id: 'cmb_saraswati', code: 'CMB-2026-0002', barcode: buildProductBarcode(productPrefix('Saraswati Bandh'), 2, new Date(ago(10))),
      skuId: 'sku_saraswati', title: 'Saraswati Bandh', type: 'saraswati_bandh',
      componentBeadIds: ['bead_4_1', 'bead_4_2', 'bead_6_2'], createdByUserId: 'u_lab', state: 'sellable', price: 1350,
      locationId: 'loc_mum', createdAt: ago(10),
    },
    // A ready product on-site at the Pune exhibition — shows under Received Inventory → Ready products.
    {
      id: 'cmb_pune', code: 'CMB-2026-0003', barcode: buildProductBarcode(productPrefix('Saraswati Bandh'), 3, new Date(ago(8))),
      skuId: 'sku_saraswati', title: 'Saraswati Bandh', type: 'saraswati_bandh',
      componentBeadIds: ['bead_px_1', 'bead_px_2', 'bead_px_3'], createdByUserId: 'u_rec1', state: 'sellable', price: 1350,
      locationId: 'loc_exh1', createdAt: ago(8),
    },
    // Custom on-site product built from a bead that was dispatched individually (bead_d4_4) —
    // demonstrates the "In product" status on the Received Inventory reconciliation.
    {
      id: 'cmb_pune2', code: 'CMB-2026-0004', barcode: buildProductBarcode(productPrefix('Wealth Pendant'), 4, new Date(ago(3))),
      title: 'Wealth Pendant — 5 Mukhi', type: 'combination',
      componentBeadIds: ['bead_d4_4'], createdByUserId: 'u_rec1', state: 'sellable', price: 800,
      locationId: 'loc_exh1', createdAt: ago(3),
    },
    // Broken-on-site Saraswati Bandh — dispatched as a product (cmb_brk), then broken at Pune.
    // The unit no longer exists; each component lived its own life (sold / converted+on-site / returned).
    // brokenInfo preserves the original componentBeadIds so the reconciliation can nest the children.
    {
      id: 'cmb_brk', code: 'CMB-2026-0005', barcode: buildProductBarcode(productPrefix('Saraswati Bandh'), 5, new Date(ago(9))),
      skuId: 'sku_saraswati', title: 'Saraswati Bandh', type: 'saraswati_bandh',
      componentBeadIds: ['bead_cb_1', 'bead_cb_2', 'bead_cb_3'], createdByUserId: 'u_lab', state: 'broken', price: 1350,
      locationId: 'loc_exh1', createdAt: ago(9),
      brokenInfo: {
        brokenByUserId: 'u_rec1', reason: 'Customer asked to swap a component — broke down to individual beads.',
        at: ago(4), returnedBeadIds: ['bead_cb_1', 'bead_cb_2', 'bead_cb_3'], soldBeadIds: [], pendingBeadIds: [],
      },
    },
  ]

  const exhibitions: Exhibition[] = [
    {
      id: 'exh1', code: 'EXH-2026-0001', name: 'Pune Spiritual Expo', city: 'Pune', venue: 'Agriculture College Ground',
      startDate: ago(10), endDate: addDays(NOW, 4), status: 'active', locationId: 'loc_exh1',
      recommenderUserIds: ['u_rec1', 'u_rec2'], accountantUserIds: ['u_acc1'], malaMakerUserIds: ['u_maker'], helperUserIds: ['u_store'],
      recommenderCodes: [{ userId: 'u_rec1', code: '4321' }, { userId: 'u_rec2', code: '8765' }],
      createdAt: ago(20),
    },
    {
      id: 'exh2', code: 'EXH-2026-0002', name: 'Delhi Wellness Fair', city: 'Delhi', venue: 'Pragati Maidan Hall 7',
      startDate: addDays(NOW, 14), endDate: addDays(NOW, 18), status: 'planned', locationId: 'loc_del',
      recommenderUserIds: ['u_rec2'], accountantUserIds: ['u_acc1'], malaMakerUserIds: [], helperUserIds: [],
      recommenderCodes: [{ userId: 'u_rec2', code: '8765' }],
      createdAt: ago(5),
    },
  ]

  const dispatches: Dispatch[] = [
    {
      id: 'dsp_1', code: 'DSP-2026-0001', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', toExhibitionId: 'exh1',
      items: ['bead_5_1', 'bead_5_2', 'bead_5_3'].map((b) => ({ kind: 'bead' as const, id: b, accepted: true })),
      status: 'accepted', dispatchedByUserId: 'u_wh', dispatchedAt: ago(11), acceptedByUserId: 'u_rec1', acceptedAt: ago(10),
      note: 'Opening stock for Pune expo.',
    },
    // Pending inward — awaiting the Pune recommender to scan & accept (shows the scan-based inward).
    {
      id: 'dsp_2', code: 'DSP-2026-0002', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', toExhibitionId: 'exh1',
      items: [{ kind: 'bead' as const, id: 'bead_pd_1' }, { kind: 'bead' as const, id: 'bead_pd_2' }],
      status: 'dispatched', dispatchedByUserId: 'u_wh', dispatchedAt: ago(2),
      note: 'Top-up stock for Pune expo.',
    },
    // Cancelled — Mumbai recalled every item via Transfer In before the recommender could accept.
    {
      id: 'dsp_3', code: 'DSP-2026-0003', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', toExhibitionId: 'exh1',
      items: [
        { kind: 'bead' as const, id: 'bead_dsp3_1', recalled: true, accepted: false, note: 'Recalled to Mumbai via Transfer In' },
        { kind: 'bead' as const, id: 'bead_dsp3_2', recalled: true, accepted: false, note: 'Recalled to Mumbai via Transfer In' },
      ],
      status: 'cancelled', dispatchedByUserId: 'u_wh', dispatchedAt: ago(4), acceptedByUserId: 'u_wh', acceptedAt: ago(3),
      note: 'Top-up Pune — Mumbai recalled before acceptance.',
    },
    // Lifecycle showcase — every accepted bead ended up in a different post-acceptance state
    // (on-site / returned / converted / in-product / broken), so the Received Inventory page
    // demonstrates the full lifecycle reconciliation by default. The Saraswati Bandh `cmb_brk`
    // is dispatched as a product, then broken on-site — its components are nested children.
    {
      id: 'dsp_4', code: 'DSP-2026-0004', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', toExhibitionId: 'exh1',
      items: [
        ...['bead_d4_1', 'bead_d4_2', 'bead_d4_3', 'bead_d4_4', 'bead_d4_5'].map((b) => ({ kind: 'bead' as const, id: b, accepted: true })),
        { kind: 'combination' as const, id: 'cmb_brk', accepted: true },
      ],
      status: 'accepted', dispatchedByUserId: 'u_wh', dispatchedAt: ago(9), acceptedByUserId: 'u_rec1', acceptedAt: ago(8),
      note: 'Lifecycle showcase — beads + a broken-on-site product.',
    },
    // Delhi store opening — pending inward awaiting Vikas's scan + secret code (7777).
    // Demos the new permanent-store inward flow. Beads stay reserved at Mumbai until
    // accepted, then move to loc_del as plain sellable stock for the Delhi POS.
    {
      id: 'dsp_del1', code: 'DSP-2026-0005', fromLocationId: 'loc_mum', toLocationId: 'loc_del',
      items: [
        { kind: 'bead' as const, id: 'bead_del_1' },
        { kind: 'bead' as const, id: 'bead_del_2' },
      ],
      status: 'dispatched', dispatchedByUserId: 'u_wh', dispatchedAt: ago(3),
      note: 'Initial stock for Delhi store opening — awaiting inward at Vikas\'s scan.',
    },
  ]

  const customers: Customer[] = [
    {
      id: 'cust_1', name: 'Ramesh Iyer', phone: '+91 99887 76655', email: 'ramesh.iyer@gmail.com',
      city: 'Pune', gender: 'male', gotra: 'Bharadwaj',
      billingAddress: { line1: 'Flat 402, Suvarna Sankul', line2: 'Karve Nagar', city: 'Pune', state: 'Maharashtra', pincode: '411052' },
      spiritualPreferences: ['health', 'peace'], recommenderUserId: 'u_rec1', tags: ['first-time'], createdAt: ago(40),
    },
    {
      id: 'cust_2', name: 'Sneha Kapoor', phone: '+91 98765 43210', email: 'sneha.k@outlook.com',
      city: 'Mumbai', gender: 'female', gotra: 'Kashyap',
      billingAddress: { line1: '12B, Ocean Heights', line2: 'Bandra West', city: 'Mumbai', state: 'Maharashtra', pincode: '400050' },
      spiritualPreferences: ['wealth'], recommenderUserId: 'u_rec1', tags: [], createdAt: ago(55),
    },
    {
      id: 'cust_3', name: 'Arjun Singh', phone: '+91 90000 12345', email: 'arjun@arjunco.in',
      city: 'Delhi', gender: 'male', gotra: 'Vasishtha',
      billingAddress: { line1: 'C-204, Mayur Vihar Phase 1', city: 'New Delhi', state: 'Delhi', pincode: '110091' },
      shippingAddress: { line1: 'ArjunCo Pvt Ltd', line2: 'Plot 17, Udyog Vihar Phase IV', city: 'Gurugram', state: 'Haryana', pincode: '122015' },
      spiritualPreferences: ['wealth', 'protection', 'career'], recommenderUserId: 'u_rec2', tags: ['VIP', 'repeat'],
      notes: 'High-value repeat buyer; prefers rare Mukhi.', createdAt: ago(220),
    },
  ]

  const sale1Payments: Payment[] = [
    { id: 'pay_1', saleId: 'sale_1', mode: 'upi', amount: 550, status: 'cleared', receivedAt: ago(40) },
  ]
  const sale4Payments: Payment[] = [
    { id: 'pay_5', saleId: 'sale_4', mode: 'upi', amount: 500, status: 'cleared', receivedAt: ago(3) },
  ]
  const sale2Payments: Payment[] = [
    { id: 'pay_2', saleId: 'sale_2', mode: 'cash', amount: 100000, status: 'cleared', receivedAt: ago(8) },
    { id: 'pay_3', saleId: 'sale_2', mode: 'cheque', amount: 185000, chequeNo: '004521', chequeDate: ago(8), depositDate: addDays(NOW, 3), status: 'pending', receivedAt: ago(8) },
  ]
  const sale3Payments: Payment[] = [
    { id: 'pay_4', saleId: 'sale_3', mode: 'card', amount: 1500, status: 'cleared', receivedAt: ago(52) },
  ]
  // Refund payment for the seeded credit note (sale_cn1) — cash returned at the
  // counter when the customer brought the bead back for a size upgrade.
  const cn1Payments: Payment[] = [
    { id: 'pay_cn1', saleId: 'sale_cn1', mode: 'cash', amount: 1500, status: 'cleared', receivedAt: ago(30) },
  ]
  // Website order paid via Razorpay (₹1,500 cleared online). Carries the gateway
  // ref so the BillDetail "Txn ref:" surfaces it. Awaits packing → ships → delivered.
  const saleWebPayments: Payment[] = [
    { id: 'pay_web1', saleId: 'sale_web_demo', mode: 'razorpay', amount: 1500, status: 'cleared', gatewayRef: 'pay_TEST_demo2026', receivedAt: ago(2) },
  ]

  const sales: Sale[] = [
    {
      id: 'sale_1', billNo: 'BILL-EXH1-0001', kind: 'invoice', channel: 'exhibition', exhibitionId: 'exh1', customerId: 'cust_1', recommenderUserId: 'u_rec1', accountantUserId: 'u_acc1',
      lines: [{ id: 'sl_1', refKind: 'bead', refId: 'bead_5_4', title: '5 Mukhi Rudraksha — Regular', mukhi: 5, qty: 1, unitPrice: 550, discount: 0, lineTotal: 550 }],
      subtotal: 550, discountTotal: 0, grandTotal: 550, paidTotal: 550, dueTotal: 0,
      status: 'finalized', payments: sale1Payments, editLog: [], createdAt: ago(40), finalizedAt: ago(40),
    },
    {
      id: 'sale_2', billNo: 'BILL-MUM-0007', kind: 'invoice', channel: 'walk_in', customerId: 'cust_3', recommenderUserId: 'u_rec2', accountantUserId: 'u_acc1',
      lines: [{ id: 'sl_2', refKind: 'bead', refId: 'bead_1_1', title: '1 Mukhi Rudraksha — Super XL', mukhi: 1, qty: 1, unitPrice: 285000, discount: 0, lineTotal: 285000 }],
      subtotal: 285000, discountTotal: 0, grandTotal: 285000, paidTotal: 100000, dueTotal: 185000,
      status: 'finalized', payments: sale2Payments, editLog: [], createdAt: ago(8), finalizedAt: ago(8),
    },
    {
      id: 'sale_3', billNo: 'BILL-MUM-0003', kind: 'invoice', channel: 'walk_in', customerId: 'cust_2', recommenderUserId: 'u_rec1', accountantUserId: 'u_acc1',
      lines: [{ id: 'sl_3', refKind: 'sku', refId: 'sku_5m_xl', title: '5 Mukhi Rudraksha — XL', mukhi: 5, qty: 1, unitPrice: 1500, discount: 0, lineTotal: 1500 }],
      subtotal: 1500, discountTotal: 0, grandTotal: 1500, paidTotal: 1500, dueTotal: 0,
      status: 'finalized', payments: sale3Payments, editLog: [], createdAt: ago(52), finalizedAt: ago(52),
    },
    // Sold individually at Pune — this bead came from the broken Bandh (cmb_brk).
    {
      id: 'sale_4', billNo: 'BILL-EXH1-0002', kind: 'invoice', channel: 'exhibition', exhibitionId: 'exh1', customerId: 'cust_2', recommenderUserId: 'u_rec1', accountantUserId: 'u_acc1',
      lines: [{ id: 'sl_4', refKind: 'bead', refId: 'bead_cb_1', title: '4 Mukhi Rudraksha — Regular', mukhi: 4, qty: 1, unitPrice: 500, discount: 0, lineTotal: 500 }],
      subtotal: 500, discountTotal: 0, grandTotal: 500, paidTotal: 500, dueTotal: 0,
      status: 'finalized', payments: sale4Payments, editLog: [], createdAt: ago(3), finalizedAt: ago(3),
    },
    // Seeded credit note — Sneha Kulkarni walked back into the Mumbai office 22 days
    // after BILL-MUM-0003 to swap her 5 Mukhi XL for a 6 Mukhi recommendation. Recommender
    // Rohan approved the return; ₹1,500 cash refunded at the counter. SKU-line refund so
    // no bead state flip — the new bead would be billed as a fresh invoice.
    {
      id: 'sale_cn1', billNo: 'CN-MUM-0005', kind: 'credit_note', relatedSaleId: 'sale_3',
      channel: 'walk_in', customerId: 'cust_2', recommenderUserId: 'u_rec1', accountantUserId: 'u_acc1',
      lines: [{ id: 'sl_cn1', refKind: 'sku', refId: 'sku_5m_xl', title: '5 Mukhi Rudraksha — XL', mukhi: 5, qty: 1, unitPrice: 1500, discount: 0, lineTotal: 1500 }],
      subtotal: 1500, discountTotal: 0, grandTotal: 1500, paidTotal: 1500, dueTotal: 0,
      status: 'finalized', payments: cn1Payments, editLog: [], createdAt: ago(30), finalizedAt: ago(30),
    },
    // Seeded website order — Ramesh Iyer placed an order online via Rudralife's
    // website. Razorpay paid in full at checkout; Delhivery picked at order time.
    // Empty shipmentEvents on purpose so the Bill Detail Shipment card opens at
    // "Awaiting packing" — exercise Mark Packed → Mark Shipped → Mark Delivered
    // to drive the lifecycle + fire the mock WhatsApp + Email notifications.
    {
      id: 'sale_web_demo', billNo: 'BILL-WEB-0001', kind: 'invoice', channel: 'website',
      websiteOrderId: 'ORD-RUDRA-2026-0001', logisticsProvider: 'Delhivery',
      customerId: 'cust_1', accountantUserId: 'u_founder',
      lines: [{ id: 'sl_web1', refKind: 'bead', refId: 'bead_web_demo', title: '5 Mukhi Rudraksha — XL', mukhi: 5, qty: 1, unitPrice: 1500, discount: 0, lineTotal: 1500 }],
      subtotal: 1500, discountTotal: 0, grandTotal: 1500, paidTotal: 1500, dueTotal: 0,
      status: 'finalized', payments: saleWebPayments, editLog: [], shipmentEvents: [],
      createdAt: ago(2), finalizedAt: ago(2),
    },
  ]

  // Seeded feedback — migrate() backfills token + routedToUserId + routedKind
  // on every row. fb_1 + fb_3 already have submittedAt so they land in the
  // Awaiting-reply bucket of the new inbox; fb_2 is a Pending-request demo.
  // fb_4 is a direct-website-sale feedback routed to Support (no recommender).
  const feedback: Feedback[] = [
    { id: 'fb_1', saleId: 'sale_3', customerId: 'cust_2', recommenderUserId: 'u_rec1', dueDate: ago(7), status: 'positive', sentiment: 'positive', rating: 5, comment: 'Felt calmer within weeks. Beautiful bead.', channel: 'whatsapp', createdAt: ago(52), submittedAt: ago(5), respondedAt: ago(5) },
    { id: 'fb_2', saleId: 'sale_1', customerId: 'cust_1', recommenderUserId: 'u_rec1', dueDate: addDays(NOW, 5), status: 'pending', channel: 'email', createdAt: ago(40) },
    { id: 'fb_3', saleId: 'sale_2', customerId: 'cust_3', recommenderUserId: 'u_rec2', dueDate: ago(2), status: 'negative', sentiment: 'negative', rating: 2, comment: 'Expected a larger bead for the price.', followUpUserId: 'u_rec2', channel: 'whatsapp', createdAt: ago(8), submittedAt: ago(1), respondedAt: ago(1) },
    // Direct website sale (no recommenderUserId on sale_web_demo) — migrate
    // routes this to Support (Anil Verma). Demonstrates the fallback path.
    { id: 'fb_4', saleId: 'sale_web_demo', customerId: 'cust_1', dueDate: ago(0), status: 'pending', channel: 'whatsapp', createdAt: ago(2) },
  ]

  // Sample image (SVG → data URL) — placeholder thumbnail so the Reconciliation page demos the photo-evidence display by default.
  const SAMPLE_BROKEN_IMG = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'><rect width='120' height='120' fill='%23fef2f2'/><circle cx='60' cy='60' r='34' fill='%23a16207' stroke='%237c2d12' stroke-width='2'/><path d='M30 60 L55 50 L65 70 L90 60' stroke='%23dc2626' stroke-width='3' fill='none'/><text x='60' y='110' text-anchor='middle' font-size='10' fill='%23991b1b' font-family='sans-serif'>broken sample</text></svg>"
  const discrepancies: Discrepancy[] = [
    { id: 'disc_1', beadId: 'bead_5_3', type: 'missing', reason: 'Bead not found during evening stock count at Pune expo.', imageUrls: [], responsibleUserId: 'u_rec1', exhibitionId: 'exh1', status: 'open', reportedByUserId: 'u_acc1', createdAt: ago(2) },
    // Broken bead reported on-site with photo evidence — shows the camera-evidence flow + super-admin write-off queue.
    { id: 'disc_2', beadId: 'bead_d4_5', type: 'broken', reason: 'Mala maker dropped the bead while stringing — cracked along the seam.', imageUrls: [SAMPLE_BROKEN_IMG], responsibleUserId: 'u_maker', exhibitionId: 'exh1', status: 'open', reportedByUserId: 'u_maker', createdAt: ago(2) },
  ]

  // Movement audit records — every state/location change for the lifecycle-
  // showcase beads. These power the Bead Movements report (round-trip detection
  // and the chronological timeline). Production code writes these via logMovement
  // in repo.ts on every mutation; here we hand-seed for demo data with history.
  const movements: Movement[] = [
    { id: 'mv_1', entityKind: 'bead', entityId: 'bead_5_1', type: 'certified', toState: 'certified', byUserId: 'u_lab', toLocationId: 'loc_lab', createdAt: ago(90) },
    { id: 'mv_2', entityKind: 'bead', entityId: 'bead_5_1', type: 'productized', toState: 'sellable', byUserId: 'u_wh', toLocationId: 'loc_mum', createdAt: ago(88) },
    { id: 'mv_3', entityKind: 'bead', entityId: 'bead_5_1', type: 'dispatch', byUserId: 'u_wh', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(11) },
    { id: 'mv_4', entityKind: 'bead', entityId: 'bead_5_1', type: 'accept', toState: 'sellable', byUserId: 'u_rec1', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(10) },
    { id: 'mv_5', entityKind: 'bead', entityId: 'bead_5_4', type: 'sale', toState: 'sold', byUserId: 'u_acc1', createdAt: ago(40), note: 'Sold on BILL-EXH1-0001' },
    // d4 lifecycle showcase — dispatched Mumbai → Pune (DSP-2026-0004) ago(12),
    // accepted on ago(11). bead_d4_2 came BACK to Mumbai on ago(3) unsold
    // (Transfer In) — this is the canonical round-trip example for the report.
    ...['bead_d4_1', 'bead_d4_2', 'bead_d4_3', 'bead_d4_4', 'bead_d4_5'].flatMap((bid, i) => [
      { id: `mv_d4_dsp_${i}`, entityKind: 'bead' as const, entityId: bid, type: 'dispatch' as const, byUserId: 'u_wh', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(12), note: 'DSP-2026-0004 → Pune' },
      { id: `mv_d4_acc_${i}`, entityKind: 'bead' as const, entityId: bid, type: 'accept' as const, toState: 'sellable', byUserId: 'u_rec1', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(11) },
    ]),
    { id: 'mv_d4_2_return', entityKind: 'bead', entityId: 'bead_d4_2', type: 'state_change', toState: 'sellable', byUserId: 'u_wh', fromLocationId: 'loc_exh1', toLocationId: 'loc_mum', createdAt: ago(3), note: 'Transfer In — unsold return from Pune' },
    // bead_aged_1 multi-trip showcase — went out twice, came back twice, still
    // unsold at Mumbai (240 days old). Cumulative shipping cost without a sale.
    { id: 'mv_aged_1_dsp1', entityKind: 'bead', entityId: 'bead_aged_1', type: 'dispatch', byUserId: 'u_wh', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(200), note: 'First Pune expo' },
    { id: 'mv_aged_1_acc1', entityKind: 'bead', entityId: 'bead_aged_1', type: 'accept', toState: 'sellable', byUserId: 'u_rec1', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(199) },
    { id: 'mv_aged_1_ret1', entityKind: 'bead', entityId: 'bead_aged_1', type: 'state_change', toState: 'sellable', byUserId: 'u_wh', fromLocationId: 'loc_exh1', toLocationId: 'loc_mum', createdAt: ago(150), note: 'Transfer In — unsold return' },
    { id: 'mv_aged_1_dsp2', entityKind: 'bead', entityId: 'bead_aged_1', type: 'dispatch', byUserId: 'u_wh', fromLocationId: 'loc_mum', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(100), note: 'Second Pune expo attempt' },
    { id: 'mv_aged_1_acc2', entityKind: 'bead', entityId: 'bead_aged_1', type: 'accept', toState: 'sellable', byUserId: 'u_rec1', toLocationId: 'loc_exh1', barcodeScanned: true, createdAt: ago(99) },
    { id: 'mv_aged_1_ret2', entityKind: 'bead', entityId: 'bead_aged_1', type: 'state_change', toState: 'sellable', byUserId: 'u_wh', fromLocationId: 'loc_exh1', toLocationId: 'loc_mum', createdAt: ago(60), note: 'Transfer In — still unsold, second round trip' },
  ]

  // Multi-lot RRTL testing requests raised directly by the stores.
  const testingRequests: TestingRequest[] = [
    { id: 'req_1', code: 'REQ-2026-0001', sourceLocationId: 'loc_t', requestedByUserId: 'u_founder', priority: 'medium', notes: 'Founder rare-Mukhi verification.', createdAt: ago(60) },
    { id: 'req_2', code: 'REQ-2026-0002', sourceLocationId: 'loc_s', requestedByUserId: 'u_wh', priority: 'high', notes: 'Bulk small-Mukhi certification run.', createdAt: ago(120) },
  ]

  // Store-raised visual inspection requests.
  const inspectionRequests: InspectionRequest[] = [
    { id: 'insp_req_1', code: 'INSP-2026-0001', sourceLocationId: 'loc_s', requestedByUserId: 'u_wh', notes: '3 Mukhi batch for visual QC.', createdAt: ago(7) },
  ]

  // RRTL lab batches — a member claims one to lock it. lb_2 is pre-claimed to demo the lock.
  const labBatches: LabBatch[] = [
    { id: 'lb_1', code: 'RRTL-2026-B01', source: 'Store T — Founder Vault (founder)', createdAt: ago(60) },
    { id: 'lb_2', code: 'RRTL-2026-B02', source: 'Store S — Central Warehouse', claimedByUserId: 'u_lab', claimedAt: ago(110), createdAt: ago(120) },
  ]

  // Size Grade master — saleable grades + barcode codes (editable in Catalog).
  const sizeGrades: SizeGrade[] = [
    { id: 'grade_s', name: 'Small', code: 'S', order: 1, active: true, createdAt: ago(400) },
    { id: 'grade_r', name: 'Regular', code: 'R', order: 2, active: true, createdAt: ago(400) },
    { id: 'grade_l', name: 'Large', code: 'L', order: 3, active: true, createdAt: ago(400) },
    { id: 'grade_xl', name: 'XL', code: 'XLC', order: 4, active: true, createdAt: ago(400) },
    { id: 'grade_sxl', name: 'Super XL', code: 'SXLC', order: 5, active: true, createdAt: ago(400) },
  ]

  // Sample exhibition spend at Pune — gives the Expenses tab realistic data on first boot.
  const exhibitionExpenses = [
    { id: 'exp_1', exhibitionId: 'exh1', category: 'online_marketing' as const, amount: 12000, comment: 'Meta Ads — Lookalike Pune 25-45 (3-day boost)', enteredByUserId: 'u_rec1', createdAt: ago(11) },
    { id: 'exp_2', exhibitionId: 'exh1', category: 'online_marketing' as const, amount: 8000, comment: 'Google Search Ads — branded queries', enteredByUserId: 'u_rec1', createdAt: ago(10) },
    { id: 'exp_3', exhibitionId: 'exh1', category: 'offline_marketing' as const, amount: 5500, comment: 'Newspaper insert · Sakal · Saturday edition', enteredByUserId: 'u_acc1', createdAt: ago(9) },
    { id: 'exp_4', exhibitionId: 'exh1', category: 'pandit_dakshina' as const, amount: 11000, enteredByUserId: 'u_rec1', createdAt: ago(8) },
    { id: 'exp_5', exhibitionId: 'exh1', category: 'decoration' as const, amount: 4200, comment: 'Marigold flowers + diyas for the entrance', enteredByUserId: 'u_maker', createdAt: ago(8) },
    { id: 'exp_6', exhibitionId: 'exh1', category: 'travelling' as const, amount: 6500, comment: 'Flight ticket of Dr. Tanay Seetha (BLR → BOM)', enteredByUserId: 'u_acc1', createdAt: ago(7) },
    { id: 'exp_7', exhibitionId: 'exh1', category: 'hotel_stay' as const, amount: 18000, comment: 'Lemon Tree Pune · 3 nights · Dr. Tanay Seetha + recommender room', enteredByUserId: 'u_acc1', createdAt: ago(7) },
    { id: 'exp_8', exhibitionId: 'exh1', category: 'food' as const, amount: 3400, comment: 'Team lunch · Day 2', enteredByUserId: 'u_acc1', createdAt: ago(4) },
    { id: 'exp_9', exhibitionId: 'exh1', category: 'miscellaneous' as const, amount: 1200, comment: 'Extension cords + power strip', enteredByUserId: 'u_maker', createdAt: ago(3) },
  ]

  return {
    users, vendors, locations, batches, lots, testingRequests, inspectionRequests, labBatches, sizeGrades, beads, certificates, skus, combinations,
    exhibitions, exhibitionExpenses, dispatches, movements, conversions: [], customers, sales, feedback,
    discrepancies, approvals: [], audit: auditSeed, importBatches: [],
  }
}
