// ============================================================================
// InspectionRequest — store raises a request to visually inspect specific NT
// lot-portions before they go to RRTL. INSP-YYYY-NNNN coded.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const InspectionRequestSchema = new Schema(
  {
    _id: { type: String, default: () => `insp_${nanoid(10)}` },
    code: { type: String, required: true, unique: true, trim: true, index: true },
    sourceLocationId: { type: String, required: true, ref: 'Location', index: true },
    requestedByUserId: { type: String, required: true, ref: 'User' },
    notes: { type: String, trim: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

InspectionRequestSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type InspectionRequestDoc = HydratedDocument<InferSchemaType<typeof InspectionRequestSchema>>

export const InspectionRequest: Model<InferSchemaType<typeof InspectionRequestSchema>> =
  model<InferSchemaType<typeof InspectionRequestSchema>>('InspectionRequest', InspectionRequestSchema)
