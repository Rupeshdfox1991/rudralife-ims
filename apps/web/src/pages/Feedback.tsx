// ============================================================================
// Feedback inbox — team-side view of every customer-feedback row.
//
//   • Founder / admin / support → sees EVERY feedback row (central inbox).
//   • Recommender → sees only rows routed to them (their own customers).
//
// Three workflows live here:
//   1. "Pending requests" — feedback whose Day-45 trigger has matured but no
//      WhatsApp / email has been dispatched yet. One-click Send now uses the
//      existing mock provider (lib/notifications.ts → getProvider()).
//   2. "Awaiting reply" — customer submitted a rating + comment; team replies.
//   3. "Resolved / archive" — closed rows for reference.
//
// Real BSP integration drops in by swapping getProvider() in lib/notifications.
// ============================================================================

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MessageSquare, ThumbsUp, ThumbsDown, Send, CheckCircle2, Clock, Mail, MessageCircle, AlertTriangle, Star, Inbox, Users as UsersIcon } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Modal, Field, EmptyState, Tabs } from '@/components/ui'
import { formatDate, relativeFromNow } from '@/lib/format'
import { customerName, userName, saleCustomer, recommendersWithFeedbackStats } from '@/lib/selectors'
import { buildFeedbackUrl, buildFeedbackRequestWhatsApp, buildFeedbackRequestEmailSubject, buildFeedbackRequestEmailBody, buildInboxUrl, buildFeedbackDigestWhatsApp, buildFeedbackDigestEmailSubject, buildFeedbackDigestEmailBody } from '@/lib/notifications'
import type { Feedback as FB } from '@/lib/types'

type Tab = 'pending' | 'submitted' | 'resolved'

const ROUTE_KIND_LABEL: Record<string, string> = {
  recommender: 'Recommender',
  support: 'Support',
  admin: 'Admin',
}

export default function Feedback() {
  const db = useDb()
  const { user, can } = useAuth()
  const [tab, setTab] = useState<Tab>('pending')
  const [sendModal, setSendModal] = useState<FB | null>(null)
  const [replyModal, setReplyModal] = useState<FB | null>(null)
  const [digestModal, setDigestModal] = useState(false)

  // Scope — admins see everything; recommenders see only their routed-to rows.
  // `support` perm doesn't exist; we proxy on roles via the auth user object.
  const isAdminInbox = can('feedback.manage') && (user?.role === 'founder' || user?.role === 'admin' || user?.role === 'support')
  const allFeedback = useMemo(() => {
    if (isAdminInbox) return db.feedback
    return db.feedback.filter((f) => f.routedToUserId === user?.id)
  }, [db.feedback, isAdminInbox, user?.id])

  const buckets = useMemo(() => {
    const pending = allFeedback.filter((f) => !f.submittedAt && (f.status === 'pending' || f.status === 'sent'))
    const submitted = allFeedback.filter((f) => f.submittedAt && f.status !== 'closed')
    const resolved = allFeedback.filter((f) => f.status === 'closed')
    return { pending, submitted, resolved }
  }, [allFeedback])

  const list = buckets[tab]

  return (
    <div>
      <PageHeader
        title="Customer Feedback"
        subtitle={isAdminInbox ? 'Every customer-feedback row — pending, submitted, and resolved.' : 'Feedback from your customers — submitted ratings, comments, and follow-ups.'}
        actions={isAdminInbox && (
          <button className="btn-ghost" onClick={() => setDigestModal(true)} title="Send a weekly digest WhatsApp / email to every recommender summarising their pending feedback work.">
            <UsersIcon size={15} /> Send weekly digests
          </button>
        )}
      />

      <Tabs
        tabs={[
          { id: 'pending', label: 'Pending request', count: buckets.pending.length },
          { id: 'submitted', label: 'Awaiting reply', count: buckets.submitted.length },
          { id: 'resolved', label: 'Resolved', count: buckets.resolved.length },
        ]}
        active={tab}
        onChange={(t) => setTab(t as Tab)}
      />

      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={tab === 'pending' ? <Clock size={22} /> : tab === 'submitted' ? <Inbox size={22} /> : <CheckCircle2 size={22} />}
            title={
              tab === 'pending' ? 'No pending requests.'
              : tab === 'submitted' ? 'No customer responses waiting.'
              : 'Nothing resolved yet.'
            }
            hint={
              tab === 'pending' ? "When a bill turns 45 days old, it'll appear here for you to send the feedback request."
              : tab === 'submitted' ? 'Once a customer submits feedback, it lands here for the team to reply.'
              : 'Resolved rows are archived here for reference.'
            }
          />
        </Card>
      ) : (
        <div className="space-y-2">
          {list.map((f) => (
            <Row
              key={f.id}
              fb={f}
              onSend={() => setSendModal(f)}
              onReply={() => setReplyModal(f)}
              onResolve={async () => { const r = await repo.resolveFeedback(f.id, user!.id); if (!r.ok) alert(r.error ?? 'Failed to resolve.') }}
            />
          ))}
        </div>
      )}

      {sendModal && <SendRequestModal fb={sendModal} onClose={() => setSendModal(null)} />}
      {replyModal && <ReplyModal fb={replyModal} actor={user!.id} onClose={() => setReplyModal(null)} />}
      {digestModal && <DigestModal onClose={() => setDigestModal(false)} actor={user!.id} />}
    </div>
  )
}

function Row({ fb, onSend, onReply, onResolve }: { fb: FB; onSend: () => void; onReply: () => void; onResolve: () => void }) {
  const db = useDb()
  const sale = db.sales.find((s) => s.id === fb.saleId)
  const dueNow = new Date(fb.dueDate).getTime() <= Date.now()
  const sentCount = fb.sentRequests?.length ?? 0
  const customer = sale ? saleCustomer(db, sale) : undefined

  const sentimentChip = fb.sentiment === 'positive'
    ? <Chip className="bg-emerald-100 text-emerald-700"><ThumbsUp size={11} /> Positive</Chip>
    : fb.sentiment === 'negative'
      ? <Chip className="bg-rose-100 text-rose-700"><ThumbsDown size={11} /> Negative</Chip>
      : null

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-ink-900">{customerName(db, fb.customerId)}</span>
          {sale && <Link to={`/bills/${sale.id}`} className="text-brand-700 hover:underline text-sm font-medium">{sale.billNo}</Link>}
          {sentimentChip}
          {fb.rating != null && (
            <span className="flex items-center gap-0.5 text-amber-500">
              {Array.from({ length: 5 }, (_, i) => <Star key={i} size={13} className={i < fb.rating! ? 'fill-amber-400 text-amber-400' : 'text-ink-200'} />)}
            </span>
          )}
          {fb.routedKind && (
            <Chip className="bg-ink-100 text-ink-600">
              → {ROUTE_KIND_LABEL[fb.routedKind] ?? fb.routedKind}{fb.routedToUserId ? ` · ${userName(db, fb.routedToUserId)}` : ''}
            </Chip>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!fb.submittedAt && (
            <>
              <Chip className={dueNow ? 'bg-amber-100 text-amber-700' : 'bg-ink-100 text-ink-500'}>
                {dueNow ? 'Ready to send' : `Due ${relativeFromNow(fb.dueDate)}`}
              </Chip>
              {sentCount > 0 && <Chip className="bg-emerald-50 text-emerald-700">Sent {sentCount}×</Chip>}
              <button className="btn-primary text-sm" onClick={onSend}><Send size={13} /> {sentCount > 0 ? 'Resend' : 'Send now'}</button>
            </>
          )}
          {fb.submittedAt && !fb.respondedByUserId && (
            <button className="btn-primary text-sm" onClick={onReply}><MessageSquare size={13} /> Reply</button>
          )}
          {fb.submittedAt && fb.status !== 'closed' && (
            <button className="btn-ghost text-sm" onClick={onResolve}><CheckCircle2 size={13} /> Mark resolved</button>
          )}
        </div>
      </div>
      {fb.comment && <div className="text-sm text-ink-600 mt-2 italic">"{fb.comment}"</div>}
      <div className="text-xs text-ink-400 mt-1.5">
        Sold {formatDate(sale?.createdAt)} · recommender {userName(db, fb.recommenderUserId) || '—'}
        {fb.submittedAt && <span> · submitted {formatDate(fb.submittedAt)}</span>}
        {fb.respondedByUserId && fb.responseNote && (
          <div className="mt-1.5 rounded-lg bg-ink-50 p-2 text-ink-700 italic">Reply by {userName(db, fb.respondedByUserId)}: "{fb.responseNote}"</div>
        )}
      </div>
    </Card>
  )
}

function SendRequestModal({ fb, onClose }: { fb: FB; onClose: () => void }) {
  const db = useDb()
  const { user } = useAuth()
  const sale = db.sales.find((s) => s.id === fb.saleId)!
  const customer: { name: string; phone?: string; email?: string } = saleCustomer(db, sale) ?? { name: '—' }
  const ctx = useMemo(() => ({
    sale,
    customer,
    feedback: fb,
    feedbackUrl: buildFeedbackUrl(fb.saleId, fb.token ?? ''),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [fb.id, fb.token])

  const phone = customer.phone ? customer.phone.replace(/\D/g, '') : ''
  const email = customer.email ?? ''

  const [sendWa, setSendWa] = useState(true)
  const [sendEm, setSendEm] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ wa?: string; em?: string; waErr?: string; emErr?: string } | null>(null)

  const submit = async () => {
    setBusy(true)
    const r: { wa?: string; em?: string; waErr?: string; emErr?: string } = {}
    if (sendWa && phone) {
      const wa = await repo.recordFeedbackRequestSent(fb.id, {
        channel: 'whatsapp', recipient: phone,
        whatsappTemplateParams: [ctx.customer.name, sale.billNo, ctx.feedbackUrl],
        whatsappPreviewBody: buildFeedbackRequestWhatsApp(ctx),
      }, user!.id)
      if (wa.ok) r.wa = wa.messageId ?? 'sent'
      else r.waErr = wa.error ?? 'WhatsApp failed'
    }
    if (sendEm && email) {
      const body = buildFeedbackRequestEmailBody(ctx)
      const em = await repo.recordFeedbackRequestSent(fb.id, {
        channel: 'email', recipient: email,
        emailSubject: buildFeedbackRequestEmailSubject(ctx),
        emailText: body.text,
        emailHtml: body.html,
      }, user!.id)
      if (em.ok) r.em = em.messageId ?? 'sent'
      else r.emErr = em.error ?? 'Email failed'
    }
    setBusy(false); setResult(r)
  }

  return (
    <Modal open onClose={onClose} wide title={`Send feedback request · ${sale.billNo}`} footer={result
      ? <button className="btn-primary" onClick={onClose}>Done</button>
      : <>
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" onClick={submit} disabled={busy || (!sendWa && !sendEm)}>{busy ? 'Sending…' : <><Send size={14} /> Send now</>}</button>
        </>
    }>
      {result ? (
        <div className="text-center py-4 space-y-1 text-sm">
          <div className="text-emerald-500 text-3xl mb-1">✓</div>
          {result.wa && <div>WhatsApp sent to {phone}</div>}
          {result.em && <div>Email sent to {email}</div>}
          {result.waErr && <div className="text-rose-600">WhatsApp: {result.waErr}</div>}
          {result.emErr && <div className="text-rose-600">Email: {result.emErr}</div>}
        </div>
      ) : (
        <>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>Sends fire server-side via the env-configured provider (mock by default; AiSensy / DoubleTick / SMTP when wired). The preview below is exactly what the customer will receive.</span>
          </div>

          <div className="rounded-xl border border-ink-100 p-3 mb-3">
            <div className="text-xs font-semibold text-ink-700 mb-2">Send to customer</div>
            <label className="flex items-center gap-2 text-sm mb-1.5">
              <input type="checkbox" checked={sendWa} disabled={!phone} onChange={(e) => setSendWa(e.target.checked)} />
              <MessageCircle size={14} className="text-emerald-600" />
              WhatsApp — {phone ? <strong>{customer.phone}</strong> : <span className="text-rose-600">no phone on file</span>}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sendEm} disabled={!email} onChange={(e) => setSendEm(e.target.checked)} />
              <Mail size={14} className="text-sky-600" />
              Email — {email ? <strong>{email}</strong> : <span className="text-rose-600">no email on file</span>}
            </label>
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer text-ink-500 hover:text-ink-700">Preview template + link</summary>
            <div className="mt-2 space-y-2">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">Customer link</div>
                <div className="rounded-lg bg-ink-50 p-2 text-[11px] font-mono break-all">{ctx.feedbackUrl}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">WhatsApp</div>
                <pre className="whitespace-pre-wrap rounded-lg bg-ink-50 p-2 text-[11px] text-ink-700">{buildFeedbackRequestWhatsApp(ctx)}</pre>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">Email</div>
                <pre className="whitespace-pre-wrap rounded-lg bg-ink-50 p-2 text-[11px] text-ink-700">{`Subject: ${buildFeedbackRequestEmailSubject(ctx)}\n\n${buildFeedbackRequestEmailBody(ctx).text}`}</pre>
              </div>
            </div>
          </details>
        </>
      )}
    </Modal>
  )
}

function DigestModal({ onClose, actor }: { onClose: () => void; actor: string }) {
  const db = useDb()
  const rows = useMemo(() => recommendersWithFeedbackStats(db), [db])
  // Pre-select every recommender who has at least one pending item — the
  // founder can deselect if they don't want to nag people with nothing to do.
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(rows.filter((r) => r.stats.pendingCount + r.stats.awaitingReplyCount > 0).map((r) => r.user.id))
  )
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ sent: number; failed: number } | null>(null)

  const toggle = (id: string) => setSelected((s) => {
    const next = new Set(s)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  const buildCtx = (rec: typeof rows[number]) => {
    const recentSubmitted = rec.stats.latest.filter((f) => f.submittedAt)
    return {
      recommender: { id: rec.user.id, name: rec.user.name, phone: rec.user.phone, email: rec.user.email },
      pendingCount: rec.stats.pendingCount,
      awaitingReplyCount: rec.stats.awaitingReplyCount,
      recentItems: recentSubmitted.slice(0, 5).map((f) => {
        const sale = db.sales.find((s) => s.id === f.saleId)
        const cust = db.customers.find((c) => c.id === f.customerId)
        return {
          customerFirstName: cust?.name?.split(/\s+/)[0] ?? '—',
          rating: f.rating,
          comment: f.comment,
          billNo: sale?.billNo ?? '—',
        }
      }),
      inboxUrl: buildInboxUrl(),
    }
  }

  const send = async () => {
    setBusy(true)
    let sent = 0, failed = 0
    for (const rec of rows) {
      if (!selected.has(rec.user.id)) continue
      const ctx = buildCtx(rec)
      const phone = rec.user.phone ? rec.user.phone.replace(/\D/g, '') : ''
      const email = rec.user.email ?? ''
      const itemCount = rec.stats.pendingCount + rec.stats.awaitingReplyCount
      let success = false
      if (phone) {
        const r = await repo.recordFeedbackDigestSent(rec.user.id, {
          channel: 'whatsapp', recipient: phone, itemCount,
          whatsappTemplateParams: [
            ctx.recommender.name,
            String(ctx.pendingCount),
            String(ctx.awaitingReplyCount),
            ctx.inboxUrl,
          ],
          whatsappPreviewBody: buildFeedbackDigestWhatsApp(ctx),
        }, actor)
        if (r.ok) success = true
      }
      if (email) {
        const body = buildFeedbackDigestEmailBody(ctx)
        const r = await repo.recordFeedbackDigestSent(rec.user.id, {
          channel: 'email', recipient: email, itemCount,
          emailSubject: buildFeedbackDigestEmailSubject(ctx),
          emailText: body.text,
          emailHtml: body.html,
        }, actor)
        if (r.ok) success = true
      }
      if (success) sent += 1; else failed += 1
    }
    setBusy(false); setDone({ sent, failed })
  }

  if (rows.length === 0) {
    return <Modal open onClose={onClose} title="Send weekly digests" footer={<button className="btn-primary" onClick={onClose}>Close</button>}>
      <p className="text-sm text-ink-500">No active recommenders yet.</p>
    </Modal>
  }

  return (
    <Modal open onClose={onClose} wide title="Send weekly digests" footer={done
      ? <button className="btn-primary" onClick={onClose}>Done</button>
      : <>
          <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary" onClick={send} disabled={busy || selected.size === 0}>
            {busy ? 'Sending…' : <><Send size={14} /> Send to {selected.size} recommender{selected.size === 1 ? '' : 's'}</>}
          </button>
        </>}>
      {done ? (
        <div className="text-center py-4">
          <div className="text-emerald-500 text-3xl mb-1">✓</div>
          <div className="text-base font-semibold text-ink-900">Digest dispatched</div>
          <div className="text-sm text-ink-500 mt-1">{done.sent} sent{done.failed > 0 ? `, ${done.failed} failed` : ''}.</div>
        </div>
      ) : (
        <>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>Sends fire server-side via the env-configured provider. Each recommender gets ONE WhatsApp (if phone on file) plus ONE email (if email on file) summarising their pending feedback work.</span>
          </div>

          <div className="text-xs font-semibold text-ink-700 mb-2">Recommenders</div>
          <div className="rounded-xl border border-ink-100 divide-y divide-ink-100 max-h-72 overflow-auto mb-3">
            {rows.map((rec) => {
              const hasWork = rec.stats.pendingCount + rec.stats.awaitingReplyCount > 0
              return (
                <label key={rec.user.id} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-ink-50 cursor-pointer">
                  <input type="checkbox" checked={selected.has(rec.user.id)} onChange={() => toggle(rec.user.id)} />
                  <div className="flex-1">
                    <div className="font-semibold text-ink-900">{rec.user.name}</div>
                    <div className="text-[11px] text-ink-500">
                      {rec.user.phone ? <>📱 {rec.user.phone}</> : <span className="text-rose-600">no phone</span>}
                      {rec.user.email ? <> · ✉ {rec.user.email}</> : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {rec.stats.pendingCount > 0 && <Chip className="bg-amber-100 text-amber-700">{rec.stats.pendingCount} pending</Chip>}
                    {rec.stats.awaitingReplyCount > 0 && <Chip className="bg-rose-100 text-rose-700">{rec.stats.awaitingReplyCount} replies</Chip>}
                    {!hasWork && <Chip className="bg-emerald-50 text-emerald-700">All clear</Chip>}
                  </div>
                </label>
              )
            })}
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer text-ink-500 hover:text-ink-700">Preview the message for one recommender</summary>
            {(() => {
              const previewRec = rows.find((r) => selected.has(r.user.id)) ?? rows[0]
              const ctx = buildCtx(previewRec)
              return (
                <div className="mt-2 grid sm:grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">WhatsApp to {previewRec.user.name}</div>
                    <pre className="whitespace-pre-wrap rounded-lg bg-ink-50 p-2 text-[11px] text-ink-700">{buildFeedbackDigestWhatsApp(ctx)}</pre>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-widest text-ink-400 mb-1">Email to {previewRec.user.name}</div>
                    <pre className="whitespace-pre-wrap rounded-lg bg-ink-50 p-2 text-[11px] text-ink-700">{`Subject: ${buildFeedbackDigestEmailSubject(ctx)}\n\n${buildFeedbackDigestEmailBody(ctx).text}`}</pre>
                  </div>
                </div>
              )
            })()}
          </details>
        </>
      )}
    </Modal>
  )
}

function ReplyModal({ fb, onClose, actor }: { fb: FB; onClose: () => void; actor: string }) {
  const db = useDb()
  const sale = db.sales.find((s) => s.id === fb.saleId)
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)

  const submit = async () => {
    if (!note.trim()) { setErr('Please write a response note.'); return }
    const r = await repo.respondToFeedback(fb.id, { note: note.trim() }, actor)
    if (!r.ok) { setErr(r.error ?? 'Failed to save reply.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={`Reply to ${customerName(db, fb.customerId)}${sale ? ` · ${sale.billNo}` : ''}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" onClick={submit}><Send size={14} /> Save reply</button>
    </>}>
      {fb.comment && (
        <div className="rounded-lg bg-ink-50 p-3 text-sm italic text-ink-700 mb-3">"{fb.comment}" — {fb.rating ? `${fb.rating} ★` : ''}</div>
      )}
      <Field label="Response note (internal — visible to founder + admin)">
        <textarea className="input" rows={4} placeholder="How did you follow up with the customer? Any escalation?" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className="text-[11px] text-ink-400 mt-2">This is an internal note for the team's audit trail. Use a separate WhatsApp / phone call to actually reach the customer.</p>
      {err && <div className="text-xs text-rose-600 mt-2 flex items-center gap-1"><AlertTriangle size={12} /> {err}</div>}
    </Modal>
  )
}

