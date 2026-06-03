// ============================================================================
// Find Open Bill — a small modal that searches every UNPAID invoice across the
// business (matches bill no / customer name / customer phone) and navigates to
// /bills/:id?receivePayment=1 on click, which auto-opens the Receive Payment
// modal on the BillDetail page.
//
// Mounted on every POS surface (/pos, /exhibitions/:id/pos, /stores/:id/pos)
// via a single "Receive payment" button so the customer can settle wherever
// they walk in — Mumbai office, exhibition booth, Delhi store — without the
// operator needing to know which channel issued the original bill.
// ============================================================================

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, Wallet } from 'lucide-react'
import { useDb } from '@/data/store'
import { Modal, Chip } from '@/components/ui'
import { inr, formatDate } from '@/lib/format'
import { findBillsForPayment, billPaymentStatus, BILL_PAYMENT_STATUS_META } from '@/lib/selectors'
import { ChannelTag } from '@/pages/POS'

export function FindOpenBillButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className ?? 'btn-ghost'} onClick={() => setOpen(true)}>
        <Wallet size={15} /> Receive payment
      </button>
      {open && <FindOpenBillModal onClose={() => setOpen(false)} />}
    </>
  )
}

function FindOpenBillModal({ onClose }: { onClose: () => void }) {
  const db = useDb()
  const [q, setQ] = useState('')
  const results = useMemo(() => findBillsForPayment(db, q, 12), [db, q])

  return (
    <Modal open onClose={onClose} wide title="Receive payment" footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
    </>}>
      <div className="rounded-xl bg-ink-50 border border-ink-100 p-3 text-xs text-ink-600 mb-3">
        Find the customer's open bill by bill no., customer name, or phone — click it and the next screen will let you record the new payment.
      </div>
      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          autoFocus
          className="input pl-9"
          placeholder="Bill no. (BILL-MUM-0007), customer name, or phone…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {!q.trim() && (
        <div className="text-center text-sm text-ink-400 py-8">Start typing to find open bills.</div>
      )}
      {q.trim() && results.length === 0 && (
        <div className="text-center text-sm text-ink-400 py-8">No open bills match "{q}".</div>
      )}
      {results.length > 0 && (
        <div className="rounded-xl border border-ink-100 divide-y divide-ink-100 max-h-80 overflow-y-auto">
          {results.map(({ sale, customerName }) => {
            const status = billPaymentStatus(sale)
            const meta = BILL_PAYMENT_STATUS_META[status]
            return (
              <Link
                key={sale.id}
                to={`/bills/${sale.id}?receivePayment=1`}
                onClick={onClose}
                className="block px-3 py-2.5 text-sm hover:bg-brand-50"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <code className="font-semibold text-ink-900">{sale.billNo}</code>
                    <ChannelTag channel={sale.channel} />
                    <Chip className={meta.chip}>{meta.label}</Chip>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-rose-600 tabular-nums">{inr(sale.dueTotal)} due</div>
                    <div className="text-[11px] text-ink-400">of {inr(sale.grandTotal)}</div>
                  </div>
                </div>
                <div className="text-xs text-ink-500 mt-0.5">{customerName} · {formatDate(sale.createdAt)}</div>
              </Link>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
