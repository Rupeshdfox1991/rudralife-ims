// ============================================================================
// LabBatch — a unit of work received at RRTL. A lab member claims it and
// the batch locks to them; others can't work on it. RRTL-YYYY-BNN coded.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const LabBatchSchema = new Schema(
  {
    _id: { type: String, default: () => `lb_${nanoid(10)}` },
    code: { type: String, required: true, unique: true, trim: true, index: true },
    source: { type: String, required: true, trim: true },
    // Mirrors TestingRequest.founderPriority so the lab queue can sort + badge
    // without joining back to the request row.
    founderPriority: { type: Boolean, default: false },
    claimedByUserId: { type: String, ref: 'User', index: true },
    claimedAt: { type: Date },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

LabBatchSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type LabBatchDoc = HydratedDocument<InferSchemaType<typeof LabBatchSchema>>

export const LabBatch: Model<InferSchemaType<typeof LabBatchSchema>> =
  model<InferSchemaType<typeof LabBatchSchema>>('LabBatch', LabBatchSchema)
