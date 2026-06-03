// ============================================================================
// Rudralife IMS — Domain Model
// Single source of truth for every entity in the Rudraksha lifecycle platform.
// String-literal unions are used for enums so records serialize cleanly to JSON
// (local-first store today, Postgres/Supabase tomorrow — same shapes).
// ============================================================================

export type ID = string
export type ISODate = string // ISO-8601, stored in UTC, displayed in Asia/Kolkata

// ---------------------------------------------------------------------------
// People & access
// ---------------------------------------------------------------------------
export type Role =
  | 'founder'
  | 'admin'
  | 'warehouse_manager'
  | 'store_team'
  | 'inspection_team'
  | 'lab_team'
  | 'recommender'
  | 'accountant'
  | 'mala_maker'
  | 'support'

export interface User {
  id: ID
  name: string
  email: string
  phone?: string
  role: Role
  /** Secondary roles the user also performs (e.g. founder who also pitches as a recommender). */
  additionalRoles?: Role[]
  active: boolean
  /** Exhibitions this user is assigned to (recommender/accountant/helper/maker). */
  exhibitionIds?: ID[]
  /** Recommender approval PIN used to authorise bill edits / discrepancies. */
  secretCode?: string
  avatarColor?: string
  /** Extra permissions granted on top of the role's default set (additive). */
  extraPermissions?: string[]
  /** Permissions revoked from the role's default set (subtractive). */
  revokedPermissions?: string[]
  /** Soft delete — set by super admin; user vanishes from default reads, audit/FK refs preserved. */
  deletedAt?: ISODate
  deletedByUserId?: ID
  createdAt: ISODate
}

// ---------------------------------------------------------------------------
// Vendors & locations
// ---------------------------------------------------------------------------
export interface Vendor {
  id: ID
  code: string // unique vendor code (VND-001) for inventory identification/labelling
  name: string
  contactPerson?: string
  phone?: string
  email?: string
  address?: string
  gstin?: string
  rating?: number // 1..5
  notes?: string
  createdAt: ISODate
}

export type LocationType =
  | 'founder_store' // founder-controlled premium vault (e.g. Store T)
  | 'warehouse' // e.g. Store S
  | 'retail_store' // e.g. Mumbai, Delhi
  | 'lab' // RRTL
  | 'inspection' // visual inspection bay
  | 'exhibition' // temporary exhibition store
  | 'transit' // in-transit between locations

export interface Location {
  id: ID
  code: string // T, S, MUM, DEL, RRTL, EXH-...
  name: string
  type: LocationType
  city?: string
  custodianUserId?: ID
  isHighValueVault?: boolean // 14 Mukhi+ stays under founder possession
  exhibitionId?: ID // set when type === 'exhibition'
  /** Recommenders on this store's team — used by retail_store outposts (Delhi,
   * Bangalore…) where Mumbai dispatches stock and the store recommender accepts
   * inward + sells. Empty / undefined for Mumbai (source) and non-store types. */
  recommenderUserIds?: ID[]
  /** Accountants assigned to the store — they ring bills on the store POS. */
  accountantUserIds?: ID[]
  /** Mala makers assigned to this store (or to Mumbai's HQ workshop). Mirrors
   *  the Exhibition roster pattern. Drives the Report-broken-bead "responsible"
   *  dropdown and which stores show up in the maker's Stores nav. */
  malaMakerUserIds?: ID[]
  /** Helpers / support team rostered at this store. Free-form additional roster
   *  to mirror the Exhibition shape. */
  helperUserIds?: ID[]
  /** Per-recommender secret password for this store — mirrors the exhibition
   * pattern. Gates inward acceptance and (future) bill edits / returns. */
  recommenderCodes?: RecommenderCode[]
  active: boolean
  createdAt: ISODate
}

// ---------------------------------------------------------------------------
// Procurement — bulk lots (pre-certification)
// Beads arrive in bulk by Mukhi. They are quantities, not yet unique assets.
// ---------------------------------------------------------------------------
export type Mukhi = number // 1..21 (and beyond for rare/special)

export interface PurchaseBatch {
  id: ID
  batchCode: string // INW-2026-0001
  vendorId: ID
  receivedByUserId: ID
  locationId: ID
  receivedAt: ISODate
  totalValue: number // INR procurement value of the whole batch
  currency: 'INR'
  notes?: string
  createdAt: ISODate
}

/** Lot state machine — bulk inventory before individual identities exist. */
export type LotState =
  | 'uninspected'
  | 'visually_inspected'
  | 'rejected'
  | 'vendor_return'
  | 'sent_to_lab'
  | 'partially_certified'
  | 'consumed'

export type TestPriority = 'high' | 'medium' | 'low'

export interface Lot {
  id: ID
  lotCode: string // LOT-2026-0001
  batchId: ID
  vendorId: ID
  /** A lot is identified by EITHER a Mukhi count OR a named variety
   *  (Ganesh, Gaurishankar, Trijuti, Sawar). Exactly one is set. */
  mukhi?: Mukhi
  varietyName?: string
  quantity: number // remaining quantity in this lot
  initialQuantity: number
  purchasePrice: number // total INR purchase price paid for this lot
  state: LotState
  locationId: ID
  custodianUserId?: ID
  /** Set when a store sends this NT lot to RRTL for testing. */
  testPriority?: TestPriority
  sentFromLocationId?: ID // the Store (T/S) that requested testing
  /** Parent purchased lot this portion was split from at inspection (lineage roll-up). */
  sourceLotId?: ID
  /** The multi-lot RRTL testing request this lot-portion belongs to (direct store → RRTL send). */
  testRequestId?: ID
  /** The visual-inspection request this lot-portion belongs to (store → inspection bay). */
  inspectionRequestId?: ID
  /** Inspector who last processed this lot-portion at visual inspection (per-person tagging). */
  inspectedByUserId?: ID
  /** RRTL member who rejected this portion (product return tagging). */
  rejectedByUserId?: ID
  /** Date a bead in this portion was rejected during RRTL testing (auto-stamped) — admin record. */
  rejectedAt?: ISODate
  /** The RRTL lab batch this lot belongs to once at the lab (claim/lock unit). */
  labBatchId?: ID
  /** NT state the lot held before it was sent to the lab — restored if RRTL rejects the request. */
  preLabState?: LotState
  /** For rejected lots, which stage rejected it: visual inspection vs RRTL testing. */
  rejectStage?: 'visual' | 'rrtl'
  createdAt: ISODate
}

/** A store-raised request to test specific NT lot-portions at RRTL (one or many lots/vendors). */
export interface TestingRequest {
  id: ID
  code: string // REQ-2026-0001
  sourceLocationId: ID // the Store (T/S) that raised the request
  requestedByUserId: ID
  priority: TestPriority
  /** True when the requester is the founder — lab queue surfaces a crown badge
   *  and ranks above regular high-priority work. */
  founderPriority?: boolean
  notes?: string
  createdAt: ISODate
}

/** A batch of work received at RRTL — a lab member claims it and it locks to them. */
export interface LabBatch {
  id: ID
  code: string // RRTL-2026-B01
  source: string // where it came from, e.g. "Store T (founder)", "Store S", "Store S inspection"
  /** Mirrors TestingRequest.founderPriority so queue rendering doesn't need a join. */
  founderPriority?: boolean
  claimedByUserId?: ID
  claimedAt?: ISODate
  createdAt: ISODate
}

/** A store-raised request to visually inspect specific NT lot-portions (one or many lots/vendors). */
export interface InspectionRequest {
  id: ID
  code: string // INSP-2026-0001
  sourceLocationId: ID // the Store (T/S) that raised the request
  requestedByUserId: ID
  notes?: string
  createdAt: ISODate
}

// ---------------------------------------------------------------------------
// Certification — RRTL lab
// ---------------------------------------------------------------------------
export interface CertificateParams {
  weightGrams?: number
  diameterMm?: number
  origin?: string // Nepal / Indonesia / India
  authentication?: string // botanical species, e.g. "Elaeocarpus Ganitrus Roxb"
  shape?: string // round / oval / flat / three lobes …
  compartment?: string // internal compartments / chambers observed
  specifications?: string // free-text spec notes (e.g. "D:37.9mm X:7")
  productName?: string // saleable product name, e.g. "1 Mukhi Large"
  faces?: number // confirmed mukhi count
  authenticity?: 'genuine' | 'doubtful'
  xrayObservations?: string
  remarks?: string
}

export interface Certificate {
  id: ID
  certNo: string // RRTL-2026-00001
  beadId: ID
  issuedByUserId: ID
  issuedAt: ISODate
  testedAt: ISODate // date the RRTL member completed testing this bead (auto-stamped) — admin record
  params: CertificateParams
  realImageUrls: string[]
  xrayImageUrls: string[]
  pdfDataUrl?: string // generated certificate PDF (data URL in local mode)
}

// ---------------------------------------------------------------------------
// Beads — unique certified assets (the heart of the system)
// ---------------------------------------------------------------------------
// Size grade name — values come from the configurable Size Grade master (below).
export type SizeTier = string

/** Configurable size-grade master — defines the saleable grades and their barcode codes. */
export interface SizeGrade {
  id: ID
  name: string // e.g. 'Large'
  code: string // barcode segment, e.g. 'L' / 'XLC' / 'SXLC'
  order: number
  active: boolean
  createdAt: ISODate
}

/** Bead lifecycle state machine (post-certification). */
export type BeadState =
  | 'certified'
  | 'sellable'
  | 'reserved'
  | 'sold'
  | 'returned'
  | 'missing'
  | 'broken'
  | 'recombined'
  | 'repacked'
  | 'archived'

export interface Bead {
  id: ID
  barcode: string // RUD-1M-T-00001
  /** Set only on rows that came in via the legacy data importer — preserves
   *  the original barcode the client's previous system printed, in case we
   *  ever need to remap or cross-check. Live `barcode` field holds the same
   *  value so the customer's existing label still scans. */
  legacyBarcode?: string
  /** Links every imported row back to its ImportBatch — enables wholesale undo
   *  if the operator catches an issue right after the import. */
  importBatchId?: ID
  lotId: ID
  batchId: ID
  vendorId: ID
  /** A bead is identified by EITHER a Mukhi count OR a named variety
   *  (Ganesh, Gaurishankar, Trijuti, Sawar). Exactly one is set. Most
   *  display surfaces should call `beadName(bead)` from selectors to get
   *  a single human-readable identifier rather than reading these directly. */
  mukhi?: Mukhi
  varietyName?: string
  sizeTier: SizeTier
  state: BeadState
  locationId: ID
  custodianUserId?: ID
  skuId?: ID // assigned at productization
  combinationId?: ID // set when part of a combination
  certificateId?: ID
  costValue: number // cost basis carried from lot
  price?: number // current sellable price (from SKU, overridable)
  highValue: boolean // 14 Mukhi+ -> founder custody rules
  reservedForSaleId?: ID
  soldSaleId?: ID
  packedAt?: ISODate // set when RRTL packs the product for dispatch
  notes?: string
  createdAt: ISODate
  updatedAt: ISODate
}

// ---------------------------------------------------------------------------
// Productization — SKUs, catalog, pricing
// ---------------------------------------------------------------------------
export type ProductCategory =
  | 'single' // single certified bead
  | 'combination' // spiritual combination
  | 'mala' // ready-made mala
  | 'bandh' // Saraswati / Rashtra Bandh
  | 'loose' // loose/uncertified sellable

export interface SKU {
  id: ID
  sku: string // RUD-1M-XL
  title: string
  description?: string
  category: ProductCategory
  mukhi?: Mukhi
  /** For named varieties (Ganesh, Gaurishankar, Trijuti, Sawar) — alternative
   *  to mukhi as the single-bead identity in the catalog. */
  varietyName?: string
  sizeTier?: SizeTier
  basePrice: number
  /** When true, each bead is priced individually (by the super admin, e.g. by diameter) rather than a fixed master price. */
  individuallyPriced?: boolean
  currency: 'INR'
  active: boolean
  createdAt: ISODate
}

// ---------------------------------------------------------------------------
// Combination products (parent-child; breakable)
// ---------------------------------------------------------------------------
export type CombinationType = 'combination' | 'mala' | 'saraswati_bandh' | 'rashtra_bandh' | 'custom'

export type CombinationState = 'assembled' | 'sellable' | 'reserved' | 'sold' | 'broken'

export interface Combination {
  id: ID
  code: string // CMB-2026-0001
  /** Scannable RUD identity for a standalone product (RUD<3-letter product code><YYYY><MM><seq>). */
  barcode?: string
  /** Standalone-product catalog entry (SKU, category 'bandh') this was built as — drives live price + barcode prefix. */
  skuId?: ID
  title: string
  type: CombinationType
  componentBeadIds: ID[]
  makerUserId?: ID
  /** The person who created/assembled this product (RRTL or store) — for records. */
  createdByUserId?: ID
  state: CombinationState
  price: number
  locationId: ID
  createdAt: ISODate
  brokenInfo?: {
    brokenByUserId: ID
    reason: string
    at: ISODate
    returnedBeadIds: ID[]
    soldBeadIds: ID[]
    pendingBeadIds: ID[]
  }
}

// ---------------------------------------------------------------------------
// Exhibitions
// ---------------------------------------------------------------------------
export type ExhibitionStatus = 'planned' | 'active' | 'closing' | 'closed'

/** A free-form additional role on the exhibition team (label + the people in it). */
export interface ExhibitionRole {
  role: string // e.g. 'Cashier', 'Security'
  userIds: ID[]
}

/** Per-recommender secret password for an exhibition — set by the super admin. Gates stock acceptance and bill edits/returns. */
export interface RecommenderCode {
  userId: ID
  code: string
}

export interface Exhibition {
  id: ID
  code: string // EXH-2026-0001
  name: string
  city: string
  venue?: string
  startDate: ISODate
  endDate: ISODate
  status: ExhibitionStatus
  locationId: ID // the exhibition's own store location
  // Team — one or many people per role.
  recommenderUserIds: ID[]
  accountantUserIds: ID[]
  malaMakerUserIds: ID[]
  helperUserIds: ID[]
  otherRoles?: ExhibitionRole[]
  /** Per-recommender secret password for this exhibition (super admin sets). */
  recommenderCodes?: RecommenderCode[]
  createdAt: ISODate
  closedAt?: ISODate
}

// ---------------------------------------------------------------------------
// Inventory movement & dispatch (barcode-driven, approval-gated)
// ---------------------------------------------------------------------------
export type DispatchStatus =
  | 'dispatched'
  | 'in_transit'
  | 'partially_accepted'
  | 'accepted'
  | 'rejected' // recommender rejected — they didn't take any item
  | 'cancelled' // Mumbai pulled every item back via Transfer In before acceptance

export interface DispatchItem {
  kind: EntityKind // 'bead' (individual) or 'combination' (ready/standalone product)
  id: ID
  accepted?: boolean
  /** Pulled back to the source store via Transfer In before the recommender could accept. */
  recalled?: boolean
  note?: string
}

export interface Dispatch {
  id: ID
  code: string // DSP-2026-0001
  fromLocationId: ID
  toLocationId: ID
  toExhibitionId?: ID
  fromExhibitionId?: ID // set for inter-exhibition transfer
  items: DispatchItem[]
  status: DispatchStatus
  dispatchedByUserId: ID
  dispatchedAt: ISODate
  acceptedByUserId?: ID
  acceptedAt?: ISODate
  note?: string
}

export type MovementType =
  | 'inward'
  | 'inspection'
  | 'lab_intake'
  | 'certified'
  | 'productized'
  | 'transfer'
  | 'custody_change'
  | 'dispatch'
  | 'accept'
  | 'state_change'
  | 'reserve'
  | 'sale'
  | 'return'
  | 'conversion'
  | 'combine'
  | 'break'
  | 'repack'
  | 'discrepancy'
  | 'adjustment'

export type EntityKind = 'lot' | 'bead' | 'combination'

export interface Movement {
  id: ID
  entityKind: EntityKind
  entityId: ID
  type: MovementType
  fromLocationId?: ID
  toLocationId?: ID
  fromState?: string
  toState?: string
  byUserId: ID
  approvedByUserId?: ID
  barcodeScanned?: boolean
  reason?: string
  note?: string
  createdAt: ISODate
}

// ---------------------------------------------------------------------------
// Conversion (grading / repack / reclassify)
// ---------------------------------------------------------------------------
export interface Conversion {
  id: ID
  beadId: ID
  fromSizeTier?: SizeTier
  toSizeTier?: SizeTier
  fromSkuId?: ID
  toSkuId?: ID
  reason: string
  operatorUserId: ID
  createdAt: ISODate
}

// ---------------------------------------------------------------------------
// Customers & CRM
// ---------------------------------------------------------------------------
/**
 * Structured postal address. Used for billing/shipping on Customer so the
 * Tally-style invoice layout (Slice 3) can render Bill-To / Ship-To panels
 * with state + pincode and — once GST is enabled — derive place of supply.
 * All fields optional so quick entries don't get blocked by partial data.
 */
export interface Address {
  line1?: string   // building / street
  line2?: string   // area / landmark
  city?: string
  state?: string
  pincode?: string
  /** ISO country name. Defaults to "India" when missing (most customers); kept
   * structured so future tax / shipping integrations can filter by country. */
  country?: string
}

export interface Customer {
  id: ID
  /** Set only on rows that came in via the legacy customer importer — enables
   *  wholesale undo of a mistaken bulk import. */
  importBatchId?: ID
  name: string
  phone: string
  email?: string
  city?: string
  gender?: 'male' | 'female' | 'other'
  dob?: ISODate
  /** Hindu lineage / clan, captured for spiritual context. Optional. */
  gotra?: string
  /** Billing address — used as the Bill-To panel on invoices. */
  billingAddress?: Address
  /** Shipping address — falls back to billingAddress on invoices when absent. */
  shippingAddress?: Address
  spiritualPreferences?: string[]
  recommenderUserId?: ID
  tags?: string[]
  notes?: string
  createdAt: ISODate
  /** Last update audit — admin edits to the master record. */
  updatedAt?: ISODate
  updatedByUserId?: ID
}

// ---------------------------------------------------------------------------
// Sales / billing / payments
// ---------------------------------------------------------------------------
export type SaleStatus = 'draft' | 'finalized' | 'edited' | 'void'

export interface SaleLine {
  id: ID
  refKind: EntityKind | 'sku'
  refId: ID
  title: string
  mukhi?: Mukhi
  qty: number
  unitPrice: number
  discount: number // absolute INR
  lineTotal: number
}

/**
 * Payment mode union. The first five (cash / upi / cheque / card / credit) are
 * the in-person / office set; the last three (razorpay / paypal / bank_transfer)
 * are the website gateways. POS surfaces the appropriate subset per channel.
 */
export type PaymentMode = 'cash' | 'upi' | 'cheque' | 'card' | 'credit' | 'razorpay' | 'paypal' | 'bank_transfer'
export type PaymentStatus = 'pending' | 'cleared' | 'bounced'

export interface Payment {
  id: ID
  saleId: ID
  mode: PaymentMode
  amount: number
  chequeNo?: string
  chequeDate?: ISODate
  depositDate?: ISODate
  /** Gateway / bank transfer reference id — Razorpay pay_xxx, PayPal id, NEFT
   *  UTR for direct bank transfer. Captured on website orders so the team can
   *  cross-check against the gateway dashboard. */
  gatewayRef?: string
  status: PaymentStatus
  receivedAt: ISODate
}

export interface SaleEdit {
  at: ISODate
  byUserId: ID
  approvedByUserId: ID
  reason: string
  before: unknown
  after: unknown
}

/**
 * Frozen copy of the customer's details captured at the moment of billing.
 * The customer master record can still be updated later (a billing person
 * fixes a typo, admin updates a shipping address) — but the snapshot on the
 * Sale never changes, so historical invoices always render exactly the data
 * that was on file at billing time. This is also what the Tally-style invoice
 * (Slice 3) will render in the Bill-To / Ship-To panel.
 */
export interface CustomerSnapshot {
  name: string
  phone: string
  email?: string
  gotra?: string
  billingAddress?: Address
  shippingAddress?: Address
}

/**
 * Where a bill originated. Drives bill-number prefix, reports filtering, and
 * downstream automation (e.g. dispatch logistics for website orders).
 *   • walk_in     — customer in person at the Mumbai office
 *   • website     — billing person enters an order received online / email
 *   • exhibition  — billed on-site at an exhibition; carries exhibitionId
 */
export type SaleChannel = 'walk_in' | 'website' | 'exhibition'

/**
 * Sale document type:
 *   • 'invoice'      — normal bill (default)
 *   • 'credit_note'  — return / refund document linked to an original invoice
 *                      via `relatedSaleId`. Lines + grandTotal carry POSITIVE
 *                      amounts representing what was refunded; revenue
 *                      selectors flip the sign so net revenue = invoices − credit notes.
 */
export type SaleKind = 'invoice' | 'credit_note'

/**
 * Audit row for an invoice notification — WhatsApp or email send the operator
 * triggered from the Bill Detail page. We don't actually send the message
 * ourselves (Phase 1 opens wa.me / mailto in a new tab so the operator
 * confirms in their messenger); this row records what was requested + by whom
 * so the founder can spot duplicate sends and confirm follow-through.
 */
export interface SaleNotification {
  channel: 'whatsapp' | 'email'
  recipient: string         // phone (digits-only, international) or email
  sentAt: ISODate
  byUserId: ID
}

/** Linear shipment lifecycle for website orders — packed → shipped → delivered. */
export type ShipmentStatus = 'packed' | 'shipped' | 'delivered'

/** One transition in a website order's shipment lifecycle. Recorded when the
 *  ops team flips the status from the Bill Detail page; each transition can
 *  fire WhatsApp + Email notifications to the customer, recorded inline. */
export interface ShipmentEvent {
  status: ShipmentStatus
  at: ISODate
  byUserId: ID
  note?: string
  notifications?: SaleNotification[]
}

export interface Sale {
  id: ID
  billNo: string // BILL-EXH1-0001 / BILL-MUM-0001 / BILL-WEB-0001 / CN-EXH1-0001
  kind: SaleKind
  /** For credit notes — points to the original invoice this refund applies to. */
  relatedSaleId?: ID
  channel: SaleChannel
  /** Original order id from the website / e-commerce platform — required when
   *  channel === 'website'. Stored so support can match a Rudralife bill back
   *  to the customer-facing order id printed on their email / receipt. */
  websiteOrderId?: string
  /** Logistics courier — optional at POS, required at Mark Shipped. Free-form
   *  string so future couriers don't need a schema change; the dropdown in the
   *  UI is sourced from `src/lib/logistics.ts`. Only meaningful for website. */
  logisticsProvider?: string
  /** Courier-assigned AWB / tracking number. Captured at Mark Shipped. */
  trackingNumber?: string
  /** Expected delivery date the team commits to at Mark Shipped — flows into
   *  the shipment notification template ("expected by 5 Jun"). */
  expectedDeliveryDate?: ISODate
  /** Linear shipment lifecycle for website orders. Each transition captures
   *  who flipped it + when + which customer notifications fired. */
  shipmentEvents?: ShipmentEvent[]
  exhibitionId?: ID
  customerId: ID
  /** Snapshot of the customer's details at billing time — never mutated after sale.createdAt. */
  customerSnapshot?: CustomerSnapshot
  recommenderUserId?: ID
  accountantUserId?: ID
  lines: SaleLine[]
  subtotal: number
  discountTotal: number
  /** Optional shipping fee added on top of (subtotal − discountTotal) when the
   *  order is a website sale that the office is dispatching themselves. Stored
   *  in INR. Excluded from `discountTotal` and from per-line totals so reports
   *  that sum line revenue stay clean. `shippingScope` flags whether the
   *  customer is being charged a domestic or international shipping rate. */
  shippingCost?: number
  shippingScope?: 'domestic' | 'international'
  grandTotal: number
  paidTotal: number
  dueTotal: number
  status: SaleStatus
  payments: Payment[]
  editLog: SaleEdit[]
  /** WhatsApp / email sends triggered for this invoice — manual audit, no API. */
  notifications?: SaleNotification[]
  createdAt: ISODate
  finalizedAt?: ISODate
}

// ---------------------------------------------------------------------------
// Customer feedback (45-day automation)
// ---------------------------------------------------------------------------
export type FeedbackStatus = 'pending' | 'sent' | 'positive' | 'negative' | 'closed'

/** Why this feedback row was routed to its owner — drives the inbox label. */
export type FeedbackRouteKind = 'recommender' | 'support' | 'admin'

export interface Feedback {
  id: ID
  saleId: ID
  customerId: ID
  recommenderUserId?: ID
  dueDate: ISODate // sale + 45 days
  status: FeedbackStatus
  sentiment?: 'positive' | 'negative'
  rating?: number // 1..5
  comment?: string
  followUpUserId?: ID
  resolution?: string
  channel?: 'email' | 'whatsapp'
  createdAt: ISODate
  respondedAt?: ISODate

  // --- Phase 1 / 2 / 3 additions ---------------------------------------------
  /** Random URL token that gates the public /feedback/:saleId page so the
   *  customer can submit without logging in. ~24 random chars; opaque. */
  token?: string
  /** Once the customer hits Submit on the public form. */
  submittedAt?: ISODate
  /** Who owns this row for follow-up. Recommender for normal sales, Support
   *  (or founder/admin fallback) for direct website sales without a recommender. */
  routedToUserId?: ID
  routedKind?: FeedbackRouteKind
  /** Sends fired to the customer (WhatsApp / email) — same shape as
   *  Sale.notifications, audited so the team can spot duplicate requests. */
  sentRequests?: SaleNotification[]
  /** When the team replied / actioned the feedback (and who). */
  respondedByUserId?: ID
  /** Free-text response note captured in the inbox reply form. */
  responseNote?: string
}

// ---------------------------------------------------------------------------
// Discrepancies — missing / broken / damaged
// ---------------------------------------------------------------------------
export type DiscrepancyType = 'missing' | 'broken' | 'damaged'
export type DiscrepancyStatus = 'open' | 'approved' | 'resolved' | 'written_off'

export interface Discrepancy {
  id: ID
  beadId: ID
  type: DiscrepancyType
  reason: string // mandatory
  imageUrls: string[]
  responsibleUserId?: ID
  /** Where the breakage / loss happened. Set on every report — universal across
   *  exhibitions, founder vault, warehouse, and retail outposts. Mala makers
   *  work everywhere, so this is what powers the per-location queue. */
  locationId?: ID
  /** Set when the location was an exhibition store — kept alongside locationId
   *  so the Exhibition Reconciliation tab still filters cleanly. Migrate
   *  backfills the inverse (locationId from exhibition.locationId on legacy
   *  records). */
  exhibitionId?: ID
  status: DiscrepancyStatus
  reportedByUserId: ID
  approvedByUserId?: ID
  /** Mandatory founder note captured at the moment of write-off approval —
   *  explains why this loss is being absorbed (e.g. "Sneha confirmed during
   *  packing, will adjust Q3 inventory", "Insurance claim filed under #C-…"). */
  resolutionNote?: string
  createdAt: ISODate
  resolvedAt?: ISODate
}

// ---------------------------------------------------------------------------
// Approvals & audit
// ---------------------------------------------------------------------------
export type ApprovalType = 'bill_edit' | 'discrepancy' | 'transfer' | 'conversion' | 'closure'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected'

export interface ApprovalRequest {
  id: ID
  type: ApprovalType
  entityKind: string
  entityId: ID
  requestedByUserId: ID
  approverUserId?: ID
  status: ApprovalStatus
  reason: string
  decidedByUserId?: ID
  decidedAt?: ISODate
  createdAt: ISODate
}

export interface AuditLog {
  id: ID
  actorUserId: ID
  action: string
  entityKind: string
  entityId: ID
  reason?: string
  approvalUsed?: boolean
  meta?: Record<string, unknown>
  createdAt: ISODate
}

// ---------------------------------------------------------------------------
// Exhibition expenses — every event has a small bag of spend categories that
// the team tracks alongside the bills. Captured per-entry so the breakdown can
// be drilled into later (e.g. "what did we spend on Meta Ads at Pune?"). The
// comment field is intentionally optional — captures the why when relevant
// ("Flight ticket Dr. Tanay Seetha", "Meta Ads Lookalike 25-45") but a quick
// dakshina entry doesn't need a description.
// ---------------------------------------------------------------------------
export type ExhibitionExpenseCategory =
  | 'online_marketing'
  | 'offline_marketing'
  | 'pandit_dakshina'
  | 'decoration'
  | 'travelling'
  | 'hotel_stay'
  | 'food'
  | 'miscellaneous'

export interface ExhibitionExpense {
  id: ID
  exhibitionId: ID
  category: ExhibitionExpenseCategory
  amount: number       // INR
  comment?: string     // optional context — Meta Ads, flight ticket, etc.
  enteredByUserId: ID
  createdAt: ISODate
  updatedAt?: ISODate
  updatedByUserId?: ID
}

// ---------------------------------------------------------------------------
// Legacy data import — bulk CSV migration from the client's previous system.
// Every imported row is tagged with importBatchId so a bad import can be
// undone wholesale (cascade-delete every Customer / Bead / synthetic anchor
// that carries the batch id).
// ---------------------------------------------------------------------------
export type ImportKind = 'customers' | 'beads'
export type ImportStatus = 'completed' | 'reverted'

export interface ImportBatch {
  id: ID
  kind: ImportKind
  sourceFileName?: string
  rowCount: number              // rows actually created (skipped duplicates excluded)
  skippedCount: number          // duplicates + invalid rows reported back to the operator
  importedAt: ISODate
  importedByUserId: ID
  status: ImportStatus
  revertedAt?: ISODate
  revertedByUserId?: ID
  /** Snapshot of issue messages from the import run (truncated) so the founder
   *  can review what was rejected even after the upload preview is gone. */
  issues?: string[]
}

// ---------------------------------------------------------------------------
// Root database shape (one JSON document in local mode; tables in Postgres)
// ---------------------------------------------------------------------------
export interface Database {
  users: User[]
  vendors: Vendor[]
  locations: Location[]
  batches: PurchaseBatch[]
  lots: Lot[]
  testingRequests: TestingRequest[]
  inspectionRequests: InspectionRequest[]
  labBatches: LabBatch[]
  sizeGrades: SizeGrade[]
  beads: Bead[]
  certificates: Certificate[]
  skus: SKU[]
  combinations: Combination[]
  exhibitions: Exhibition[]
  exhibitionExpenses: ExhibitionExpense[]
  dispatches: Dispatch[]
  movements: Movement[]
  conversions: Conversion[]
  customers: Customer[]
  sales: Sale[]
  feedback: Feedback[]
  discrepancies: Discrepancy[]
  approvals: ApprovalRequest[]
  audit: AuditLog[]
  importBatches: ImportBatch[]
}
