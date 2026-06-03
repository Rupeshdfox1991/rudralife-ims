// ============================================================================
// Exhibition — a single multi-day off-site selling event (e.g. Pune Spiritual
// Expo). Has its own Location (the on-site store) + rostered team + per-
// recommender secret passwords that gate stock acceptance and bill edits/
// returns. Status drives the closed-exhibition lock that prevents new bills /
// edits / returns while the event is closed.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const EXHIBITION_STATUSES = ['planned', 'active', 'closing', 'closed']

const OtherRoleSchema = new Schema({
  role: { type: String, required: true, trim: true },
  userIds: { type: [String], default: [] },
}, { _id: false })

const RecommenderCodeSchema = new Schema({
  userId: { type: String, required: true, ref: 'User' },
  code: { type: String, required: true, trim: true },
}, { _id: false })

const ExhibitionSchema = new Schema(
  {
    _id: { type: String, default: () => `exh_${nanoid(10)}` },
    code: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    venue: { type: String, trim: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: EXHIBITION_STATUSES, required: true, default: 'planned', index: true },
    locationId: { type: String, required: true, ref: 'Location', index: true },

    // Rostered team — multi-person per role.
    recommenderUserIds: { type: [String], default: [] },
    accountantUserIds: { type: [String], default: [] },
    malaMakerUserIds: { type: [String], default: [] },
    helperUserIds: { type: [String], default: [] },
    otherRoles: { type: [OtherRoleSchema], default: [] },

    // Per-recommender secret passwords (super admin sets).
    recommenderCodes: { type: [RecommenderCodeSchema], default: [] },

    closedAt: { type: Date },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

ExhibitionSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type ExhibitionDoc = HydratedDocument<InferSchemaType<typeof ExhibitionSchema>>

export const Exhibition: Model<InferSchemaType<typeof ExhibitionSchema>> =
  model<InferSchemaType<typeof ExhibitionSchema>>('Exhibition', ExhibitionSchema)
