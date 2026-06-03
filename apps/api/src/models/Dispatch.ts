// ============================================================================
// Dispatch — a shipment of beads + ready products from one location to
// another. State machine:
//
//   dispatched → accepted | partially_accepted | rejected | cancelled
//
// 'cancelled' specifically means Mumbai pulled every item back via Transfer In
// before the recommender could accept — distinct from 'rejected' (recommender
// rejected). 'in_transit' is reserved for future use (no UI driver today).
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const DISPATCH_STATUSES = ['dispatched', 'in_transit', 'partially_accepted', 'accepted', 'rejected', 'cancelled']
const ENTITY_KINDS = ['lot', 'bead', 'combination', 'sku']

const DispatchItemSchema = new Schema({
  kind: { type: String, enum: ENTITY_KINDS, required: true },
  id: { type: String, required: true },
  accepted: { type: Boolean },
  recalled: { type: Boolean },
  note: { type: String, trim: true },
}, { _id: false })

const DispatchSchema = new Schema(
  {
    _id: { type: String, default: () => `dsp_${nanoid(10)}` },
    code: { type: String, required: true, unique: true, trim: true, index: true },
    fromLocationId: { type: String, required: true, ref: 'Location', index: true },
    toLocationId: { type: String, required: true, ref: 'Location', index: true },
    toExhibitionId: { type: String, ref: 'Exhibition', index: true },
    fromExhibitionId: { type: String, ref: 'Exhibition' },
    items: { type: [DispatchItemSchema], default: [] },
    status: { type: String, enum: DISPATCH_STATUSES, required: true, default: 'dispatched', index: true },
    dispatchedByUserId: { type: String, required: true, ref: 'User' },
    dispatchedAt: { type: Date, required: true },
    acceptedByUserId: { type: String, ref: 'User' },
    acceptedAt: { type: Date },
    note: { type: String, trim: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

DispatchSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type DispatchDoc = HydratedDocument<InferSchemaType<typeof DispatchSchema>>

export const Dispatch: Model<InferSchemaType<typeof DispatchSchema>> =
  model<InferSchemaType<typeof DispatchSchema>>('Dispatch', DispatchSchema)
