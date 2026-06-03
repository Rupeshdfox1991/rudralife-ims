// ============================================================================
// Location — every physical place stock can live: founder vault, warehouse,
// retail outpost, inspection bay, lab, exhibition store, in-transit. Roster
// arrays follow the same shape as Exhibition team rosters so the front-end's
// store-team UI plugs in unchanged.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'
import type { LocationType } from '@rudralife/shared/types'

const LOCATION_TYPES: LocationType[] = [
  'founder_store', 'warehouse', 'retail_store', 'lab',
  'inspection', 'exhibition', 'transit',
]

const RecommenderCodeSchema = new Schema(
  {
    userId: { type: String, required: true, ref: 'User' },
    code: { type: String, required: true },
  },
  { _id: false },
)

const LocationSchema = new Schema(
  {
    _id: { type: String, default: () => `loc_${nanoid(10)}` },
    code: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: LOCATION_TYPES, required: true },
    city: { type: String, trim: true },

    custodianUserId: { type: String, ref: 'User' },
    isHighValueVault: { type: Boolean, default: false },
    /** Only set when type === 'exhibition'. */
    exhibitionId: { type: String, ref: 'Exhibition' },

    // Roster — same shape as Exhibition.
    recommenderUserIds: { type: [String], default: [] },
    accountantUserIds: { type: [String], default: [] },
    malaMakerUserIds: { type: [String], default: [] },
    helperUserIds: { type: [String], default: [] },
    recommenderCodes: { type: [RecommenderCodeSchema], default: [] },

    active: { type: Boolean, default: true, index: true },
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

LocationSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type LocationDoc = HydratedDocument<InferSchemaType<typeof LocationSchema>>

export const Location: Model<InferSchemaType<typeof LocationSchema>> =
  model<InferSchemaType<typeof LocationSchema>>('Location', LocationSchema)
