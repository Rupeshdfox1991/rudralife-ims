// ============================================================================
// SKU — the catalog / price master. One row per saleable line:
//   • single beads keyed by (mukhi, sizeTier) — Regular 5M, XL 5M, etc.
//   • bandhs / standalone products (Saraswati, Swasthya, …)
//   • combinations (Wealth & Protection, …)
//
// `individuallyPriced` flips the price model: 1 Mukhi / 14 Mukhi are priced
// per bead by the super admin (diameter/spec), so the SKU only carries an
// indicative basePrice that the Bead.price actually overrides at sale time.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const CATEGORIES = ['single', 'combination', 'mala', 'bandh', 'loose']

const SKUSchema = new Schema(
  {
    _id: { type: String, default: () => `sku_${nanoid(10)}` },
    sku: { type: String, required: true, trim: true, uppercase: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    category: { type: String, enum: CATEGORIES, required: true, index: true },
    mukhi: { type: Number, min: 1 },
    // For named varieties (Ganesh, Gaurishankar, Trijuti, Sawar) — alternative
    // to mukhi as the single-bead identity.
    varietyName: { type: String, trim: true },
    sizeTier: { type: String, trim: true },
    basePrice: { type: Number, required: true, min: 0 },
    individuallyPriced: { type: Boolean, default: false },
    currency: { type: String, default: 'INR' },
    active: { type: Boolean, default: true, index: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

SKUSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

// Composite uniqueness for single-bead SKUs so a 5M-Regular row can't be
// duplicated. Named varieties (Ganesh, Gaurishankar) carry no mukhi+sizeTier
// but DO carry varietyName — so adding varietyName to the index lets multiple
// named varieties coexist without colliding on (null, null). Bandh / combination
// rows are excluded entirely by the partial filter.
SKUSchema.index(
  { mukhi: 1, sizeTier: 1, varietyName: 1 },
  { unique: true, partialFilterExpression: { category: 'single' } },
)

export type SKUDoc = HydratedDocument<InferSchemaType<typeof SKUSchema>>

export const SKU: Model<InferSchemaType<typeof SKUSchema>> =
  model<InferSchemaType<typeof SKUSchema>>('SKU', SKUSchema)
