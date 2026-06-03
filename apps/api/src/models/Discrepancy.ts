// ============================================================================
// Discrepancy — a missing / broken / damaged bead report. Mandatory reason
// (compliance) + optional photo evidence (mandatory for broken/damaged on the
// client side; the API stays schema-permissive so the UI can evolve). On
// create the bead's state flips to 'missing' or 'broken' and a Movement row
// is written. Approval by super admin closes the loop with `approvedByUserId`
// + `resolvedAt` stamped.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const DISCREPANCY_TYPES = ['missing', 'broken', 'damaged']
const DISCREPANCY_STATUSES = ['open', 'approved', 'resolved', 'written_off']

const DiscrepancySchema = new Schema(
  {
    _id: { type: String, default: () => `disc_${nanoid(10)}` },
    beadId: { type: String, required: true, ref: 'Bead', index: true },
    type: { type: String, enum: DISCREPANCY_TYPES, required: true, index: true },
    reason: { type: String, required: true, trim: true },
    imageUrls: { type: [String], default: [] },
    responsibleUserId: { type: String, ref: 'User' },
    locationId: { type: String, ref: 'Location', index: true },
    exhibitionId: { type: String, ref: 'Exhibition', index: true },
    status: { type: String, enum: DISCREPANCY_STATUSES, required: true, default: 'open', index: true },
    reportedByUserId: { type: String, required: true, ref: 'User', index: true },
    approvedByUserId: { type: String, ref: 'User' },
    resolutionNote: { type: String, trim: true },
    resolvedAt: { type: Date },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

DiscrepancySchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type DiscrepancyDoc = HydratedDocument<InferSchemaType<typeof DiscrepancySchema>>

export const Discrepancy: Model<InferSchemaType<typeof DiscrepancySchema>> =
  model<InferSchemaType<typeof DiscrepancySchema>>('Discrepancy', DiscrepancySchema)
