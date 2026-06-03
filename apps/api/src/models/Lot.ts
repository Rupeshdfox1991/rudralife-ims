// ============================================================================
// Lot — bulk inventory unit. A single Mukhi grade from one PurchaseBatch,
// tracked through the inspection + RRTL state machine until consumed (split
// into individual certified Beads) or rejected. `sourceLotId` enables lineage
// roll-up when a lot is split during inspection.
//
// State transitions live in the API repo layer (not in this schema) so we can
// enforce the audit-log + movement-log invariants on every transition. This
// model just stores the current snapshot.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'
import type { LotState, TestPriority } from '@rudralife/shared/types'

const LOT_STATES: LotState[] = [
  'uninspected', 'visually_inspected', 'rejected',
  'vendor_return', 'sent_to_lab', 'partially_certified', 'consumed',
]
const TEST_PRIORITIES: TestPriority[] = ['high', 'medium', 'low']

const LotSchema = new Schema(
  {
    _id: { type: String, default: () => `lot_${nanoid(10)}` },
    lotCode: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },

    batchId: { type: String, required: true, ref: 'PurchaseBatch', index: true },
    vendorId: { type: String, required: true, ref: 'Vendor', index: true },

    // Mukhi count OR named variety — see Bead.ts for the rationale.
    mukhi: { type: Number, min: 1, index: true },
    varietyName: { type: String, trim: true, index: true },
    /** Remaining count — decremented as beads are certified or split out. */
    quantity: { type: Number, required: true, min: 0 },
    /** What the batch carried at inward — never decremented. Used for lineage math. */
    initialQuantity: { type: Number, required: true, min: 0 },
    /** Total INR paid for this lot at procurement. Per-bead cost is derived. */
    purchasePrice: { type: Number, required: true, min: 0 },

    state: { type: String, enum: LOT_STATES, required: true, default: 'uninspected', index: true },
    locationId: { type: String, ref: 'Location', default: '' },
    custodianUserId: { type: String, ref: 'User' },

    // RRTL / inspection workflow fields
    testPriority: { type: String, enum: TEST_PRIORITIES },
    sentFromLocationId: { type: String, ref: 'Location' },
    sourceLotId: { type: String, ref: 'Lot' },
    testRequestId: { type: String },
    inspectionRequestId: { type: String },
    inspectedByUserId: { type: String, ref: 'User' },
    rejectedByUserId: { type: String, ref: 'User' },
    rejectedAt: { type: Date },
    labBatchId: { type: String },
    preLabState: { type: String, enum: LOT_STATES },
    rejectStage: { type: String, enum: ['visual', 'rrtl'] },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v
        return ret
      },
    },
  },
)

LotSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type LotDoc = HydratedDocument<InferSchemaType<typeof LotSchema>>

export const Lot: Model<InferSchemaType<typeof LotSchema>> =
  model<InferSchemaType<typeof LotSchema>>('Lot', LotSchema)
