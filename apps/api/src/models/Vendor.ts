// ============================================================================
// Vendor — Rudraksha suppliers (Nepali, Indonesian, domestic). Code is the
// human-readable identifier the team prints on labels and procurement docs;
// it's auto-allocated server-side when not supplied to keep numbering tight.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const VendorSchema = new Schema(
  {
    _id: { type: String, default: () => `ven_${nanoid(10)}` },
    code: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    name: { type: String, required: true, trim: true },
    contactPerson: { type: String, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, trim: true },
    gstin: { type: String, trim: true, uppercase: true },
    rating: { type: Number, min: 1, max: 5 },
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

VendorSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type VendorDoc = HydratedDocument<InferSchemaType<typeof VendorSchema>>

export const Vendor: Model<InferSchemaType<typeof VendorSchema>> =
  model<InferSchemaType<typeof VendorSchema>>('Vendor', VendorSchema)
