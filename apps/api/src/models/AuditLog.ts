// ============================================================================
// AuditLog — every meaningful action by the team (bill edit, dispatch, perm
// change, etc.). Append-only; the Audit Log page reads this collection with
// time-range + action filters.
//
// Distinct from Movement (which is inventory-only) — AuditLog is the broader
// "who did what when" ledger spanning sales, customers, locations, users…
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const AuditLogSchema = new Schema(
  {
    _id: { type: String, default: () => `aud_${nanoid(10)}` },
    actorUserId: { type: String, required: true, ref: 'User', index: true },
    /** dotted-namespace action — e.g. `bead.convert`, `sale.edit`, `vendor.delete`. */
    action: { type: String, required: true, trim: true, index: true },
    entityKind: { type: String, required: true, trim: true, index: true },
    entityId: { type: String, required: true, index: true },
    reason: { type: String },
    approvalUsed: { type: Boolean },
    meta: { type: Schema.Types.Mixed },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: false },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v
        return ret
      },
    },
  },
)

AuditLogSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

// Per-entity lookup index for the Bead Passport drill-in.
AuditLogSchema.index({ entityKind: 1, entityId: 1, createdAt: -1 })

export type AuditLogDoc = HydratedDocument<InferSchemaType<typeof AuditLogSchema>>

export const AuditLog: Model<InferSchemaType<typeof AuditLogSchema>> =
  model<InferSchemaType<typeof AuditLogSchema>>('AuditLog', AuditLogSchema)
