// ============================================================================
// Conversion — write-once ledger of every bead grade re-classification.
// Written by PATCH /api/beads/:id/convert (the existing route handles the
// bead state + SKU swap; this row is the historical entry that the Bead
// Passport reads to render the "Re-graded" timeline event).
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const ConversionSchema = new Schema(
  {
    _id: { type: String, default: () => `cv_${nanoid(10)}` },
    beadId: { type: String, required: true, ref: 'Bead', index: true },
    fromSizeTier: { type: String, trim: true },
    toSizeTier: { type: String, trim: true },
    fromSkuId: { type: String, ref: 'SKU' },
    toSkuId: { type: String, ref: 'SKU' },
    reason: { type: String, required: true, trim: true },
    operatorUserId: { type: String, required: true, ref: 'User', index: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

ConversionSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type ConversionDoc = HydratedDocument<InferSchemaType<typeof ConversionSchema>>

export const Conversion: Model<InferSchemaType<typeof ConversionSchema>> =
  model<InferSchemaType<typeof ConversionSchema>>('Conversion', ConversionSchema)
