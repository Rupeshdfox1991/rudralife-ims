// ============================================================================
// Bead — unique certified asset. The barcode is the permanent identity; grade
// + price evolve over time (re-grades, individual pricing). State machine has
// 10 values; transitions live in the API repo layer.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'
import type { BeadState } from '@rudralife/shared/types'

const BEAD_STATES: BeadState[] = [
  'certified', 'sellable', 'reserved', 'sold', 'returned',
  'missing', 'broken', 'recombined', 'repacked', 'archived',
]

const BeadSchema = new Schema(
  {
    _id: { type: String, default: () => `bead_${nanoid(10)}` },
    barcode: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    /** Original barcode preserved by the legacy importer — falls back to `barcode`. */
    legacyBarcode: { type: String, trim: true },
    importBatchId: { type: String, ref: 'ImportBatch' },

    lotId: { type: String, required: true, ref: 'Lot', index: true },
    batchId: { type: String, required: true, ref: 'PurchaseBatch' },
    vendorId: { type: String, required: true, ref: 'Vendor' },

    // A bead is identified by EITHER a Mukhi count OR a named variety
    // (Ganesh, Gaurishankar, Trijuti, Sawar). Exactly one is set per bead.
    mukhi: { type: Number, min: 1, index: true },
    varietyName: { type: String, trim: true, index: true },
    // Optional at the schema level so named-variety beads (Ganesh / Gauri-
    // Shankar / Trijuti / Sawar — no Mukhi count, no size grade) round-trip
    // through bead.save() cleanly. The certify-beads zod still requires it
    // for numbered grades, so the certification flow itself gates it.
    sizeTier: { type: String, trim: true, index: true },
    state: { type: String, enum: BEAD_STATES, required: true, default: 'certified', index: true },
    locationId: { type: String, required: true, ref: 'Location', index: true },
    custodianUserId: { type: String, ref: 'User' },

    skuId: { type: String, ref: 'SKU' },
    combinationId: { type: String, ref: 'Combination' },
    certificateId: { type: String, ref: 'Certificate' },

    costValue: { type: Number, required: true, min: 0 },
    /** Live sellable price — null when individually-priced and pending. */
    price: { type: Number, min: 0 },
    highValue: { type: Boolean, default: false, index: true },

    reservedForSaleId: { type: String, ref: 'Sale' },
    soldSaleId: { type: String, ref: 'Sale' },
    /** RRTL packed-and-sealed timestamp. Dispatches refuse unpacked beads. */
    packedAt: { type: Date },
    notes: { type: String },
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

BeadSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

// Compound indexes for the most common UI queries.
BeadSchema.index({ state: 1, locationId: 1 })
BeadSchema.index({ mukhi: 1, sizeTier: 1, state: 1 })

export type BeadDoc = HydratedDocument<InferSchemaType<typeof BeadSchema>>

export const Bead: Model<InferSchemaType<typeof BeadSchema>> =
  model<InferSchemaType<typeof BeadSchema>>('Bead', BeadSchema)
