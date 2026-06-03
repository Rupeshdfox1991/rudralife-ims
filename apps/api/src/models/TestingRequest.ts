// ============================================================================
// TestingRequest — store raises a request to send NT lot-portions to RRTL for
// certification testing (skipping visual inspection). REQ-YYYY-NNNN coded.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const TestingRequestSchema = new Schema(
  {
    _id: { type: String, default: () => `req_${nanoid(10)}` },
    code: { type: String, required: true, unique: true, trim: true, index: true },
    sourceLocationId: { type: String, required: true, ref: 'Location', index: true },
    requestedByUserId: { type: String, required: true, ref: 'User' },
    priority: { type: String, enum: ['high', 'medium', 'low'], required: true, default: 'medium' },
    // True when the requester's primary role is founder — the lab queue surfaces
    // these with a crown badge and ranks them above regular high-priority work.
    founderPriority: { type: Boolean, default: false },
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

TestingRequestSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type TestingRequestDoc = HydratedDocument<InferSchemaType<typeof TestingRequestSchema>>

export const TestingRequest: Model<InferSchemaType<typeof TestingRequestSchema>> =
  model<InferSchemaType<typeof TestingRequestSchema>>('TestingRequest', TestingRequestSchema)
