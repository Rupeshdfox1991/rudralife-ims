// ============================================================================
// PublicFeedback — customer-facing feedback form. Token-gated, no login. The
// customer arrives here via the WhatsApp / email link fired 45 days after
// billing. Shows their order summary + a star rating + comment box. On
// submit, the recommender (or Support for direct sales) gets the feedback
// in their inbox.
//
// Route: /feedback/:saleId?t=<token>
// ============================================================================

import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Star, Send, ShieldCheck, AlertTriangle, Check } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { Card } from '@/components/ui'
import { inr, formatDate } from '@/lib/format'

export default function PublicFeedback() {
  const { saleId = '' } = useParams<{ saleId: string }>()
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const db = useDb()

  const sale = db.sales.find((s) => s.id === saleId)
  const feedback = useMemo(() => db.feedback.find((f) => f.saleId === saleId), [db.feedback, saleId])
  const customer = sale?.customerSnapshot ?? db.customers.find((c) => c.id === sale?.customerId)

  // Local form state — kept simple, no validation library.
  const [rating, setRating] = useState(0)
  const [hoverRating, setHoverRating] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<{ thanks: string } | null>(null)

  // --- Guards ---------------------------------------------------------------
  if (!sale) return <PublicShell><Banner kind="error">We couldn't find that order. The link may have expired or been mistyped.</Banner></PublicShell>
  if (!feedback) return <PublicShell><Banner kind="error">No feedback request exists for this order yet.</Banner></PublicShell>
  if (!token || feedback.token !== token) {
    return <PublicShell><Banner kind="error">This feedback link is invalid. Please use the link sent to you on WhatsApp / email.</Banner></PublicShell>
  }
  if (feedback.submittedAt) {
    return <PublicShell><Banner kind="success">Thank you — we've already received your feedback for this order ({sale.billNo}). If you'd like to add more, just reply to the WhatsApp / email we sent you.</Banner></PublicShell>
  }

  const submit = async () => {
    if (rating < 1) { setErr('Please pick a star rating before submitting.'); return }
    setErr(null); setBusy(true)
    const r = await repo.submitFeedback({
      saleId,
      token,
      rating,
      comment: comment.trim() || undefined,
    })
    setBusy(false)
    if (!r.ok) { setErr(r.error ?? 'Something went wrong. Please try again.'); return }
    setDone({ thanks: rating >= 4
      ? '🙏 Thank you for the kind words — they mean the world to us.'
      : rating <= 2
        ? '🙏 Thank you for sharing. Our team will reach out to you shortly to make things right.'
        : '🙏 Thank you for your honest feedback — it helps us improve.'
    })
  }

  return (
    <PublicShell>
      <div className="mb-5 text-center">
        <div className="text-3xl">🙏</div>
        <h1 className="text-2xl sm:text-3xl font-bold text-ink-900 mt-1">How has your Rudraksha been?</h1>
        <p className="text-sm text-ink-500 mt-1 max-w-md mx-auto">It's been 45 days since your purchase. Your honest feedback helps other seekers find the right bead.</p>
      </div>

      {/* Order summary so the customer knows what they're rating */}
      <Card className="p-4 mb-4">
        <div className="text-[11px] uppercase tracking-widest text-ink-400 mb-1">Your order</div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <code className="text-base font-semibold text-brand-700">{sale.billNo}</code>
          <span className="text-xs text-ink-500">Billed {formatDate(sale.finalizedAt ?? sale.createdAt)}</span>
        </div>
        <div className="mt-2 divide-y divide-ink-100">
          {sale.lines.map((l) => (
            <div key={l.id} className="flex items-baseline justify-between py-1.5 text-sm">
              <div className="text-ink-700">{l.title}<span className="text-ink-400"> × {l.qty}</span></div>
              <div className="tabular-nums text-ink-700">{inr(l.lineTotal)}</div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-baseline justify-between text-sm font-semibold">
          <span>Total</span>
          <span className="tabular-nums">{inr(sale.grandTotal)}</span>
        </div>
        {customer && <div className="mt-2 text-xs text-ink-500">For: <strong className="text-ink-700">{customer.name}</strong></div>}
      </Card>

      {/* Done state */}
      {done ? (
        <Card className="p-6 text-center bg-emerald-50 border-emerald-200">
          <div className="text-emerald-600 text-4xl mb-2">✓</div>
          <div className="text-lg font-semibold text-ink-900">{done.thanks}</div>
          <div className="text-sm text-ink-500 mt-2">ॐ Om Namah Shivay</div>
        </Card>
      ) : (
        <Card className="p-5">
          <div className="text-sm font-semibold text-ink-700 mb-2">Your rating</div>
          <div className="flex items-center gap-1 mb-1" onMouseLeave={() => setHoverRating(0)}>
            {[1, 2, 3, 4, 5].map((n) => {
              const active = (hoverRating || rating) >= n
              return (
                <button
                  key={n}
                  type="button"
                  onMouseEnter={() => setHoverRating(n)}
                  onClick={() => setRating(n)}
                  className="p-1 -mx-0.5"
                  aria-label={`${n} star${n === 1 ? '' : 's'}`}
                >
                  <Star size={36} className={active ? 'fill-amber-400 text-amber-400' : 'text-ink-200'} />
                </button>
              )
            })}
            <span className="ml-2 text-xs text-ink-500">{(hoverRating || rating) > 0 ? `${hoverRating || rating} / 5` : 'Tap a star'}</span>
          </div>
          <p className="text-[11px] text-ink-400 mb-4">1 ★ = not at all · 5 ★ = brought real change</p>

          <div className="text-sm font-semibold text-ink-700 mb-2">Tell us more (optional)</div>
          <textarea
            className="input"
            rows={4}
            placeholder="How has wearing the Rudraksha been for you? Any changes you've noticed in your day, your sleep, your mood…"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />

          {err && (
            <div className="mt-3 text-xs text-rose-600 flex items-center gap-1"><AlertTriangle size={12} /> {err}</div>
          )}

          <button className="btn-primary w-full mt-4" disabled={busy || rating < 1} onClick={submit}>
            {busy ? 'Sending…' : (<><Send size={14} /> Submit feedback</>)}
          </button>

          <div className="text-[11px] text-ink-400 mt-3 flex items-center gap-1.5">
            <ShieldCheck size={12} /> Your feedback goes directly to your recommender at Rudralife. We never share it publicly without your permission.
          </div>
        </Card>
      )}

      <div className="text-center mt-6 text-xs text-ink-400">
        Rudralife · Mumbai · <Link className="text-brand-700 hover:underline" to="/help/contact">Need help?</Link>
      </div>
    </PublicShell>
  )
}

function PublicShell({ children }: { children: React.ReactNode }) {
  // Minimal wrapper — NO AppShell sidebar so the customer never sees the
  // internal IMS. Brand-tinted background to make the page feel like an
  // extension of the Rudralife website, not the back-office tool.
  return (
    <div className="min-h-screen bg-gradient-to-br from-brand-50 via-amber-50 to-rose-50 py-10 px-4">
      <div className="max-w-lg mx-auto">
        <div className="flex items-center justify-center gap-2 mb-6">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white font-bold shadow-lift">ॐ</div>
          <div className="leading-tight">
            <div className="font-bold text-ink-900">Rudralife</div>
            <div className="text-[10px] uppercase tracking-widest text-ink-400">Customer feedback</div>
          </div>
        </div>
        {children}
      </div>
    </div>
  )
}

function Banner({ kind, children }: { kind: 'error' | 'success'; children: React.ReactNode }) {
  return (
    <Card className={`p-5 text-center ${kind === 'error' ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'}`}>
      <div className={`text-3xl mb-1 ${kind === 'error' ? 'text-rose-500' : 'text-emerald-500'}`}>{kind === 'error' ? <AlertTriangle className="mx-auto" size={32} /> : <Check className="mx-auto" size={32} />}</div>
      <div className="text-base text-ink-800">{children}</div>
    </Card>
  )
}
