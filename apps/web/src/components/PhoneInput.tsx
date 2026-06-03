// Phone number entry with a country picker. The picker drives the dial code
// (+91, +971, …) AND the country label so the operator sees which country
// they've selected at a glance. Storage stays a single combined string
// (`+91 99887 76655`) so existing Customer.phone records and downstream
// invoices keep working unchanged.

import { useMemo } from 'react'
import { Field } from '@/components/ui'

interface CountryEntry { code: string; dial: string; name: string }

// Curated list — India primary, common diaspora destinations + South Asian
// neighbours, GCC markets, and the major Western markets. Add to this list if
// a new corridor opens up; the picker stays a native <select> so 30-50 entries
// remain comfortable for the user.
export const COUNTRIES: CountryEntry[] = [
  { code: 'IN', dial: '+91', name: 'India' },
  { code: 'US', dial: '+1', name: 'United States' },
  { code: 'CA', dial: '+1', name: 'Canada' },
  { code: 'GB', dial: '+44', name: 'United Kingdom' },
  { code: 'AE', dial: '+971', name: 'United Arab Emirates' },
  { code: 'SG', dial: '+65', name: 'Singapore' },
  { code: 'AU', dial: '+61', name: 'Australia' },
  { code: 'NZ', dial: '+64', name: 'New Zealand' },
  { code: 'NP', dial: '+977', name: 'Nepal' },
  { code: 'LK', dial: '+94', name: 'Sri Lanka' },
  { code: 'BD', dial: '+880', name: 'Bangladesh' },
  { code: 'BT', dial: '+975', name: 'Bhutan' },
  { code: 'MV', dial: '+960', name: 'Maldives' },
  { code: 'PK', dial: '+92', name: 'Pakistan' },
  { code: 'MY', dial: '+60', name: 'Malaysia' },
  { code: 'TH', dial: '+66', name: 'Thailand' },
  { code: 'ID', dial: '+62', name: 'Indonesia' },
  { code: 'JP', dial: '+81', name: 'Japan' },
  { code: 'CN', dial: '+86', name: 'China' },
  { code: 'HK', dial: '+852', name: 'Hong Kong' },
  { code: 'KR', dial: '+82', name: 'South Korea' },
  { code: 'SA', dial: '+966', name: 'Saudi Arabia' },
  { code: 'QA', dial: '+974', name: 'Qatar' },
  { code: 'KW', dial: '+965', name: 'Kuwait' },
  { code: 'OM', dial: '+968', name: 'Oman' },
  { code: 'BH', dial: '+973', name: 'Bahrain' },
  { code: 'DE', dial: '+49', name: 'Germany' },
  { code: 'FR', dial: '+33', name: 'France' },
  { code: 'IT', dial: '+39', name: 'Italy' },
  { code: 'ES', dial: '+34', name: 'Spain' },
  { code: 'NL', dial: '+31', name: 'Netherlands' },
  { code: 'CH', dial: '+41', name: 'Switzerland' },
  { code: 'IE', dial: '+353', name: 'Ireland' },
  { code: 'ZA', dial: '+27', name: 'South Africa' },
  { code: 'KE', dial: '+254', name: 'Kenya' },
  { code: 'MU', dial: '+230', name: 'Mauritius' },
]

const DEFAULT_COUNTRY = COUNTRIES[0]

// Parse a stored phone string into its dial code + local number. Matches the
// LONGEST known dial-code prefix so `+971…` doesn't get mis-parsed as `+9 71…`.
// Empty or missing values fall back to the +91 default so the form starts on
// India without the operator having to pick the country first.
function parsePhone(raw: string): { dial: string; local: string } {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return { dial: DEFAULT_COUNTRY.dial, local: '' }
  if (!trimmed.startsWith('+')) return { dial: DEFAULT_COUNTRY.dial, local: trimmed }
  const dials = [...new Set(COUNTRIES.map((c) => c.dial))].sort((a, b) => b.length - a.length)
  for (const dial of dials) {
    if (trimmed.startsWith(dial)) return { dial, local: trimmed.slice(dial.length).trimStart() }
  }
  return { dial: DEFAULT_COUNTRY.dial, local: trimmed }
}

interface PhoneInputProps {
  value: string
  onChange: (combined: string) => void
  /** Fires whenever the country picker changes — pass-through so the parent
   *  can mirror the country into the customer's billing/shipping address. */
  onCountryChange?: (country: string) => void
  placeholder?: string
  autoFocus?: boolean
  className?: string
  /** Surfaces the * marker on both internal field labels. */
  required?: boolean
}

export function PhoneInput({ value, onChange, onCountryChange, placeholder, autoFocus, className, required }: PhoneInputProps) {
  const { dial, local } = useMemo(() => parsePhone(value), [value])
  // Resolve the country from the parsed dial. When two countries share a dial
  // (e.g. +1 → US/Canada) the picker's value disambiguates by ISO code, so
  // re-selecting the country round-trips correctly through `parsePhone`.
  const selected = COUNTRIES.find((c) => c.dial === dial) ?? DEFAULT_COUNTRY

  const setCountry = (code: string) => {
    const next = COUNTRIES.find((c) => c.code === code) ?? DEFAULT_COUNTRY
    const combined = local ? `${next.dial} ${local}` : next.dial
    onChange(combined)
    onCountryChange?.(next.name)
  }
  const setLocal = (raw: string) => {
    const cleaned = raw.replace(/^\++/, '').trimStart()
    const combined = cleaned ? `${selected.dial} ${cleaned}` : selected.dial
    onChange(combined)
  }

  const star = required ? <span className="text-rose-600">*</span> : null
  return (
    <div className={`grid grid-cols-[7rem_minmax(0,1fr)] gap-2 ${className ?? ''}`}>
      <Field label={<>Country code {star}</>} hint={selected.name}>
        <select
          className="input w-full font-mono text-sm"
          value={selected.code}
          onChange={(e) => setCountry(e.target.value)}
          aria-label="Country code"
          title={selected.name}
        >
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.dial}</option>)}
        </select>
      </Field>
      <Field label={<>Mobile number {star}</>}>
        <input
          type="tel"
          inputMode="tel"
          className="input w-full"
          value={local}
          onChange={(e) => setLocal(e.target.value)}
          placeholder={placeholder ?? '99887 76655'}
          autoFocus={autoFocus}
        />
      </Field>
    </div>
  )
}

/** Best-effort country name resolved from a stored phone string. Useful when
 *  rendering customer records on invoices / detail pages so the operator can
 *  glance the country without opening the edit form. Falls back to India when
 *  the dial code can't be matched. */
export function countryFromPhone(raw: string): string {
  const { dial } = parsePhone(raw)
  return (COUNTRIES.find((c) => c.dial === dial) ?? DEFAULT_COUNTRY).name
}

/** Local-only digit count for a phone string — strips the dial code FIRST so
 *  "+91 12" reports 2, not 4. Used by the customer-lookup matcher's threshold
 *  so the first couple of local digits don't trip a +91-prefixed false match. */
export function localPhoneDigits(raw: string): string {
  const { local } = parsePhone(raw)
  return local.replace(/\D/g, '')
}
