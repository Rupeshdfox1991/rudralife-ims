// ============================================================================
// Feedback — 45-day customer follow-up loop. One row per sale, created at
// billing time inside POST /api/sales. Carries a random token that gates the
// public /feedback/:saleId form so customers can submit without logging in.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const FEEDBACK_STATUSES = ['pending', 'sent', 'positive', 'negative', 'closed']
const ROUTE_KINDS = ['recommender', 'support', 'admin']

const SentRequestSchema = new Schema({
  channel: { type: String, enum: ['whatsapp', 'email'], required: true },
  recipient: { type: String, required: true },
  sentAt: { type: Date, required: true },
  byUserId: { type: String, required: true },
}, { _id: false })

const FeedbackSchema = new Schema(
  {
    _id: { type: String, default: () => `fb_${nanoid(10)}` },
    saleId: { type: String, required: true, ref: 'Sale', unique: true, index: true },
    customerId: { type: String, required: true, ref: 'Customer', index: true },
    recommenderUserId: { type: String, ref: 'User' },
    dueDate: { type: Date, required: true },
    status: { type: String, enum: FEEDBACK_STATUSES, required: true, default: 'pending', index: true },
    sentiment: { type: String, enum: ['positive', 'negative'] },
    rating: { type: Number, min: 1, max: 5 },
    comment: { type: String, trim: true },
    followUpUserId: { type: String, ref: 'User' },
    resolution: { type: String, trim: true },
    channel: { type: String, enum: ['email', 'whatsapp'] },
    respondedAt: { type: Date },
    // Random URL token that gates the public /feedback/:saleId page so the
    // customer can submit without logging in. ~24 random chars; opaque.
    token: { type: String, index: true },
    submittedAt: { type: Date },
    routedToUserId: { type: String, ref: 'User', index: true },
    routedKind: { type: String, enum: ROUTE_KINDS },
    sentRequests: { type: [SentRequestSchema], default: [] },
    respondedByUserId: { type: String, ref: 'User' },
    responseNote: { type: String, trim: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

FeedbackSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type FeedbackDoc = HydratedDocument<InferSchemaType<typeof FeedbackSchema>>

export const Feedback: Model<InferSchemaType<typeof FeedbackSchema>> =
  model<InferSchemaType<typeof FeedbackSchema>>('Feedback', FeedbackSchema)

/** URL-safe random token for the public feedback form. */
export function feedbackToken(): string {
  return nanoid(24)
}

/** Decide who owns a feedback row for follow-up. Recommender if present;
 *  Support fallback; founder/admin last resort. */
export async function resolveFeedbackRoute(
  recommenderUserId: string | undefined,
  UserModel: { findOne: (q: Record<string, unknown>) => Promise<{ _id: string } | null> },
): Promise<{ userId?: string; kind: 'recommender' | 'support' | 'admin' }> {
  if (recommenderUserId) return { userId: recommenderUserId, kind: 'recommender' }
  const support = await UserModel.findOne({ active: true, role: 'support' })
  if (support) return { userId: support._id, kind: 'support' }
  const founder = await UserModel.findOne({ active: true, role: 'founder' })
  if (founder) return { userId: founder._id, kind: 'admin' }
  const admin = await UserModel.findOne({ active: true, role: 'admin' })
  return { userId: admin?._id, kind: 'admin' }
}
