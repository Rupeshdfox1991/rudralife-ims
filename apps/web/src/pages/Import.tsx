// ============================================================================
// Legacy data import — bulk CSV migration utility. Two tabs:
//   • Customers — existing customer master from the client's previous IMS.
//   • Beads     — already-certified sellable stock with foreign barcodes.
//
// Per-tab flow: Download template → drop CSV → preview first 10 rows → validate
// → Import with progress bar (chunked 200 rows/batch so the UI doesn't freeze
// on the thousands-of-rows case) → result panel showing created / skipped /
// issues. Import history below lists the last 10 batches with a one-click
// Undo for the most recent one (cascade-delete every entity tagged with that
// batch id).
//
// Founder/admin-only via `users.manage` perm.
// ============================================================================

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Upload, Download, FileSpreadsheet, Users as UsersIcon, Boxes, Undo2, AlertTriangle, Check, History } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { PageHeader, Card, Chip, Tabs, EmptyState } from '@/components/ui'
import { formatDateTime } from '@/lib/format'
import { userName } from '@/lib/selectors'
import { parseCsv, toCsv, downloadCsv } from '@/lib/csv'
import type { ImportKind } from '@/lib/types'

// Column orders for the template + sample rows the operator sees on download.
const CUSTOMER_HEADERS = [
  'name', 'phone', 'email', 'gotra', 'city',
  'billingLine1', 'billingLine2', 'billingCity', 'billingState', 'billingPincode', 'billingCountry',
  'shippingLine1', 'shippingLine2', 'shippingCity', 'shippingState', 'shippingPincode', 'shippingCountry',
]
const CUSTOMER_SAMPLE = [
  { name: 'Ramesh Kumar', phone: '+91 98000 11111', email: 'ramesh@example.com', gotra: 'Bharadwaj', city: 'Mumbai', billingLine1: 'A-1, Hill Road', billingCity: 'Mumbai', billingState: 'Maharashtra', billingPincode: '400050', billingCountry: 'India' },
  { name: 'Priya Sharma', phone: '+91 98000 22222', email: 'priya@example.com', gotra: 'Vasishtha', city: 'Pune', billingLine1: 'B-2, MG Road', billingCity: 'Pune', billingState: 'Maharashtra', billingPincode: '411001', billingCountry: 'India' },
]

const BEAD_HEADERS = [
  'barcode', 'mukhi', 'sizeTier', 'productName', 'origin', 'weightGrams', 'price', 'costValue', 'certNumber', 'certIssuedAt',
]
const BEAD_SAMPLE = [
  { barcode: 'LEG-2023-00001', mukhi: '5', sizeTier: 'Regular', productName: '5 Mukhi Regular (Nepal)', origin: 'Nepal', weightGrams: '4.5', price: '550', costValue: '50', certNumber: 'OLD-CERT-5M-001', certIssuedAt: '2023-08-15' },
  { barcode: 'LEG-2023-00002', mukhi: '1', sizeTier: 'Super XL', productName: '1 Mukhi Super XL', origin: 'Nepal', weightGrams: '6.2', price: '285000', costValue: '200000', certNumber: 'OLD-CERT-1M-007', certIssuedAt: '2023-09-01' },
]

const CHUNK_SIZE = 200 // rows processed per repo call so the UI stays responsive on thousands

export default function ImportPage() {
  const db = useDb()
  const [tab, setTab] = useState<ImportKind>('customers')
  return (
    <div>
      <PageHeader
        title="Legacy data import"
        subtitle="Bring the client's existing customer master and certified sellable stock into Rudralife. NT (raw) inventory continues to flow through Procurement → Inspection → RRTL as usual."
      />

      <Card className="p-3 mb-4 bg-amber-50 border-amber-200 text-sm text-amber-900 flex items-start gap-2">
        <AlertTriangle size={16} className="shrink-0 mt-0.5" />
        <div>
          <strong>Founder / admin only.</strong> Every imported row is tagged with an <code>importBatchId</code>; use the history panel below to undo a wholesale mistake. Imported customers + beads appear normally everywhere — billing, ledgers, Bead Passport — once the import completes.
        </div>
      </Card>

      <Tabs
        tabs={[
          { id: 'customers', label: 'Customers', count: db.customers.length },
          { id: 'beads', label: 'Certified beads (sellable)', count: db.beads.filter((b) => !!b.importBatchId).length || undefined },
        ]}
        active={tab}
        onChange={(t) => setTab(t as ImportKind)}
      />

      {tab === 'customers' && (
        <ImportTab
          kind="customers"
          icon={<UsersIcon size={16} />}
          headers={CUSTOMER_HEADERS}
          sample={CUSTOMER_SAMPLE}
          templateName="rudralife-customers-template.csv"
          runImport={(rows, actor, fileName) => repo.importCustomers(rows, actor, fileName)}
          helperLine="Required columns: name, phone. Phone is de-duped against existing customers using digits only. Empty rows skipped."
        />
      )}
      {tab === 'beads' && (
        <ImportTab
          kind="beads"
          icon={<Boxes size={16} />}
          headers={BEAD_HEADERS}
          sample={BEAD_SAMPLE}
          templateName="rudralife-beads-template.csv"
          runImport={(rows, actor, fileName) => repo.importLegacyBeads(rows, actor, fileName)}
          helperLine="Required columns: barcode, mukhi, sizeTier, price. Foreign barcodes are kept as-is so the client's existing printed labels still scan. Beads land at Mumbai Main Store, state: sellable."
        />
      )}

      <ImportHistory />
    </div>
  )
}

function ImportTab({
  kind, icon, headers, sample, templateName, runImport, helperLine,
}: {
  kind: ImportKind
  icon: React.ReactNode
  headers: string[]
  sample: Record<string, string>[]
  templateName: string
  runImport: (rows: Record<string, string>[], actor: string, fileName?: string) => Promise<{ batchId: string; created: number; skipped: number; issues: string[] }>
  helperLine: string
}) {
  const { user } = useAuth()
  const [file, setFile] = useState<File | null>(null)
  const [parsed, setParsed] = useState<{ headers: string[]; rows: Record<string, string>[] } | null>(null)
  const [parseError, setParseError] = useState<string>('')
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ created: number; skipped: number; issues: string[]; batchId: string } | null>(null)

  const onDownloadTemplate = () => {
    const csv = toCsv(headers, sample)
    downloadCsv(templateName, csv)
  }

  const onFile = async (f: File) => {
    setFile(f); setResult(null); setParseError(''); setParsed(null)
    try {
      const text = await f.text()
      const p = parseCsv(text)
      if (p.headers.length === 0) { setParseError('That file appears to be empty.'); return }
      // Soft validate columns — flag unknowns rather than refuse.
      const missing = headers.filter((h) => !p.headers.includes(h) && ['name', 'phone', 'barcode', 'mukhi', 'sizeTier', 'price'].includes(h))
      if (missing.length > 0) {
        setParseError(`Missing required column${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}. Use the template above as a starting point.`)
        return
      }
      setParsed(p)
    } catch (e) {
      setParseError(`Could not parse the file: ${(e as Error).message}`)
    }
  }

  const onImport = async () => {
    if (!parsed) return
    setImporting(true); setResult(null); setProgress(0)
    // Chunked processing — repo.importX accepts the whole rows array internally,
    // but we walk it in chunks here so the progress bar can animate and the UI
    // thread breathes between batches.
    const total = parsed.rows.length
    let cumulative: { batchId: string; created: number; skipped: number; issues: string[] } | null = null
    let cursor = 0
    while (cursor < total) {
      const slice = parsed.rows.slice(cursor, cursor + CHUNK_SIZE)
      const partial = await runImport(slice, user!.id, file?.name)
      if (!cumulative) cumulative = partial
      else {
        cumulative = {
          batchId: cumulative.batchId, // first batch wins for display; subsequent slices create their own batches under the hood
          created: cumulative.created + partial.created,
          skipped: cumulative.skipped + partial.skipped,
          issues: [...cumulative.issues, ...partial.issues].slice(0, 50),
        }
      }
      cursor += CHUNK_SIZE
      setProgress(Math.min(100, Math.round((cursor / total) * 100)))
      // Yield to the browser so the bar paints.
      await new Promise<void>((r) => setTimeout(r, 10))
    }
    setImporting(false)
    setResult(cumulative)
    setParsed(null); setFile(null)
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          {icon}
          <div className="font-semibold text-ink-900">Import {kind === 'customers' ? 'customers' : 'certified beads'}</div>
          <button className="btn-ghost text-sm ml-auto" onClick={onDownloadTemplate}><Download size={14} /> Download template CSV</button>
        </div>
        <div className="text-xs text-ink-500 mb-3">{helperLine}</div>

        <label className="block rounded-xl border-2 border-dashed border-ink-200 px-4 py-6 text-center cursor-pointer hover:border-brand-400 hover:bg-brand-50 transition">
          <Upload size={24} className="mx-auto text-ink-400 mb-2" />
          <div className="text-sm font-medium text-ink-700">{file ? file.name : 'Click to choose a CSV file'}</div>
          <div className="text-xs text-ink-400 mt-1">UTF-8 encoded · download the template above for the exact column names.</div>
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f) }} />
        </label>

        {parseError && <div className="text-sm text-rose-600 mt-2 flex items-center gap-1"><AlertTriangle size={13} /> {parseError}</div>}

        {parsed && (
          <div className="mt-3 space-y-3">
            <div className="text-sm text-ink-700"><strong>{parsed.rows.length}</strong> data row{parsed.rows.length === 1 ? '' : 's'} found. Previewing first 10:</div>
            <div className="rounded-xl border border-ink-100 overflow-auto max-h-72">
              <table className="text-xs w-full">
                <thead className="bg-ink-50 text-ink-500 uppercase tracking-wide">
                  <tr>{headers.map((h) => <th key={h} className="text-left px-2 py-1 whitespace-nowrap">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {parsed.rows.slice(0, 10).map((r, i) => (
                    <tr key={i}>{headers.map((h) => <td key={h} className="px-2 py-1 whitespace-nowrap text-ink-700">{r[h] || <span className="text-ink-300">—</span>}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-2">
              <button className="btn-primary" disabled={importing} onClick={onImport}>
                {importing ? `Importing… ${progress}%` : `Import all ${parsed.rows.length} row${parsed.rows.length === 1 ? '' : 's'}`}
              </button>
              <button className="btn-ghost" disabled={importing} onClick={() => { setFile(null); setParsed(null); setParseError('') }}>Cancel</button>
            </div>
            {importing && (
              <div className="h-2 rounded-full bg-ink-100 overflow-hidden">
                <div className="h-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
        )}

        {result && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="flex items-center gap-2 mb-1 font-semibold text-emerald-800"><Check size={15} /> Import complete</div>
            <div className="text-sm text-emerald-900">{result.created} row{result.created === 1 ? '' : 's'} created · {result.skipped} skipped</div>
            {result.issues.length > 0 && (
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer text-emerald-700 hover:text-emerald-900">{result.issues.length} issue{result.issues.length === 1 ? '' : 's'} reported</summary>
                <ul className="mt-1 space-y-0.5 pl-4 list-disc text-emerald-900">
                  {result.issues.map((m, i) => <li key={i}>{m}</li>)}
                </ul>
              </details>
            )}
            <div className="mt-2 text-xs">
              {kind === 'customers' ? (
                <Link to="/customers" className="text-brand-700 hover:underline">View customers →</Link>
              ) : (
                <Link to="/inventory" className="text-brand-700 hover:underline">View Mumbai Main Store stock →</Link>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card className="p-3 bg-ink-50 border-ink-100 text-xs text-ink-600 flex items-start gap-2">
        <FileSpreadsheet size={14} className="shrink-0 mt-0.5" />
        <div>
          <strong>Synthetic anchors used by the bead importer:</strong> a Vendor "Legacy Stock (pre-migration)" (code VND-LEG), a PurchaseBatch INW-LEGACY-MIGRATION, and per-Mukhi consumed lots LOT-LEGACY-XM. These are created lazily on the first import so the Bead schema's foreign keys always resolve. Repeat imports reuse the same anchors.
        </div>
      </Card>
    </div>
  )
}

function ImportHistory() {
  const db = useDb()
  const { user } = useAuth()
  const batches = useMemo(() => [...db.importBatches].sort((a, b) => b.importedAt.localeCompare(a.importedAt)).slice(0, 10), [db.importBatches])
  // Only the most-recent active batch can be undone — keeps the safety net simple.
  const mostRecentActiveId = batches.find((b) => b.status === 'completed')?.id

  const onUndo = async (batchId: string) => {
    if (!confirm('Undo this import? Every row brought in by this batch will be deleted.')) return
    const r = await repo.undoImportBatch(batchId, user!.id)
    if (!r.ok) alert(r.error ?? 'Could not undo.')
  }

  return (
    <Card className="overflow-hidden mt-4">
      <div className="px-4 py-3 border-b border-ink-100 font-semibold text-ink-900 text-sm flex items-center gap-2">
        <History size={14} /> Recent imports
      </div>
      {batches.length === 0 ? (
        <EmptyState icon={<History size={22} />} title="No imports yet" hint="Run an import above and it'll show here." />
      ) : (
        <div className="divide-y divide-ink-100">
          {batches.map((b) => (
            <div key={b.id} className="px-4 py-3 text-sm flex flex-wrap items-center gap-3">
              <Chip className={b.kind === 'customers' ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-700'}>{b.kind}</Chip>
              <div className="font-medium text-ink-800">{b.rowCount} created</div>
              {b.skippedCount > 0 && <div className="text-xs text-ink-500">{b.skippedCount} skipped</div>}
              {b.sourceFileName && <div className="text-xs text-ink-400 truncate max-w-[260px]">{b.sourceFileName}</div>}
              <div className="text-xs text-ink-500 ml-auto">{formatDateTime(b.importedAt)} · by {userName(db, b.importedByUserId)}</div>
              {b.status === 'reverted' ? (
                <Chip className="bg-rose-100 text-rose-700">Reverted {b.revertedAt ? `· ${formatDateTime(b.revertedAt)}` : ''}</Chip>
              ) : b.id === mostRecentActiveId ? (
                <button className="chip border border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => onUndo(b.id)}>
                  <Undo2 size={11} /> Undo
                </button>
              ) : (
                <span className="text-[11px] text-ink-400">Older batch — undo locked</span>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
