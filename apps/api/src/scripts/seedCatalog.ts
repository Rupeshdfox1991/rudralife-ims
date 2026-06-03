// ============================================================================
// Seed the SizeGrade master + SKU price master from the local-first demo
// seed. Idempotent — re-runs skip rows whose _id already exists.
//
// Usage (from apps/api): npm run seed:catalog
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { SKU } from '../models/SKU.js'
import { SizeGrade } from '../models/SizeGrade.js'

const SIZE_GRADES = [
  { _id: 'grade_s', name: 'Small', code: 'S', order: 1, active: true },
  { _id: 'grade_r', name: 'Regular', code: 'R', order: 2, active: true },
  { _id: 'grade_l', name: 'Large', code: 'L', order: 3, active: true },
  { _id: 'grade_xl', name: 'XL', code: 'XLC', order: 4, active: true },
  { _id: 'grade_sxl', name: 'Super XL', code: 'SXLC', order: 5, active: true },
]

const SKUS = [
  { _id: 'sku_5m_reg', sku: 'RUD-5M-REG', title: '5 Mukhi Rudraksha — Regular', description: 'Certified 5 Mukhi (Panchmukhi) — peace & health.', category: 'single', mukhi: 5, sizeTier: 'Regular', basePrice: 550 },
  { _id: 'sku_5m_xl', sku: 'RUD-5M-XL', title: '5 Mukhi Rudraksha — XL', description: 'Premium large 5 Mukhi bead.', category: 'single', mukhi: 5, sizeTier: 'XL', basePrice: 1500 },
  { _id: 'sku_6m_reg', sku: 'RUD-6M-REG', title: '6 Mukhi Rudraksha — Regular', description: 'Certified 6 Mukhi — focus & willpower.', category: 'single', mukhi: 6, sizeTier: 'Regular', basePrice: 900 },
  { _id: 'sku_1m', sku: 'RUD-1M-SXL', title: '1 Mukhi Rudraksha — Super XL', description: 'Rare round 1 Mukhi — the king of Rudraksha.', category: 'single', mukhi: 1, sizeTier: 'Super XL', basePrice: 285000, individuallyPriced: true },
  { _id: 'sku_14m', sku: 'RUD-14M-XL', title: '14 Mukhi Rudraksha — XL', description: 'Deva Mani — extremely rare, founder-custody.', category: 'single', mukhi: 14, sizeTier: 'XL', basePrice: 1250000, individuallyPriced: true },
  { _id: 'sku_combo_wealth', sku: 'RUD-CMB-WEALTH', title: 'Wealth & Protection Combination', description: '5+6+7 Mukhi spiritual combination mala.', category: 'combination', basePrice: 4200 },
  { _id: 'sku_3m_reg', sku: 'RUD-3M-REG', title: '3 Mukhi Rudraksha — Regular', description: 'Certified 3 Mukhi — confidence & vitality.', category: 'single', mukhi: 3, sizeTier: 'Regular', basePrice: 450 },
  { _id: 'sku_4m_reg', sku: 'RUD-4M-REG', title: '4 Mukhi Rudraksha — Regular', description: 'Certified 4 Mukhi — knowledge & focus.', category: 'single', mukhi: 4, sizeTier: 'Regular', basePrice: 500 },
  { _id: 'sku_saraswati', sku: 'RUD-BANDH-SARASWATI', title: 'Saraswati Bandh', description: '2× 4 Mukhi + 1× 6 Mukhi — knowledge & wisdom.', category: 'bandh', basePrice: 1350 },
  { _id: 'sku_swasthya', sku: 'RUD-BANDH-SWASTHYA', title: 'Swasthya Bandh', description: '2× 3 Mukhi + 3× 5 Mukhi — health & wellbeing.', category: 'bandh', basePrice: 4050 },
]

async function main() {
  await connectMongo()
  let createdGrades = 0
  let skippedGrades = 0
  for (const g of SIZE_GRADES) {
    const existing = await SizeGrade.findById(g._id)
    if (existing) { skippedGrades++; continue }
    await SizeGrade.create({ ...g })
    createdGrades++
  }
  let createdSkus = 0
  let skippedSkus = 0
  for (const s of SKUS) {
    const existing = await SKU.findById(s._id)
    if (existing) { skippedSkus++; continue }
    await SKU.create({ ...s, currency: 'INR', active: true })
    createdSkus++
  }
  // eslint-disable-next-line no-console
  console.log(`Catalog seed complete · sizeGrades: created=${createdGrades} skipped=${skippedGrades} · skus: created=${createdSkus} skipped=${skippedSkus}`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
