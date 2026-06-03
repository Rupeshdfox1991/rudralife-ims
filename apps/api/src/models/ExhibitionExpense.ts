// ============================================================================
// ExhibitionExpense — per-event spend by category (online/offline marketing,
// pandit dakshina, decoration, travel, hotel, food, misc). Optional comment
// for context. Audit fields capture who entered and last edited each row.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const EXPENSE_CATEGORIES = [
  'online_marketing',
  'offline_marketing',
  'pandit_dakshina',
  'decoration',
  'travelling',
  'hotel_stay',
  'food',
  'miscellaneous',
]

const ExhibitionExpenseSchema = new Schema(
  {
    _id: { type: String, default: () => `exp_${nanoid(10)}` },
    exhibitionId: { type: String, required: true, ref: 'Exhibition', index: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    comment: { type: String, trim: true },
    enteredByUserId: { type: String, required: true, ref: 'User' },
    updatedByUserId: { type: String, ref: 'User' },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

ExhibitionExpenseSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type ExhibitionExpenseDoc = HydratedDocument<InferSchemaType<typeof ExhibitionExpenseSchema>>

export const ExhibitionExpense: Model<InferSchemaType<typeof ExhibitionExpenseSchema>> =
  model<InferSchemaType<typeof ExhibitionExpenseSchema>>('ExhibitionExpense', ExhibitionExpenseSchema)
