// ============================================================================
// Seed the initial founder account so a brand-new DB can be logged into.
//
// Usage (from apps/api):
//   FOUNDER_EMAIL=founder@rudralife.com FOUNDER_PASSWORD=changeme tsx src/scripts/seedFounder.ts
//
// Idempotent — re-running is safe; if the email already exists, this aborts.
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { User } from '../models/User.js'
import { hashPassword } from '../utils/passwords.js'

async function main() {
  const email = (process.env.FOUNDER_EMAIL || '').toLowerCase().trim()
  const password = process.env.FOUNDER_PASSWORD || ''
  const name = process.env.FOUNDER_NAME || 'Dr. Tanay Seetha'
  if (!email || !password) {
    // eslint-disable-next-line no-console
    console.error('Set FOUNDER_EMAIL and FOUNDER_PASSWORD env vars.')
    process.exit(1)
  }
  if (password.length < 8) {
    // eslint-disable-next-line no-console
    console.error('FOUNDER_PASSWORD must be at least 8 characters.')
    process.exit(1)
  }

  await connectMongo()
  const existing = await User.findOne({ email })
  if (existing) {
    // eslint-disable-next-line no-console
    console.log(`User ${email} already exists (id: ${existing._id}); nothing to do.`)
    await mongoose.connection.close()
    process.exit(0)
  }
  const passwordHash = await hashPassword(password)
  const founder = await User.create({
    _id: 'u_founder',
    name,
    email,
    passwordHash,
    role: 'founder',
    active: true,
    avatarColor: '#c25716',
  })
  // eslint-disable-next-line no-console
  console.log(`Founder created: ${founder.name} <${founder.email}> id=${founder._id}`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
