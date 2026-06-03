import { useState, useEffect, useRef, useMemo } from 'react'
import { CheckCircle2, X, UserPlus, UserCog, ShieldCheck } from 'lucide-react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { Card, Field } from '@/components/ui'
import { findCustomerByContact } from '@/lib/selectors'
import { COUNTRIES, DEFAULT_COUNTRY, statesFor, citiesFor } from '@/lib/locations'
import { PhoneInput, localPhoneDigits } from '@/components/PhoneInput'
import type { Address, Customer, ID } from '@/lib/types'

// ============================================================================
// CustomerLookup — full-width customer entry / lookup for every billing surface.
//
// Design rules locked with the client:
//   1. NO dropdown. Customers must be looked up by phone or email.
//   2. Every form field is open by default — Name, Phone, Email, Gotra,
//      Billing address (5 fields), Shipping address (5 fields). No collapsible
//      sections, no "show more" toggles for the form itself.
//   3. When a phone or email matches an existing record, the form auto-fills
//      with that customer's master data and switches into EDIT MODE. The
//      billing person can edit any field, and saving propagates the edit to
//      the customer master (single source of truth).
//   4. Past invoices are immutable: each Sale carries a customerSnapshot
//      frozen at billing time, so edits to the master never retroactively
//      change historical bills. The Save button shows a small reassurance note.
//   5. Once a customer is picked (existing or new), the form collapses to a
//      summary card with a Change button so the bill always points to a real
//      customer record.
// ============================================================================

interface Props {
  value: ID | null
  onChange: (id: ID | null) => void
  actor: ID
}

export function CustomerLookup({ value, onChange, actor }: Props) {
  const db = useDb()
  const selected = value ? db.customers.find((c) => c.id === value) : null
  if (selected) return <SelectedCard customer={selected} onChange={() => onChange(null)} />
  return <LookupOrEditForm onPick={onChange} actor={actor} />
}

function SelectedCard({ customer, onChange }: { customer: Customer; onChange: () => void }) {
  const billing = formatAddressOneLine(customer.billingAddress) || customer.city
  return (
    <Card className="p-3 bg-emerald-50 border-emerald-200">
      <div className="flex items-start gap-2">
        <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-ink-900">{customer.name}</div>
          <div className="text-xs text-ink-600 mt-0.5">
            {customer.phone}{customer.email ? ` · ${customer.email}` : ''}
          </div>
          {(customer.gotra || billing) && (
            <div className="text-[11px] text-ink-500 mt-0.5">
              {customer.gotra && <>Gotra: <strong>{customer.gotra}</strong></>}
              {customer.gotra && billing && ' · '}
              {billing}
            </div>
          )}
        </div>
        <button onClick={onChange} className="btn-ghost text-xs shrink-0"><X size={12} /> Change</button>
      </div>
    </Card>
  )
}

function LookupOrEditForm({ onPick, actor }: { onPick: (id: ID) => void; actor: ID }) {
  const db = useDb()
  const [name, setName] = useState('')
  // Phone defaults to the +91 dial code so the operator can just type the
  // local number; PhoneInput surfaces a country picker that mirrors the
  // selection into billing/shipping.country below.
  const [phone, setPhone] = useState('+91 ')
  const [email, setEmail] = useState('')
  const [gotra, setGotra] = useState('')
  const [billing, setBilling] = useState<Address>({})
  const [shipping, setShipping] = useState<Address>({})
  const [shipSame, setShipSame] = useState(true)
  // When set, the form is editing an existing customer master record. Save fires
  // an updateCustomer call; clearing the contact unlinks and reverts to "new" mode.
  const [linkedId, setLinkedId] = useState<ID | null>(null)
  // Ref guard so we don't clobber the user's in-flight typing whenever React
  // re-renders. We only auto-fill from a match exactly ONCE per detected match.
  const lastLinkedRef = useRef<ID | null>(null)

  // Live match — runs on every keystroke. The first time we see a new match id,
  // we adopt the customer's master values into the form. After that the user
  // edits freely; we only re-link if they erase the contact and a different one matches.
  // Lookup gated on LOCAL digits — the dial-code prefix doesn't count toward
  // the threshold, and findCustomerByContact additionally requires 6+ local
  // digits before it returns a match.
  const phoneMatch = localPhoneDigits(phone).length >= 6 ? findCustomerByContact(db, phone) : undefined
  const emailMatch = email.includes('@') ? findCustomerByContact(db, email) : undefined
  const match = phoneMatch ?? emailMatch

  useEffect(() => {
    if (match && match.id !== lastLinkedRef.current) {
      // Adopt the master values into the form once.
      setName(match.name)
      setPhone(match.phone)
      setEmail(match.email ?? '')
      setGotra(match.gotra ?? '')
      setBilling(match.billingAddress ? { ...match.billingAddress } : {})
      setShipping(match.shippingAddress ? { ...match.shippingAddress } : {})
      setShipSame(!match.shippingAddress)
      setLinkedId(match.id)
      lastLinkedRef.current = match.id
    } else if (!match && linkedId) {
      // Contact was cleared / changed away from the matched record — unlink so
      // Save creates a new customer instead of updating someone unrelated.
      setLinkedId(null)
      lastLinkedRef.current = null
    }
  }, [match, linkedId])

  const isEditing = linkedId !== null
  const canSave = name.trim().length > 0 && phone.trim().length > 0

  const submit = async () => {
    if (!canSave) return
    const data = {
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim() || undefined,
      gotra: gotra.trim() || undefined,
      billingAddress: anyFilled(billing) ? billing : undefined,
      shippingAddress: shipSame ? undefined : (anyFilled(shipping) ? shipping : undefined),
      city: billing.city || undefined,
    }
    try {
      if (isEditing && linkedId) {
        // Edits propagate to the master. Past invoices keep their frozen snapshot.
        await repo.updateCustomer(linkedId, data, actor)
        onPick(linkedId)
      } else {
        const c = await repo.createCustomer(data, actor)
        onPick(c.id)
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to save customer.')
    }
  }

  return (
    <Card className="p-5">
      <div className="flex items-center gap-3 mb-1">
        <div className="grid place-items-center bg-brand-100 text-brand-700 rounded-xl h-10 w-10 shrink-0">
          {isEditing ? <UserCog size={20} /> : <UserPlus size={20} />}
        </div>
        <div>
          <div className="font-semibold text-ink-900">Customer</div>
          <div className="text-xs text-ink-500">
            {isEditing
              ? 'Existing customer — edits will update the master record.'
              : 'Type the phone or email — we\'ll match an existing customer or save a new one.'}
          </div>
        </div>
        {isEditing && (
          <span className="ml-auto chip bg-amber-100 text-amber-700 text-[11px]">Editing master</span>
        )}
      </div>

      <div className="text-[11px] uppercase tracking-wide text-ink-400 mt-4 mb-1">Contact</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Field label="Name *"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoFocus /></Field>
        <Field label="Gotra (optional)"><input className="input" value={gotra} onChange={(e) => setGotra(e.target.value)} placeholder="e.g. Bharadwaj" /></Field>
        <div className="sm:col-span-2">
          <PhoneInput
            value={phone}
            onChange={setPhone}
            onCountryChange={(country) => {
              setBilling((b) => ({ ...b, country }))
              if (shipSame) setShipping((s) => ({ ...s, country }))
            }}
            required
          />
        </div>
        <Field label="Email"><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" /></Field>
      </div>

      <div className="text-[11px] uppercase tracking-wide text-ink-400 mt-4 mb-1">Billing address</div>
      <AddressFields value={billing} onChange={setBilling} />

      <label className="flex items-center gap-2 text-sm text-ink-700 mt-4 mb-2">
        <input type="checkbox" checked={shipSame} onChange={(e) => setShipSame(e.target.checked)} />
        Shipping address is the same as billing
      </label>

      {!shipSame && (
        <>
          <div className="text-[11px] uppercase tracking-wide text-ink-400 mt-2 mb-1">Shipping address</div>
          <AddressFields value={shipping} onChange={setShipping} />
        </>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2 mt-5 pt-4 border-t border-ink-100">
        <div className="text-[11px] text-ink-500 sm:mr-auto flex items-center gap-1.5">
          <ShieldCheck size={12} className="text-emerald-600" />
          {isEditing
            ? 'Edits update the master record. Past invoices keep their original details.'
            : 'New customer is added to the master record.'}
        </div>
        <button
          type="button"
          className="btn-primary"
          disabled={!canSave}
          onClick={submit}
        >
          {isEditing ? <><UserCog size={14} /> Save changes &amp; use</> : <><UserPlus size={14} /> Add &amp; use</>}
        </button>
      </div>
    </Card>
  )
}

/**
 * Cascading address fields — Line 1/2 (free text), then Country → State → City
 * (datalist with type-ahead). Country defaults to India. When the country is
 * India, State is a dropdown of all 28 states + 8 UTs, and City suggests the
 * curated city list for the picked state but accepts any free-text city the
 * billing person types. Non-India countries fall back to free-text state +
 * city so foreign customers don't get blocked by a missing dataset.
 *
 * Exported for reuse on the Customers master page (Add Customer card +
 * EditCustomerModal use the same component).
 */
export function AddressFields({ value, onChange }: { value: Address; onChange: (a: Address) => void }) {
  const set = (patch: Partial<Address>) => onChange({ ...value, ...patch })
  // Effective country — empty value behaves as India for the cascade lookups
  // so the dropdowns work on a brand-new blank address.
  const country = value.country || DEFAULT_COUNTRY
  const states = useMemo(() => statesFor(country), [country])
  const cities = useMemo(() => citiesFor(country, value.state), [country, value.state])
  const stateListId = useMemo(() => `addr-states-${Math.random().toString(36).slice(2, 8)}`, [])
  const cityListId = useMemo(() => `addr-cities-${Math.random().toString(36).slice(2, 8)}`, [])

  // Picking a new country wipes state + city — the data sets are country-specific.
  const onCountryChange = (next: string) => onChange({ ...value, country: next, state: undefined, city: undefined })
  // Picking a new state wipes the chosen city — city suggestions are state-specific.
  const onStateChange = (next: string) => onChange({ ...value, state: next || undefined, city: undefined })

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Line 1"><input className="input" value={value.line1 ?? ''} onChange={(e) => set({ line1: e.target.value })} placeholder="Building / Street" /></Field>
        <Field label="Line 2"><input className="input" value={value.line2 ?? ''} onChange={(e) => set({ line2: e.target.value })} placeholder="Area / Landmark" /></Field>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Field label="Country">
          <select className="input" value={country} onChange={(e) => onCountryChange(e.target.value)}>
            {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="State">
          {states.length > 0 ? (
            <select className="input" value={value.state ?? ''} onChange={(e) => onStateChange(e.target.value)}>
              <option value="">Select a state…</option>
              {states.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          ) : (
            <input className="input" value={value.state ?? ''} onChange={(e) => onStateChange(e.target.value)} placeholder="State / Region" />
          )}
        </Field>
        <Field label="City">
          <input
            className="input"
            value={value.city ?? ''}
            onChange={(e) => set({ city: e.target.value })}
            list={cities.length > 0 ? cityListId : undefined}
            placeholder={cities.length > 0 ? 'Pick or type a city…' : 'City'}
          />
          {cities.length > 0 && (
            <datalist id={cityListId}>
              {cities.map((c) => <option key={c} value={c} />)}
            </datalist>
          )}
        </Field>
        <Field label="PIN code"><input className="input" value={value.pincode ?? ''} onChange={(e) => set({ pincode: e.target.value })} /></Field>
      </div>
      {/* stateListId reserved for future use — keeps cleanup easy if datalist replaces select */}
      <datalist id={stateListId}></datalist>
    </div>
  )
}

function anyFilled(a: Address): boolean {
  return !!(a.line1 || a.line2 || a.city || a.state || a.pincode)
}

export function formatAddressOneLine(a?: Address): string {
  if (!a) return ''
  return [a.line1, a.line2, a.city, a.state, a.pincode].filter(Boolean).join(', ')
}
export function formatAddressMultiLine(a?: Address): string[] {
  if (!a) return []
  const lines: string[] = []
  if (a.line1) lines.push(a.line1)
  if (a.line2) lines.push(a.line2)
  const cityLine = [a.city, a.state, a.pincode].filter(Boolean).join(', ')
  if (cityLine) lines.push(cityLine)
  return lines
}
