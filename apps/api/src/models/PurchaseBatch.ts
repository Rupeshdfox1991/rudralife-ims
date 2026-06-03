// ============================================================================
// PurchaseBatch — a vendor shipment of raw (non-tested) Rudraksha. Each batch
// contains one or more Lots (each lot = a single Mukhi grade from this batch).
// batchCode is the human-readable identifier the team prints on procurement
// docs (`INW-2026-0001`). totalValue mirrors sum(lot.purchasePrice).
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const PurchaseBatchSchema = new Schema(
  {
    _id: { type: String, default: () => `batch_${nanoid(10)}` },
    batchCode: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },

    vendorId: { type: String, required: true, ref: 'Vendor', index: true },
    receivedByUserId: { type: String, required: true, ref: 'User' },
    /** Empty string when lots are split across multiple stores. */
    locationId: { type: String, ref: 'Location', default: '' },
    receivedAt: { type: Date, required: true, default: () => new Date() },

    totalValue: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ['INR'], required: true, default: 'INR' },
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

PurchaseBatchSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type PurchaseBatchDoc = HydratedDocument<InferSchemaType<typeof PurchaseBatchSchema>>

export const PurchaseBatch: Model<InferSchemaType<typeof PurchaseBatchSchema>> =
  model<InferSchemaType<typeof PurchaseBatchSchema>>('PurchaseBatch', PurchaseBatchSchema)
