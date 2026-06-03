// ============================================================================
// SizeGrade — configurable saleable grades (Small / Regular / Large / XL /
// Super XL). `name` is the human label used everywhere; `code` is the barcode
// segment baked into every bead's RUD…M<code>YYYYMM<seq> identifier.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const SizeGradeSchema = new Schema(
  {
    _id: { type: String, default: () => `grade_${nanoid(10)}` },
    name: { type: String, required: true, trim: true, unique: true, index: true },
    code: { type: String, required: true, trim: true, uppercase: true, unique: true, index: true },
    order: { type: Number, required: true, default: 0 },
    active: { type: Boolean, required: true, default: true, index: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

SizeGradeSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type SizeGradeDoc = HydratedDocument<InferSchemaType<typeof SizeGradeSchema>>

export const SizeGrade: Model<InferSchemaType<typeof SizeGradeSchema>> =
  model<InferSchemaType<typeof SizeGradeSchema>>('SizeGrade', SizeGradeSchema)
