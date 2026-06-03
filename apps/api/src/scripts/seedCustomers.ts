// ============================================================================
// Seed three demo customers so the POS lookup and Customers nav have data to
// show. Idempotent — re-runs skip rows whose phone already exists.
//
// Usage (from apps/api): npm run seed:customers
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Customer } from '../models/Customer.js'

const SEED = [
  {
    _id: 'cust_1',
    name: 'Ramesh Iyer',
    phone: '+91 99887 76655',
    email: 'ramesh.iyer@gmail.com',
    gotra: 'Bharadwaj',
    billingAddress: { line1: '12 Brindavan Apts', line2: 'Andheri West', city: 'Mumbai', state: 'Maharashtra', pincode: '400053', country: 'India' },
    spiritualPreferences: ['peace', 'health'],
    tags: ['VIP'],
    notes: 'Repeat customer — prefers 5 Mukhi.',
  },
  {
    _id: 'cust_2',
    name: 'Sneha Kapoor',
    phone: '+91 98765 43210',
    email: 'sneha.kapoor@gmail.com',
    gotra: 'Kashyap',
    billingAddress: { line1: '7B Defence Colony', city: 'New Delhi', state: 'Delhi', pincode: '110024', country: 'India' },
    spiritualPreferences: ['career', 'peace'],
  },
  {
    _id: 'cust_3',
    name: 'Arjun Singh',
    phone: '+91 90000 12345',
    email: 'arjun@arjunco.in',
    gotra: 'Vatsa',
    billingAddress: { line1: 'C-401 Olive Heights', line2: 'Sector 53', city: 'Gurugram', state: 'Haryana', pincode: '122003', country: 'India' },
    shippingAddress: { line1: 'ArjunCo Pvt Ltd', line2: 'Plot 17, Udyog Vihar Phase IV', city: 'Gurugram', state: 'Haryana', pincode: '122015', country: 'India' },
    spiritualPreferences: ['wealth', 'protection'],
    tags: ['VIP', 'repeat'],
    notes: 'High-value repeat buyer.',
  },
]

async function main() {
  await connectMongo()
  let created = 0, skipped = 0
  for (const row of SEED) {
    const exists = await Customer.findOne({ _id: row._id })
    if (exists) { skipped++; continue }
    await Customer.create(row)
    created++
  }
  // eslint-disable-next-line no-console
  console.log(`Customers seed: ${created} created, ${skipped} already existed.`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
