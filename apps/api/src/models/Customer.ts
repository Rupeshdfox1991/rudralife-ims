// ============================================================================
// Customer — master record for everyone who buys a Rudraksha. Phone is the
// natural key the team uses to look people up (lookup by digit-tail at POS),
// so it's indexed but NOT unique — a single phone may belong to multiple family
// members in some households and the team disambiguates manually.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const AddressSchema = new Schema(
  {
    line1: { type: String, trim: true },
    line2: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    pincode: { type: String, trim: true },
    country: { type: String, trim: true, default: 'India' },
  },
  { _id: false },
)

const CustomerSchema = new Schema(
  {
    _id: { type: String, default: () => `cust_${nanoid(10)}` },
    importBatchId: { type: String },

    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true, index: true },
    /** Digits-only mirror of `phone` — auto-maintained by the pre-save hook so
     *  POS phone-tail searches + duplicate detection can match cleanly even
     *  when the display value has +91 / spaces / dashes. */
    phoneDigits: { type: String, index: true },
    email: { type: String, trim: true, lowercase: true, index: true },
    city: { type: String, trim: true },
    gender: { type: String, enum: ['male', 'female', 'other'] },
    dob: { type: Date },
    gotra: { type: String, trim: true },
    billingAddress: { type: AddressSchema },
    shippingAddress: { type: AddressSchema },
    spiritualPreferences: { type: [String], default: [] },
    recommenderUserId: { type: String, ref: 'User' },
    tags: { type: [String], default: [] },
    notes: { type: String },

    updatedByUserId: { type: String, ref: 'User' },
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

CustomerSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

// Keep `phoneDigits` in lockstep with `phone` on every write — covers .create,
// .save, and findOneAndUpdate / updateOne via the matching middleware below.
CustomerSchema.pre('save', function (next) {
  if (this.isModified('phone') && this.phone) {
    this.phoneDigits = this.phone.replace(/\D/g, '')
  }
  next()
})
CustomerSchema.pre(['findOneAndUpdate', 'updateOne'] as any, function (next) {
  const update = (this as any).getUpdate?.()
  if (update && typeof update === 'object' && 'phone' in update && typeof update.phone === 'string') {
    update.phoneDigits = update.phone.replace(/\D/g, '')
    ;(this as any).setUpdate(update)
  }
  next()
})

// Phone-tail search index — the POS "type the last 4 digits" pattern. Compound
// with name for the common "search by 'iyer' or '76655'" use case.
CustomerSchema.index({ name: 1 })

export type CustomerDoc = HydratedDocument<InferSchemaType<typeof CustomerSchema>>

export const Customer: Model<InferSchemaType<typeof CustomerSchema>> =
  model<InferSchemaType<typeof CustomerSchema>>('Customer', CustomerSchema)
