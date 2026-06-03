// ============================================================================
// One-shot back-fill: every bead without a `skuId` is matched to its single-
// category SKU by (mukhi, sizeTier) and tagged. Two bulk-creation paths used
// to skip this:
//   1. seedBeads.ts — demo seed.
//   2. /api/import/beads — legacy CSV import.
// The Lab certify route already sets it, so beads minted through the live
// RRTL flow are unaffected.
//
// The Catalog "N in stock" chip relies on this link — without it the chip
// reads 0 even when sellable stock exists.
//
// Idempotent — re-running is a no-op once every bead is tagged.
//
// Usage (from apps/api):
//   npm run backfill:bead-sku
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Bead } from '../models/Bead.js'
import { SKU } from '../models/SKU.js'

async function main() {
  await connectMongo()

  // Load every single-category SKU and key by `${mukhi}:${sizeTier}`.
  // Bandh / combination SKUs don't carry mukhi+sizeTier, so they're irrelevant
  // for individual-bead linking.
  const skus = await SKU.find({ category: 'single' }).lean()
  const skuByMukhiTier = new Map<string, string>()
  for (const s of skus) {
    if (s.mukhi == null || !s.sizeTier) continue
    skuByMukhiTier.set(`${s.mukhi}:${s.sizeTier}`, String(s._id))
  }

  // Find every bead missing a SKU link. `$in: [null, undefined]` covers both
  // legacy docs (field absent) and explicit null.
  const untagged = await Bead.find({
    skuId: { $in: [null, undefined] as unknown as null[] },
  })

  let tagged = 0
  let noMatch = 0
  const noMatchKeys = new Map<string, number>()

  for (const bead of untagged) {
    const key = `${bead.mukhi}:${bead.sizeTier}`
    const skuId = skuByMukhiTier.get(key)
    if (!skuId) {
      noMatch++
      noMatchKeys.set(key, (noMatchKeys.get(key) ?? 0) + 1)
      continue
    }
    bead.skuId = skuId
    await bead.save()
    tagged++
  }

  // eslint-disable-next-line no-console
  console.log(`Loaded ${skus.length} single-category SKUs (${skuByMukhiTier.size} unique mukhi+sizeTier keys).`)
  // eslint-disable-next-line no-console
  console.log(`Scanned ${untagged.length} bead(s) missing skuId — tagged ${tagged}, ${noMatch} had no matching SKU.`)
  if (noMatchKeys.size > 0) {
    // eslint-disable-next-line no-console
    console.log('Unmatched keys (need a SKU in the catalog):')
    for (const [key, count] of [...noMatchKeys.entries()].sort((a, b) => b[1] - a[1])) {
      // eslint-disable-next-line no-console
      console.log(`  ${key}: ${count} bead(s)`)
    }
  }

  await mongoose.disconnect()
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e)
  process.exit(1)
})
