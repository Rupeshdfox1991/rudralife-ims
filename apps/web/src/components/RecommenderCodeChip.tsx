// ============================================================================
// RecommenderCodeChip — inline set/update widget for a recommender's per-event
// or per-store secret PIN. Used in two places:
//   • Exhibitions page → Team tab (per-exhibition codes)
//   • Stores page → Team tab (per-store codes)
//
// Read-only mode (canManage=false) renders a green "password set" or grey "no
// password" chip; edit mode swaps in an inline input + Save / Cancel buttons.
// The async onSave callback lets each caller hit the right API endpoint.
// ============================================================================

import { useState } from 'react'
import { KeyRound, X } from 'lucide-react'
import { Chip } from './ui'

export function RecommenderCodeChip({
  hasCode,
  canManage,
  onSave,
  label = 'password',
}: {
  hasCode: boolean
  canManage: boolean
  /** Called with the entered code. Throw to surface an error (alert is fired). */
  onSave: (code: string) => Promise<void>
  /** Word used in the chip text — "password" by default (per the existing UI). */
  label?: string
}) {
  const [editing, setEditing] = useState(false)
  const [code, setCode] = useState('')
  const [saving, setSaving] = useState(false)

  if (!canManage) {
    return hasCode
      ? <Chip className="bg-emerald-100 text-emerald-700"><KeyRound size={11} /> {label} set</Chip>
      : <Chip className="bg-ink-100 text-ink-500">no {label}</Chip>
  }

  if (editing) {
    return (
      <span className="flex items-center gap-1.5">
        <input
          type="text"
          autoFocus
          className="input w-28 text-sm"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={`secret ${label}`}
          disabled={saving}
        />
        <button
          className="btn-primary text-xs"
          disabled={!code || saving}
          onClick={async () => {
            setSaving(true)
            try { await onSave(code); setEditing(false); setCode('') }
            catch (e) { alert(e instanceof Error ? e.message : `Failed to save ${label}.`) }
            finally { setSaving(false) }
          }}
        >Save</button>
        <button
          className="text-ink-400 hover:text-ink-700"
          onClick={() => { setEditing(false); setCode('') }}
          disabled={saving}
        ><X size={14} /></button>
      </span>
    )
  }

  return (
    <button
      className="chip border border-ink-200 text-ink-600 hover:border-brand-400 text-xs flex items-center gap-1"
      onClick={() => setEditing(true)}
    >
      <KeyRound size={11} /> {hasCode ? `Update ${label}` : `Set ${label}`}
    </button>
  )
}
