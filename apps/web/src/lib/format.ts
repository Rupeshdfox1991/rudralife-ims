import { clsx, type ClassValue } from 'clsx'

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs)
}

const IST = 'Asia/Kolkata'

const inrFmt = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

export function inr(n: number | undefined | null): string {
  if (n == null || Number.isNaN(n)) return '₹0'
  return inrFmt.format(n)
}

export function compactInr(n: number): string {
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`
  if (Math.abs(n) >= 1e3) return `₹${(n / 1e3).toFixed(1)}K`
  return inr(n)
}

export function formatDate(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-IN', {
    timeZone: IST,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/**
 * Compact date-range formatter — collapses redundant parts when start + end
 * share the same month / year so the label stays scannable. Examples:
 *   same month, same year:  "18–21 Jun 2026"
 *   diff month, same year:  "28 Jun – 2 Jul 2026"
 *   diff year:              "28 Dec 2026 – 2 Jan 2027"
 *   single day:             "18 Jun 2026"
 */
export function formatDateRange(startIso?: string, endIso?: string): string {
  if (!startIso) return '—'
  if (!endIso || startIso === endIso) return formatDate(startIso)
  const s = new Date(startIso)
  const e = new Date(endIso)
  // Use IST for comparison so events near midnight don't shift month/year.
  const sIst = s.toLocaleString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' })
  const eIst = e.toLocaleString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' })
  const sParts = sIst.split(' ')
  const eParts = eIst.split(' ')
  const sameMonth = sParts[1] === eParts[1] && sParts[2] === eParts[2]
  const sameYear = sParts[2] === eParts[2]
  if (sameMonth) return `${sParts[0]}–${eParts[0]} ${sParts[1]} ${sParts[2]}`
  if (sameYear) return `${sParts[0]} ${sParts[1]} – ${eParts[0]} ${eParts[1]} ${sParts[2]}`
  return `${sIst} – ${eIst}`
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: IST,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function relativeFromNow(iso?: string): string {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const days = Math.floor(diff / 86400000)
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days > 1 && days < 30) return `${days}d ago`
  if (days < 0 && days > -30) return `in ${-days}d`
  if (Math.abs(days) >= 30 && Math.abs(days) < 365) return `${Math.round(Math.abs(days) / 30)}mo ${days < 0 ? 'ahead' : 'ago'}`
  return formatDate(iso)
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso)
  d.setDate(d.getDate() + days)
  return d.toISOString()
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000)
}

export function nowISO(): string {
  return new Date().toISOString()
}

// Indian-system amount in words — "Rupees One Thousand Five Hundred Only". Used
// on Tally-style invoices ("Amount in words" is a standard field there).
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
function twoDigit(n: number): string {
  if (n < 20) return ONES[n]
  const t = Math.floor(n / 10); const o = n % 10
  return o === 0 ? TENS[t] : `${TENS[t]} ${ONES[o]}`
}
function threeDigit(n: number): string {
  const h = Math.floor(n / 100); const rest = n % 100
  const parts = []
  if (h > 0) parts.push(`${ONES[h]} Hundred`)
  if (rest > 0) parts.push(twoDigit(rest))
  return parts.join(' ')
}
export function amountInWordsIndian(amount: number): string {
  const rounded = Math.round(amount)
  if (rounded === 0) return 'Rupees Zero Only'
  let n = rounded
  const parts: string[] = []
  const crore = Math.floor(n / 10000000); n = n % 10000000
  const lakh = Math.floor(n / 100000); n = n % 100000
  const thousand = Math.floor(n / 1000); n = n % 1000
  if (crore > 0) parts.push(`${twoDigit(crore)} Crore`)
  if (lakh > 0) parts.push(`${twoDigit(lakh)} Lakh`)
  if (thousand > 0) parts.push(`${twoDigit(thousand)} Thousand`)
  if (n > 0) parts.push(threeDigit(n))
  return `Rupees ${parts.join(' ').trim()} Only`
}
