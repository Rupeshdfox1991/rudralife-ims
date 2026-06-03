// ============================================================================
// ImportBatch — wholesale-undoable legacy CSV import audit row. Every Customer
// or Bead created by a bulk import is tagged with `importBatchId`, so the
// founder can revert a bad import in one click (cascade-delete every tagged
// row). The batch itself is kept after revert (status: 'reverted') so the
// audit trail survives.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const ImportBatchSchema = new Schema(
  {
    _id: { type: String, default: () => `imp_${nanoid(10)}` },
    kind: { type: String, enum: ['customers', 'beads'], required: true, index: true },
    sourceFileName: { type: String, trim: true },
    rowCount: { type: Number, required: true, min: 0 },
    skippedCount: { type: Number, required: true, min: 0, default: 0 },
    importedAt: { type: Date, required: true, default: () => new Date() },
    importedByUserId: { type: String, required: true, ref: 'User' },
    status: { type: String, enum: ['completed', 'reverted'], required: true, default: 'completed', index: true },
    revertedAt: { type: Date },
    revertedByUserId: { type: String, ref: 'User' },
    issues: { type: [String], default: [] },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => { delete ret.__v; return ret },
    },
  },
)

ImportBatchSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type ImportBatchDoc = HydratedDocument<InferSchemaType<typeof ImportBatchSchema>>

export const ImportBatch: Model<InferSchemaType<typeof ImportBatchSchema>> =
  model<InferSchemaType<typeof ImportBatchSchema>>('ImportBatch', ImportBatchSchema)
