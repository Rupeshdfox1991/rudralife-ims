// ============================================================================
// ReportDiscrepancyModal — universal "Report broken / missing" flow used
// wherever a mala maker (or any team member) handles stock:
//
//   • Exhibition Reconciliation tab — on-site reports tied to that event
//   • Mumbai Main Store view stock — workshop-floor breakage at the central HQ
//   • Retail outpost (Delhi, future) → Stock tab — local store breakage
//
// Behaviour is identical at every surface:
//   • Scan-driven candidate picker (Enter submits when ready)
//   • Photo evidence MANDATORY for broken/damaged, optional for missing
//   • Reason mandatory always
//   • Responsible team-member dropdown scoped to the caller's roster
//   • Writes through repo.reportDiscrepancy → discrepancy + state flip
//     + movement + audit, with locationId always set
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, ScanLine, X, ImagePlus } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { Modal, Field } from '@/components/ui'
import { beadMatches } from '@/lib/search'
import { userName } from '@/lib/selectors'
import type { Bead, DiscrepancyType, ID, User } from '@/lib/types'

export interface ReportDiscrepancyModalProps {
  /** Where the breakage happened — drives the bead candidate filter + stamp on the record. */
  locationId: ID
  /** Human-readable place label shown in the modal title and audit footer (e.g. "Pune Spiritual Expo · 22 May – 5 Jun 2026" or "Mumbai Main Store"). */
  locationLabel: string
  /** Set when the location is an exhibition; lets the repo tag the discrepancy with both locationId AND exhibitionId so the Exhibition Reconciliation view still filters cleanly. Optional otherwise. */
  exhibitionId?: ID
  /** Candidate list for the "Responsible team member" dropdown — typically the location's rostered team plus all active mala makers. */
  eligibleResponsibleUsers: User[]
  actor: ID
  onClose: () => void
}

export function ReportDiscrepancyModal({
  locationId,
  locationLabel,
  exhibitionId,
  eligibleResponsibleUsers,
  actor,
  onClose,
}: ReportDiscrepancyModalProps) {
  const db = useDb()
  const [q, setQ] = useState('')
  const [type, setType] = useState<DiscrepancyType>('broken')
  const [reason, setReason] = useState('')
  const [responsibleUserId, setResponsibleUserId] = useState<ID>(actor)
  const [submittedBarcode, setSubmittedBarcode] = useState<string | null>(null)
  const [images, setImages] = useState<string[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Broken / damaged need photo evidence (stops disputes later). Missing is
  // optional because the bead literally isn't there to photograph.
  const photoRequired = type === 'broken' || type === 'damaged'
  const photosOk = !photoRequired || images.length > 0

  const handleFiles = (files: FileList | null) => {
    if (!files) return
    Array.from(files).forEach((f) => {
      if (!f.type.startsWith('image/')) return
      const reader = new FileReader()
      reader.onload = () => setImages((arr) => [...arr, reader.result as string])
      reader.readAsDataURL(f)
    })
  }

  // Candidates: sellable beads currently at this location, free (not inside a
  // combination), so a mala maker breaking a free bead can be reported. To mark
  // a finished combo broken, the team uses the Break action (decomposition).
  const candidates = useMemo<Bead[]>(() => {
    return db.beads.filter((b) =>
      b.locationId === locationId &&
      b.state === 'sellable' &&
      !b.combinationId,
    )
  }, [db.beads, locationId])

  const filtered = useMemo(() => {
    if (!q.trim()) return candidates.slice(0, 12)
    return candidates.filter((b) => beadMatches(db, b, q)).slice(0, 12)
  }, [candidates, q, db])

  const [selectedId, setSelectedId] = useState<ID>('')
  useEffect(() => {
    setSelectedId(filtered[0]?.id ?? '')
  }, [filtered])

  const selected = candidates.find((b) => b.id === selectedId)

  const submit = async () => {
    if (!selected || !reason.trim() || !photosOk) return
    try {
      await repo.reportDiscrepancy({
        beadId: selected.id,
        type,
        reason: reason.trim(),
        responsibleUserId: responsibleUserId || undefined,
        locationId,
        exhibitionId,
        imageUrls: images,
      }, actor)
      setSubmittedBarcode(selected.barcode)
      // Reset for the next scan — teams typically report several in one session.
      setQ(''); setReason(''); setSelectedId(''); setImages([])
      if (fileInputRef.current) fileInputRef.current.value = ''
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to report discrepancy.')
    }
  }

  return (
    <Modal open onClose={onClose} title={`Report broken bead — ${locationLabel}`} wide footer={
      <>
        <button className="btn-ghost" onClick={onClose}>Close</button>
        <button className="btn-danger" disabled={!selected || !reason.trim() || !photosOk} onClick={submit}>
          <AlertTriangle size={14} /> Report {type}
        </button>
      </>
    }>
      <p className="text-sm text-ink-500">
        Use this when a bead is damaged in your workspace (e.g. mala maker breaks one while stringing). Scan or type the barcode of a bead at <strong>{locationLabel}</strong> — only items currently here are visible.
        <span className="block mt-1 text-ink-400">Missing beads are also caught automatically during <em>Transfer In</em> at Mumbai if you don't flag them here.</span>
      </p>

      {submittedBarcode && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 text-sm flex items-center gap-2">
          <Check size={14} /> Reported <code className="font-medium">{submittedBarcode}</code> as {type}. Scan the next one or close.
        </div>
      )}

      <Field label="Scan or search barcode">
        <div className="relative">
          <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            className="input pl-9"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (selected && reason.trim()) submit(); else (document.getElementById('rpt-reason') as HTMLTextAreaElement | null)?.focus() } }}
            placeholder={`e.g. RUD5MR${new Date().getFullYear()}…`}
          />
        </div>
      </Field>

      <div className="rounded-xl border border-ink-100 max-h-48 overflow-auto">
        {candidates.length === 0 ? (
          <div className="px-3 py-3 text-sm text-ink-400">No sellable beads available at this location.</div>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-3 text-sm text-ink-400">No match. Check the barcode or clear the search.</div>
        ) : filtered.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setSelectedId(b.id)}
            className={`w-full text-left flex items-center gap-2 px-3 py-2 text-sm border-b border-ink-50 last:border-b-0 ${selectedId === b.id ? 'bg-ink-900 text-white' : 'hover:bg-ink-50'}`}
          >
            <code className="font-medium">{b.barcode}</code>
            <span className={selectedId === b.id ? 'text-ink-200' : 'text-ink-500'}>{b.mukhi}M · {b.sizeTier}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Issue">
          <select className="input capitalize" value={type} onChange={(e) => setType(e.target.value as DiscrepancyType)}>
            <option value="broken">Broken</option>
            <option value="damaged">Damaged</option>
            <option value="missing">Missing</option>
          </select>
        </Field>
        <Field label="Responsible team member">
          <select className="input" value={responsibleUserId} onChange={(e) => setResponsibleUserId(e.target.value)}>
            <option value="">—</option>
            {eligibleResponsibleUsers.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Reason (required)">
        <textarea id="rpt-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>

      {photoRequired && (
        <Field
          label="Photo evidence (required)"
          hint="At least one photo is required. Use phone camera or upload from gallery."
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            onChange={(e) => handleFiles(e.target.files)}
            className="block w-full text-sm text-ink-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-ink-100 file:text-ink-700 hover:file:bg-ink-200"
          />
          {images.length > 0 && (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 mt-2">
              {images.map((src, i) => (
                <div key={i} className="relative group">
                  <img src={src} alt={`evidence ${i + 1}`} className="h-20 w-full object-cover rounded-lg border border-ink-200" />
                  <button
                    type="button"
                    onClick={() => setImages((arr) => arr.filter((_, idx) => idx !== i))}
                    className="absolute -top-1.5 -right-1.5 bg-red-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition"
                    aria-label={`Remove photo ${i + 1}`}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {images.length === 0 && (
            <div className="mt-2 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
              <ImagePlus size={13} /> Add at least one photo to submit a {type} report.
            </div>
          )}
        </Field>
      )}

      <div className="text-[11px] text-ink-400">
        Tag: <strong>{locationLabel}</strong> · Reporter: <strong>{userName(db, actor)}</strong> · Audit-logged.
      </div>
    </Modal>
  )
}
