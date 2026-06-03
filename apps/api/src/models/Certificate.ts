// ============================================================================
// Certificate — RRTL test record + the printable card data + lab images.
// Embedded params follow the certificate card schema the client uses on their
// pre-printed cards. Images are data URLs in dev; production swaps to a CDN /
// blob-store URL via the same field.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'

const CertificateParamsSchema = new Schema(
  {
    productName: { type: String, trim: true },
    faces: { type: Number, min: 1 },
    origin: { type: String, trim: true },
    weightGrams: { type: Number, min: 0 },
    diameterMm: { type: Number, min: 0 },
    specifications: { type: String },
  },
  { _id: false },
)

const CertificateSchema = new Schema(
  {
    _id: { type: String, default: () => `cert_${nanoid(10)}` },
    certNo: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    beadId: { type: String, required: true, ref: 'Bead', index: true },
    issuedByUserId: { type: String, required: true, ref: 'User' },
    issuedAt: { type: Date, required: true, default: () => new Date() },
    testedAt: { type: Date, required: true, default: () => new Date() },
    params: { type: CertificateParamsSchema, default: () => ({}) },
    realImageUrls: { type: [String], default: [] },
    xrayImageUrls: { type: [String], default: [] },
    pdfDataUrl: { type: String },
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

CertificateSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

export type CertificateDoc = HydratedDocument<InferSchemaType<typeof CertificateSchema>>

export const Certificate: Model<InferSchemaType<typeof CertificateSchema>> =
  model<InferSchemaType<typeof CertificateSchema>>('Certificate', CertificateSchema)
