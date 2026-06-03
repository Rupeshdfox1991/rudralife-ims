// ============================================================================
// Seed the rest of the demo staff (recommenders, accountants, warehouse, lab,
// store, inspection, mala maker, support) so flows like editSale / return-
// saleLines / acceptDispatch — which gate on User.secretCode — actually find
// the user. Idempotent.
//
// Usage (from apps/api): npm run seed:staff
// Default password for all seeded staff: rudralife123 (override via STAFF_PASSWORD).
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { User } from '../models/User.js'
import { hashPassword } from '../utils/passwords.js'

interface StaffRow {
  _id: string
  name: string
  email: string
  phone?: string
  role: string
  additionalRoles?: string[]
  secretCode?: string
  avatarColor: string
  exhibitionIds?: string[]
}

const STAFF: StaffRow[] = [
  { _id: 'u_admin', name: 'Priya Nair', email: 'admin@rudralife.com', role: 'admin', avatarColor: '#4c5a74' },
  { _id: 'u_wh', name: 'Vikram Rao', email: 'warehouse@rudralife.com', phone: '+91 98201 22222', role: 'warehouse_manager', avatarColor: '#0f766e' },
  { _id: 'u_store', name: 'Sunita Patil', email: 'store@rudralife.com', role: 'store_team', avatarColor: '#2563eb' },
  { _id: 'u_insp1', name: 'Deepak Joshi', email: 'inspect1@rudralife.com', role: 'inspection_team', avatarColor: '#0d9488' },
  { _id: 'u_insp2', name: 'Anjali Desai', email: 'inspect2@rudralife.com', role: 'inspection_team', avatarColor: '#ca8a04' },
  { _id: 'u_lab', name: 'Dr. Kavita Iyer', email: 'lab@rudralife.com', role: 'lab_team', avatarColor: '#7c3aed' },
  { _id: 'u_lab2', name: 'Rahul Menon', email: 'lab2@rudralife.com', role: 'lab_team', avatarColor: '#6d28d9' },
  { _id: 'u_lab3', name: 'Sneha Rao', email: 'lab3@rudralife.com', role: 'lab_team', avatarColor: '#9333ea' },
  { _id: 'u_rec1', name: 'Yash Seetha', email: 'yash@rudralife.com', phone: '+91 98202 33333', role: 'recommender', secretCode: '4321', exhibitionIds: ['exh1'], avatarColor: '#d96f1e' },
  { _id: 'u_rec2', name: 'Saumil Seetha', email: 'saumil@rudralife.com', role: 'recommender', secretCode: '8765', avatarColor: '#db2777' },
  { _id: 'u_rec3', name: 'Hemlata Sojitra', email: 'hemlata@rudralife.com', phone: '+91 98115 44444', role: 'recommender', secretCode: '7777', avatarColor: '#0ea5e9' },
  { _id: 'u_rec4', name: 'Dhruv Prakash Sinha', email: 'dhruv@rudralife.com', phone: '+91 98115 55555', role: 'recommender', secretCode: '5544', avatarColor: '#16a34a' },
  { _id: 'u_rec5', name: 'Shruti Sharma', email: 'shruti@rudralife.com', role: 'recommender', secretCode: '6622', avatarColor: '#f43f5e' },
  { _id: 'u_rec6', name: 'Madhulika Namboodiri', email: 'madhulika@rudralife.com', role: 'recommender', secretCode: '3311', avatarColor: '#8b5cf6' },
  { _id: 'u_rec7', name: 'Shilpa Aggarwal', email: 'shilpa@rudralife.com', role: 'recommender', secretCode: '9988', avatarColor: '#0284c7' },
  { _id: 'u_acc1', name: 'Sanjay Gupta', email: 'accounts@rudralife.com', role: 'accountant', exhibitionIds: ['exh1'], avatarColor: '#059669' },
  { _id: 'u_maker', name: 'Lata Shinde', email: 'maker@rudralife.com', role: 'mala_maker', avatarColor: '#9333ea' },
  { _id: 'u_support', name: 'Anil Verma', email: 'support@rudralife.com', role: 'support', avatarColor: '#0891b2' },
]

async function main() {
  const password = process.env.STAFF_PASSWORD || 'rudralife123'
  await connectMongo()
  const passwordHash = await hashPassword(password)
  let created = 0
  let skipped = 0
  for (const row of STAFF) {
    const existing = await User.findById(row._id)
    if (existing) { skipped++; continue }
    await User.create({ ...row, passwordHash, active: true })
    created++
  }
  // Also patch the founder's additionalRoles so the recommender picker tests pass.
  const founder = await User.findById('u_founder')
  if (founder) {
    const existing = ((founder as unknown as { additionalRoles?: string[] }).additionalRoles ?? []) as string[]
    if (!existing.includes('recommender')) {
      ;(founder as unknown as { additionalRoles: string[] }).additionalRoles = ['recommender']
      ;(founder as unknown as { secretCode?: string }).secretCode = (founder as unknown as { secretCode?: string }).secretCode ?? '0000'
      await founder.save()
    }
  }
  // eslint-disable-next-line no-console
  console.log(`Staff seed complete · created=${created} skipped=${skipped} (default password: ${password})`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
