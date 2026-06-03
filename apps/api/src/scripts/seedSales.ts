// ============================================================================
// Seed sample sales mirroring the original web seed so the Bills lists +
// Reports + BillDetail demo non-empty after a fresh DB. IDs match the
// localStorage seed so any feedback/shipment rows still in localStorage that
// reference these sales keep resolving.
//
// Usage (from apps/api): npm run seed:sales
// ============================================================================

import { connectMongo, mongoose } from '../db.js'
import { Sale } from '../models/Sale.js'

const ago = (d: number) => new Date(Date.now() - d * 86400000)

const SALES = [
  {
    _id: 'sale_2',
    billNo: 'BILL-MUM-0007',
    kind: 'invoice' as const,
    channel: 'walk_in' as const,
    customerId: 'cust_3',
    customerSnapshot: { name: 'Arjun Singh', phone: '+91 90000 12345', email: 'arjun@arjunco.in', gotra: 'Vatsa' },
    recommenderUserId: 'u_rec2', accountantUserId: 'u_acc1',
    lines: [{ id: 'sl_2', refKind: 'bead' as const, refId: 'bead_1_1', title: '1 Mukhi Rudraksha — Super XL', mukhi: 1, qty: 1, unitPrice: 285000, discount: 0, lineTotal: 285000 }],
    subtotal: 285000, discountTotal: 0, grandTotal: 285000, paidTotal: 100000, dueTotal: 185000,
    status: 'finalized' as const,
    payments: [
      { id: 'pay_2', saleId: 'sale_2', mode: 'cash' as const, amount: 100000, status: 'cleared' as const, receivedAt: ago(8) },
      { id: 'pay_3', saleId: 'sale_2', mode: 'cheque' as const, amount: 185000, chequeNo: '004521', chequeDate: ago(8), depositDate: ago(-3), status: 'pending' as const, receivedAt: ago(8) },
    ],
    editLog: [], notifications: [],
    createdAt: ago(8), finalizedAt: ago(8),
  },
  {
    _id: 'sale_3',
    billNo: 'BILL-MUM-0003',
    kind: 'invoice' as const,
    channel: 'walk_in' as const,
    customerId: 'cust_2',
    customerSnapshot: { name: 'Sneha Kapoor', phone: '+91 98765 43210', email: 'sneha.kapoor@gmail.com', gotra: 'Kashyap' },
    recommenderUserId: 'u_rec1', accountantUserId: 'u_acc1',
    lines: [{ id: 'sl_3', refKind: 'sku' as const, refId: 'sku_5m_xl', title: '5 Mukhi Rudraksha — XL', mukhi: 5, qty: 1, unitPrice: 1500, discount: 0, lineTotal: 1500 }],
    subtotal: 1500, discountTotal: 0, grandTotal: 1500, paidTotal: 1500, dueTotal: 0,
    status: 'finalized' as const,
    payments: [{ id: 'pay_4', saleId: 'sale_3', mode: 'card' as const, amount: 1500, status: 'cleared' as const, receivedAt: ago(52) }],
    editLog: [], notifications: [],
    createdAt: ago(52), finalizedAt: ago(52),
  },
  {
    _id: 'sale_4',
    billNo: 'BILL-EXH1-0002',
    kind: 'invoice' as const,
    channel: 'exhibition' as const,
    exhibitionId: 'exh1',
    customerId: 'cust_2',
    customerSnapshot: { name: 'Sneha Kapoor', phone: '+91 98765 43210', email: 'sneha.kapoor@gmail.com', gotra: 'Kashyap' },
    recommenderUserId: 'u_rec1', accountantUserId: 'u_acc1',
    lines: [{ id: 'sl_4', refKind: 'bead' as const, refId: 'bead_5_4', title: '5 Mukhi Rudraksha — Regular', mukhi: 5, qty: 1, unitPrice: 550, discount: 0, lineTotal: 550 }],
    subtotal: 550, discountTotal: 0, grandTotal: 550, paidTotal: 550, dueTotal: 0,
    status: 'finalized' as const,
    payments: [{ id: 'pay_5', saleId: 'sale_4', mode: 'upi' as const, amount: 550, status: 'cleared' as const, receivedAt: ago(3) }],
    editLog: [], notifications: [],
    createdAt: ago(3), finalizedAt: ago(3),
  },
]

async function main() {
  await connectMongo()
  let created = 0, skipped = 0
  for (const row of SALES) {
    if (await Sale.findById(row._id)) { skipped++; continue }
    await Sale.create(row)
    created++
  }
  // eslint-disable-next-line no-console
  console.log(`Sales: ${created} created, ${skipped} already existed.`)
  await mongoose.connection.close()
  process.exit(0)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
