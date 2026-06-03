// ============================================================================
// CSV parser + serializer — small, zero-dependency, RFC 4180-aware enough for
// the legacy data importer. Handles:
//   • UTF-8 BOM (Excel often prepends ﻿)
//   • Quoted fields with embedded commas / newlines / doubled-quote escape
//   • Blank lines and trailing whitespace
//   • Header-row → object hash so callers index by column name, not index
// ============================================================================

export interface CsvParseResult {
  headers: string[]
  rows: Record<string, string>[]
}

export function parseCsv(input: string): CsvParseResult {
  // Strip BOM
  let text = input.charCodeAt(0) === 0xFEFF ? input.slice(1) : input
  // Normalise line endings — CRLF / CR → LF
  text = text.replace(/\r\n?/g, '\n')

  const rows: string[][] = []
  let cur: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else { inQuotes = false }
      } else {
        field += ch
      }
    } else {
      if (ch === '"') { inQuotes = true }
      else if (ch === ',') { cur.push(field); field = '' }
      else if (ch === '\n') { cur.push(field); rows.push(cur); cur = []; field = '' }
      else { field += ch }
    }
  }
  // Tail — push the last field/row if any chars remained
  if (field.length > 0 || cur.length > 0) { cur.push(field); rows.push(cur) }
  // Drop fully-empty rows (Excel often appends a trailing newline)
  const cleaned = rows.filter((r) => r.length > 0 && r.some((c) => c.trim() !== ''))
  if (cleaned.length === 0) return { headers: [], rows: [] }

  const headers = cleaned[0].map((h) => h.trim())
  const records = cleaned.slice(1).map((cols) => {
    const obj: Record<string, string> = {}
    headers.forEach((h, idx) => { obj[h] = (cols[idx] ?? '').trim() })
    return obj
  })
  return { headers, rows: records }
}

/**
 * Serialise an array of objects back into a CSV string — used for the
 * "Download template" links and could be reused for an "export to CSV"
 * elsewhere. Header order is fixed by the caller, not by Object.keys.
 */
export function toCsv(headers: string[], rows: Record<string, string | number | undefined>[]): string {
  const esc = (v: string | number | undefined) => {
    if (v == null) return ''
    const s = String(v)
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
    return s
  }
  const out: string[] = []
  out.push(headers.map(esc).join(','))
  rows.forEach((r) => out.push(headers.map((h) => esc(r[h])).join(',')))
  return out.join('\n')
}

/** Trigger a download for an in-memory CSV string. */
export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** Normalise a phone string to digits-only — used for dedup. Last-10 wins so
 *  "+91 98200 11111" and "+1 (415) 98200 11111" don't collide. */
export function phoneDigits(raw: string): string {
  return raw.replace(/\D/g, '')
}
