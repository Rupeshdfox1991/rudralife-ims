// ============================================================================
// Logistics providers (Indian couriers) — the dropdown source for website
// orders. Add new entries here; nothing else needs to change.
// "Other" lets the team type a custom courier name when none of the listed
// providers apply (small / regional couriers, white-glove personal delivery).
// ============================================================================

export const LOGISTICS_PROVIDERS = [
  'Delhivery',
  'Blue Dart',
  'DTDC',
  'FedEx',
  'India Post Speed Post',
  'Shiprocket',
  'XpressBees',
  'Ekart',
  'Ecom Express',
] as const

export const OTHER_PROVIDER = 'Other' as const

/** Returns true when the string is one of the canonical names above. */
export function isKnownProvider(name?: string): boolean {
  if (!name) return false
  return (LOGISTICS_PROVIDERS as readonly string[]).includes(name)
}
