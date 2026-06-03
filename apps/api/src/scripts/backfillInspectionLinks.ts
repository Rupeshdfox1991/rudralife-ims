// ============================================================================
// One-shot back-fill: every accept-split + reject-split lot that came out of
// an inspection request used to be findable only via sourceLotId + heuristics.
// The session route now writes `inspectionRequestId` onto those splits at
// creation time; this script tags the historic rows so reports + the
// summary chips on /inspection work uniformly for old + new requests.
//
// Idempotent — re-running has no effect once every split is tagged.
//
// Usage (from apps/api):
//   npm run backfill:inspection
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Lot } from '../models/Lot.js'

interface MutableLot {
  _id: string
  sourceLotId?: string
  inspectionRequestId?: string
  state: string
  rejectStage?: string
  labBatchId?: string
  inspectedByUserId?: string
  save: () => Promise<unknown>
}

async function main() {
  await connectMongo()

  // Bay lots — the only ones with `inspectionRequestId` historically. Their
  // siblings (same sourceLotId) that were minted as accept/reject splits are
  // the ones missing the link.
  const bayLots = await Lot.find({ inspectionRequestId: { $ne: null } })
  let tagged = 0
  let skipped = 0

  for (const bay of bayLots) {
    if (!bay.sourceLotId || !bay.inspectionRequestId) {
      skipped++
      continue
    }
    // Find siblings (same parent), exclude the bay lot itself, exclude any
    // sibling that already carries an inspectionRequestId (so re-runs are
    // idempotent and any future inspection request on the same parent doesn't
    // get mis-tagged).
    const siblings = await Lot.find({
      sourceLotId: bay.sourceLotId,
      _id: { $ne: bay._id },
      inspectionRequestId: { $in: [null, undefined] as unknown as null[] },
    }) as unknown as MutableLot[]

    // Narrow further to the inspection's own outcomes: same inspector + either
    // accepted-to-lab (`labBatchId` set) or visually rejected (`rejectStage:
    // 'visual'`). If multiple inspectors handled the parent across requests,
    // this stays safe — we only touch lots tied to THIS bay's inspector.
    const candidates = siblings.filter((s) =>
      s.inspectedByUserId === bay.inspectedByUserId &&
      (!!s.labBatchId || s.rejectStage === 'visual'),
    )

    for (const c of candidates) {
      c.inspectionRequestId = bay.inspectionRequestId
      await c.save()
      tagged++
    }
  }

  // eslint-disable-next-line no-console
  console.log(`Tagged ${tagged} historic split lot(s) with inspectionRequestId; ${skipped} bay row(s) had no sourceLotId and were skipped.`)
  await mongoose.disconnect()
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e)
  process.exit(1)
})
