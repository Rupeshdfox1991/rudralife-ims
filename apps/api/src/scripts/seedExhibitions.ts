// ============================================================================
// Seed the demo exhibitions (Pune + Delhi) + their ExhibitionExpense rows.
// Idempotent — re-runs skip _id collisions. Mirrors apps/web/src/data/seed.ts.
//
// Usage (from apps/api): npm run seed:exhibitions
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Exhibition } from '../models/Exhibition.js'
import { ExhibitionExpense } from '../models/ExhibitionExpense.js'

const NOW = Date.now()
const ago = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000)
const addDays = (days: number) => new Date(NOW + days * 24 * 60 * 60 * 1000)

const EXHIBITIONS = [
  {
    _id: 'exh1', code: 'EXH-2026-0001', name: 'Pune Spiritual Expo', city: 'Pune', venue: 'Agriculture College Ground',
    startDate: ago(10), endDate: addDays(4), status: 'active', locationId: 'loc_exh1',
    recommenderUserIds: ['u_rec1', 'u_rec2'], accountantUserIds: ['u_acc1'], malaMakerUserIds: ['u_maker'], helperUserIds: ['u_store'],
    recommenderCodes: [{ userId: 'u_rec1', code: '4321' }, { userId: 'u_rec2', code: '8765' }],
  },
  {
    _id: 'exh2', code: 'EXH-2026-0002', name: 'Delhi Wellness Fair', city: 'Delhi', venue: 'Pragati Maidan Hall 7',
    startDate: addDays(14), endDate: addDays(18), status: 'planned', locationId: 'loc_del',
    recommenderUserIds: ['u_rec2'], accountantUserIds: ['u_acc1'], malaMakerUserIds: [], helperUserIds: [],
    recommenderCodes: [{ userId: 'u_rec2', code: '8765' }],
  },
]

const EXPENSES = [
  { _id: 'exp_1', exhibitionId: 'exh1', category: 'online_marketing', amount: 12000, comment: 'Meta Ads — Lookalike Pune 25-45 (3-day boost)', enteredByUserId: 'u_rec1' },
  { _id: 'exp_2', exhibitionId: 'exh1', category: 'online_marketing', amount: 8000, comment: 'Google Search Ads — branded queries', enteredByUserId: 'u_rec1' },
  { _id: 'exp_3', exhibitionId: 'exh1', category: 'offline_marketing', amount: 5500, comment: 'Newspaper insert · Sakal · Saturday edition', enteredByUserId: 'u_acc1' },
  { _id: 'exp_4', exhibitionId: 'exh1', category: 'pandit_dakshina', amount: 11000, enteredByUserId: 'u_rec1' },
  { _id: 'exp_5', exhibitionId: 'exh1', category: 'decoration', amount: 4200, comment: 'Marigold flowers + diyas for the entrance', enteredByUserId: 'u_maker' },
  { _id: 'exp_6', exhibitionId: 'exh1', category: 'travelling', amount: 6500, comment: 'Flight ticket of Dr. Tanay Seetha (BLR → BOM)', enteredByUserId: 'u_acc1' },
  { _id: 'exp_7', exhibitionId: 'exh1', category: 'hotel_stay', amount: 18000, comment: 'Lemon Tree Pune · 3 nights · Dr. Tanay Seetha + recommender room', enteredByUserId: 'u_acc1' },
  { _id: 'exp_8', exhibitionId: 'exh1', category: 'food', amount: 3400, comment: 'Team lunch · Day 2', enteredByUserId: 'u_acc1' },
  { _id: 'exp_9', exhibitionId: 'exh1', category: 'miscellaneous', amount: 1200, comment: 'Extension cords + power strip', enteredByUserId: 'u_maker' },
]

async function main() {
  await connectMongo()
  let createdEx = 0, skippedEx = 0
  for (const e of EXHIBITIONS) {
    const existing = await Exhibition.findById(e._id)
    if (existing) { skippedEx++; continue }
    await Exhibition.create(e)
    createdEx++
  }
  let createdExp = 0, skippedExp = 0
  for (const x of EXPENSES) {
    const existing = await ExhibitionExpense.findById(x._id)
    if (existing) { skippedExp++; continue }
    await ExhibitionExpense.create(x)
    createdExp++
  }
  // eslint-disable-next-line no-console
  console.log(`Exhibitions seed complete · exhibitions: created=${createdEx} skipped=${skippedEx} · expenses: created=${createdExp} skipped=${skippedExp}`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
