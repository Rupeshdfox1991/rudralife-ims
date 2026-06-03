// ============================================================================
// Sale — invoice or credit-note. Embeds Payment[], ShipmentEvent[],
// SaleNotification[], SaleEdit[], SaleLine[] because they only ever live with
// the sale and are queried as a unit. Bill numbers (BILL-MUM-NNNN /
// BILL-WEB-NNNN / BILL-<exhCodeTail>-NNNN / CN-...) are allocated by route
// handlers using find-max on the matching prefix.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'
import type {
  EntityKind, SaleChannel, SaleKind, SaleStatus,
  PaymentMode, PaymentStatus, ShipmentStatus,
} from '@rudralife/shared/types'

const ENTITY_KINDS: (EntityKind | 'sku')[] = ['lot', 'bead', 'combination', 'sku']
const PAYMENT_MODES: PaymentMode[] = ['cash', 'upi', 'cheque', 'card', 'credit', 'razorpay', 'paypal', 'bank_transfer']
const PAYMENT_STATUSES: PaymentStatus[] = ['pending', 'cleared', 'bounced']
const SHIPMENT_STATUSES: ShipmentStatus[] = ['packed', 'shipped', 'delivered']
const SALE_KINDS: SaleKind[] = ['invoice', 'credit_note']
const SALE_CHANNELS: SaleChannel[] = ['walk_in', 'website', 'exhibition']
const SALE_STATUSES: SaleStatus[] = ['draft', 'finalized', 'edited', 'void']

// --- Embedded subdocs -------------------------------------------------------

const AddressSubSchema = new Schema({
  line1: String, line2: String, city: String, state: String, pincode: String, country: String,
}, { _id: false })

const SaleLineSchema = new Schema({
  id: { type: String, default: () => `sl_${nanoid(10)}` },
  refKind: { type: String, enum: ENTITY_KINDS, required: true },
  refId: { type: String, required: true },
  title: { type: String, required: true },
  mukhi: { type: Number },
  qty: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  discount: { type: Number, default: 0, min: 0 },
  lineTotal: { type: Number, required: true, min: 0 },
}, { _id: false })

const PaymentSchema = new Schema({
  id: { type: String, default: () => `pay_${nanoid(10)}` },
  saleId: { type: String, required: true },
  mode: { type: String, enum: PAYMENT_MODES, required: true },
  amount: { type: Number, required: true, min: 0 },
  chequeNo: { type: String },
  chequeDate: { type: Date },
  depositDate: { type: Date },
  gatewayRef: { type: String },
  status: { type: String, enum: PAYMENT_STATUSES, required: true, default: 'cleared' },
  receivedAt: { type: Date, required: true, default: () => new Date() },
}, { _id: false })

const SaleEditSchema = new Schema({
  at: { type: Date, required: true },
  byUserId: { type: String, required: true },
  approvedByUserId: { type: String, required: true },
  reason: { type: String, required: true },
  before: { type: Schema.Types.Mixed },
  after: { type: Schema.Types.Mixed },
}, { _id: false })

const NotificationSchema = new Schema({
  channel: { type: String, enum: ['whatsapp', 'email'], required: true },
  recipient: { type: String, required: true },
  sentAt: { type: Date, required: true },
  byUserId: { type: String, required: true },
}, { _id: false })

const ShipmentEventSchema = new Schema({
  status: { type: String, enum: SHIPMENT_STATUSES, required: true },
  at: { type: Date, required: true },
  byUserId: { type: String, required: true },
  note: { type: String },
  notifications: { type: [NotificationSchema], default: [] },
}, { _id: false })

const CustomerSnapshotSchema = new Schema({
  name: { type: String, required: true },
  phone: { type: String, required: true },
  email: { type: String },
  gotra: { type: String },
  billingAddress: { type: AddressSubSchema },
  shippingAddress: { type: AddressSubSchema },
}, { _id: false })

// --- Sale -------------------------------------------------------------------

const SaleSchema = new Schema(
  {
    _id: { type: String, default: () => `sale_${nanoid(10)}` },
    billNo: { type: String, required: true, unique: true, trim: true, uppercase: true, index: true },
    kind: { type: String, enum: SALE_KINDS, required: true, default: 'invoice', index: true },
    relatedSaleId: { type: String, ref: 'Sale' },
    channel: { type: String, enum: SALE_CHANNELS, required: true, index: true },

    websiteOrderId: { type: String, trim: true },
    logisticsProvider: { type: String, trim: true },
    trackingNumber: { type: String, trim: true },
    expectedDeliveryDate: { type: Date },
    shipmentEvents: { type: [ShipmentEventSchema], default: [] },

    exhibitionId: { type: String, ref: 'Exhibition', index: true },
    customerId: { type: String, required: true, ref: 'Customer', index: true },
    customerSnapshot: { type: CustomerSnapshotSchema },

    recommenderUserId: { type: String, ref: 'User', index: true },
    accountantUserId: { type: String, ref: 'User' },

    lines: { type: [SaleLineSchema], default: [] },
    subtotal: { type: Number, required: true, min: 0 },
    discountTotal: { type: Number, default: 0, min: 0 },
    shippingCost: { type: Number, default: 0, min: 0 },
    shippingScope: { type: String, enum: ['domestic', 'international'] },
    grandTotal: { type: Number, required: true, min: 0 },
    paidTotal: { type: Number, default: 0, min: 0 },
    dueTotal: { type: Number, default: 0, min: 0 },

    status: { type: String, enum: SALE_STATUSES, required: true, default: 'finalized', index: true },
    payments: { type: [PaymentSchema], default: [] },
    editLog: { type: [SaleEditSchema], default: [] },
    notifications: { type: [NotificationSchema], default: [] },

    finalizedAt: { type: Date },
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

SaleSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

// Useful index for the "open dues" / "recent bills" dashboards.
SaleSchema.index({ kind: 1, status: 1, createdAt: -1 })

export type SaleDoc = HydratedDocument<InferSchemaType<typeof SaleSchema>>

export const Sale: Model<InferSchemaType<typeof SaleSchema>> =
  model<InferSchemaType<typeof SaleSchema>>('Sale', SaleSchema)
