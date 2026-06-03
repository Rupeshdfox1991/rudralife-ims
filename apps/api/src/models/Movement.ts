// ============================================================================
// Movement — the inventory-side audit ledger. Every state/location change on
// a lot, bead, or combination writes a row here. Bead Passport, Reconciliation,
// and the Bead Movements report all read this collection.
//
// Frozen, append-only — there is no update/delete route. Writes happen as a
// side-effect of the relevant repo action (transferLot, certifyBeads, etc.).
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'
import type { EntityKind, MovementType } from '@rudralife/shared/types'

const ENTITY_KINDS: EntityKind[] = ['lot', 'bead', 'combination']
const MOVEMENT_TYPES: MovementType[] = [
  'inward', 'inspection', 'lab_intake', 'certified', 'productized',
  'transfer', 'custody_change', 'dispatch', 'accept', 'state_change',
  'reserve', 'sale', 'return', 'conversion', 'combine', 'break',
  'repack', 'discrepancy', 'adjustment',
]

const MovementSchema = new Schema(
  {
    _id: { type: String, default: () => `mv_${nanoid(10)}` },
    entityKind: { type: String, enum: ENTITY_KINDS, required: true, index: true },
    entityId: { type: String, required: true, index: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true, index: true },

    fromLocationId: { type: String, ref: 'Location' },
    toLocationId: { type: String, ref: 'Location' },
    fromState: { type: String },
    toState: { type: String },

    byUserId: { type: String, required: true, ref: 'User' },
    approvedByUserId: { type: String, ref: 'User' },
    barcodeScanned: { type: Boolean },
    reason: { type: String },
    note: { type: String },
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

MovementSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

// Compound index for the Bead Passport timeline query (per-entity, chronological).
MovementSchema.index({ entityKind: 1, entityId: 1, createdAt: -1 })

export type MovementDoc = HydratedDocument<InferSchemaType<typeof MovementSchema>>

export const Movement: Model<InferSchemaType<typeof MovementSchema>> =
  model<InferSchemaType<typeof MovementSchema>>('Movement', MovementSchema)
