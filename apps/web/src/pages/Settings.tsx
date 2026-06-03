import { useState, type FormEvent } from 'react'
import { Database, Download, Upload, RotateCcw, ShieldCheck, KeyRound, Loader2, Check, AlertTriangle } from 'lucide-react'
import { PageHeader, Card, Field } from '@/components/ui'
import { exportJson, importJson, resetToSeed } from '@/data/store'
import { useAuth } from '@/contexts/AuthContext'
import { api, ApiError } from '@/lib/apiClient'

export default function Settings() {
  const { user } = useAuth()
  const [importText, setImportText] = useState('')

  const download = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `rudralife-export-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <PageHeader title="Settings" subtitle="Workspace, data, and deployment." />

      <div className="grid lg:grid-cols-2 gap-4">
        <ChangePasswordCard />

        <Card className="p-4">
          <div className="font-semibold text-ink-900 mb-1 flex items-center gap-2"><Database size={16} /> Data adapter</div>
          <p className="text-sm text-ink-500 mb-3">Auth is live on the API. Everything else (inventory, sales, exhibitions, feedback…) still uses the browser's local-first store for now — we'll migrate them module-by-module.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost" onClick={download}><Download size={15} /> Export data (JSON)</button>
          </div>
          <div className="mt-3">
            <Field label="Import data (paste JSON)"><textarea className="input font-mono text-xs" rows={3} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="{ … }" /></Field>
            <button className="btn-ghost" disabled={!importText} onClick={() => { try { importJson(importText); setImportText('') } catch { alert('Invalid JSON') } }}><Upload size={15} /> Import & replace</button>
          </div>
          <div className="border-t border-ink-100 mt-4 pt-3">
            <button className="btn-danger" onClick={() => { if (confirm('Reset all data to the seeded demo dataset? This cannot be undone.')) resetToSeed() }}><RotateCcw size={15} /> Reset to demo data</button>
          </div>
        </Card>

        <Card className="p-4 lg:col-span-2">
          <div className="font-semibold text-ink-900 mb-1 flex items-center gap-2"><ShieldCheck size={16} /> Security model</div>
          <ul className="text-sm text-ink-600 space-y-1.5 list-disc pl-5">
            <li>Role-based access control across 9 roles, enforced per route on the API and per action in the UI.</li>
            <li>JWT in httpOnly cookies — tokens are never visible to JavaScript. Refresh token rotation; access token short-lived (15 min default).</li>
            <li>Bcrypt password hashing with a cost factor of 12; passwords never returned over the wire.</li>
            <li>Immutable audit log on every state change, transfer, sale, and approval.</li>
            <li>Bill edits gated by recommender secret code with full before/after trail.</li>
            <li>Production: nginx → API; CORS locked to the configured WEB_ORIGIN.</li>
          </ul>
          <div className="text-xs text-ink-400 mt-3">Signed in as {user?.name} ({user?.role}).</div>
        </Card>
      </div>
    </div>
  )
}

function ChangePasswordCard() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmNext, setConfirmNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [ok, setOk] = useState<boolean>(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null); setOk(false)
    if (next.length < 8) { setErr('New password must be at least 8 characters.'); return }
    if (next !== confirmNext) { setErr('New passwords do not match.'); return }
    if (next === current) { setErr('New password must be different from current.'); return }
    setBusy(true)
    try {
      await api.post('/api/auth/change-password', { currentPassword: current, newPassword: next })
      setOk(true)
      setCurrent(''); setNext(''); setConfirmNext('')
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Failed to change password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-4">
      <div className="font-semibold text-ink-900 mb-1 flex items-center gap-2"><KeyRound size={16} /> Change password</div>
      <p className="text-sm text-ink-500 mb-3">Rotate the seeded password before inviting other team members. Minimum 8 characters.</p>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Current password">
          <input type="password" autoComplete="current-password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </Field>
        <Field label="New password">
          <input type="password" autoComplete="new-password" className="input" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} />
        </Field>
        <Field label="Confirm new password">
          <input type="password" autoComplete="new-password" className="input" value={confirmNext} onChange={(e) => setConfirmNext(e.target.value)} required minLength={8} />
        </Field>
        {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm px-3 py-2 flex items-center gap-2"><AlertTriangle size={14} /> {err}</div>}
        {ok && <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm px-3 py-2 flex items-center gap-2"><Check size={14} /> Password changed. Use the new one next time you sign in.</div>}
        <button type="submit" className="btn-primary" disabled={busy || !current || !next || !confirmNext}>
          {busy ? <><Loader2 size={14} className="animate-spin" /> Updating…</> : 'Change password'}
        </button>
      </form>
    </Card>
  )
}
