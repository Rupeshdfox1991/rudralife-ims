// ============================================================================
// Combination — a ready-to-sell product built from individual certified beads.
// Covers custom combos, malas, and the named bandhs (Saraswati / Rashtra) that
// have their own SKU + scannable barcode. State machine:
//
//   assembled → sellable → reserved → sold      (happy path)
//                       ↘ broken                (split back into components)
//
// `componentBeadIds` are the beads inside. While assembled/sellable/reserved
// the beads' state is 'recombined' + their `combinationId` points here. On
// break the components flip back to 'sellable' (location decides whether they
// land at Mumbai or stay on-site at the exhibition).
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const COMBINATION_TYPES = ['combination', 'mala', 'saraswati_bandh', 'rashtra_bandh', 'custom']
const COMBINATION_STATES = ['assembled', 'sellable', 'reserved', 'sold', 'broken']

const BrokenInfoSchema = new Schema({
  brokenByUserId: { type: String, required: true, ref: 'User' },
  reason: { type: String, required: true, trim: true },
  at: { type: Date, required: true },
  returnedBeadIds: { type: [String], default: [] },
  soldBeadIds: { type: [String], default: [] },
  pendingBeadIds: { type: [String], default: [] },
}, { _id: false })

const CombinationSchema = new Schema(
  {
    _id: { type: String, default: () => `cmb_${nanoid(10)}` },
    // Unique CMB-YYYY-NNNN — allocated via find-max on the year prefix.
    code: { type: String, required: true, unique: true, trim: true, index: true },
    // RUD-prefixed scannable barcode for products (set on standalone bandhs +
    // custom combinations). Stays put for the life of the product even if its
    // price changes — same identity-vs-pricing rule as individual beads.
    barcode: { type: String, trim: true, index: true, sparse: true },
    skuId: { type: String, ref: 'SKU', index: true },
    title: { type: String, required: true, trim: true },
    type: { type: String, enum: COMBINATION_TYPES, required: true },
    componentBeadIds: { type: [String], default: [], index: true },
    makerUserId: { type: String, ref: 'User' },
    createdByUserId: { type: String, ref: 'User' },
    state: { type: String, enum: COMBINATION_STATES, required: true, default: 'sellable', index: true },
    price: { type: Number, required: true, min: 0 },
    locationId: { type: String, required: true, ref: 'Location', index: true },
    brokenInfo: { type: BrokenInfoSchema },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

CombinationSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type CombinationDoc = HydratedDocument<InferSchemaType<typeof CombinationSchema>>

export const Combination: Model<InferSchemaType<typeof CombinationSchema>> =
  model<InferSchemaType<typeof CombinationSchema>>('Combination', CombinationSchema)
