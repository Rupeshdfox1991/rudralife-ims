import { customAlphabet } from 'nanoid'

const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
const nano = customAlphabet(alphabet, 12)

export function uid(prefix = ''): string {
  return prefix ? `${prefix}_${nano()}` : nano()
}

/** Sequential business code, e.g. seqCode('INW', 2026, 7) => 'INW-2026-0007' */
export function seqCode(prefix: string, year: number, n: number, pad = 4): string {
  return `${prefix}-${year}-${String(n).padStart(pad, '0')}`
}
