import type { BeadState, LotState, CombinationState, SaleStatus, TestPriority } from './types'

// Testing-request priority (set by the store, read by RRTL).
export const PRIORITY_META: Record<TestPriority, { label: string; chip: string; rank: number }> = {
  high: { label: 'High', chip: 'bg-red-100 text-red-700', rank: 0 },
  medium: { label: 'Medium', chip: 'bg-amber-100 text-amber-700', rank: 1 },
  low: { label: 'Low', chip: 'bg-ink-100 text-ink-600', rank: 2 },
}
export function priorityRank(p?: TestPriority): number {
  return p ? PRIORITY_META[p].rank : 3
}

// ============================================================================
// Inventory lifecycle state machine
// Two coupled machines: Lot (bulk, pre-cert) and Bead (unique, post-cert).
// Certification is the bridge: a lot is consumed to mint unique beads.
// ============================================================================

export const LOT_TRANSITIONS: Record<LotState, LotState[]> = {
  uninspected: ['visually_inspected'],
  visually_inspected: ['rejected', 'vendor_return', 'sent_to_lab'],
  rejected: ['vendor_return'],
  vendor_return: [],
  sent_to_lab: ['partially_certified', 'consumed'],
  partially_certified: ['consumed', 'sent_to_lab'],
  consumed: [],
}

export const BEAD_TRANSITIONS: Record<BeadState, BeadState[]> = {
  certified: ['sellable', 'archived'],
  sellable: ['reserved', 'sold', 'recombined', 'repacked', 'broken', 'missing', 'returned', 'archived'],
  reserved: ['sold', 'sellable', 'missing'],
  sold: ['returned'],
  returned: ['sellable', 'repacked', 'broken', 'archived'],
  missing: ['sellable', 'archived'], // recovered or written off
  broken: ['recombined', 'archived'],
  recombined: ['sellable', 'archived'],
  repacked: ['sellable', 'archived'],
  archived: [],
}

export const COMBINATION_TRANSITIONS: Record<CombinationState, CombinationState[]> = {
  assembled: ['sellable', 'broken'],
  sellable: ['reserved', 'sold', 'broken'],
  reserved: ['sold', 'sellable', 'broken'],
  sold: ['broken'],
  broken: [],
}

export const SALE_TRANSITIONS: Record<SaleStatus, SaleStatus[]> = {
  draft: ['finalized', 'void'],
  finalized: ['edited', 'void'],
  edited: ['edited', 'void'],
  void: [],
}

// Non-tested (NT) bulk lot states — pre-certification inventory held at Store T / S / RRTL.
export const NT_LOT_STATES: LotState[] = ['uninspected', 'visually_inspected', 'sent_to_lab', 'partially_certified']
export function isNonTested(s: LotState): boolean {
  return NT_LOT_STATES.includes(s)
}

export function canTransitionBead(from: BeadState, to: BeadState): boolean {
  return BEAD_TRANSITIONS[from]?.includes(to) ?? false
}
export function canTransitionLot(from: LotState, to: LotState): boolean {
  return LOT_TRANSITIONS[from]?.includes(to) ?? false
}
export function nextBeadStates(from: BeadState): BeadState[] {
  return BEAD_TRANSITIONS[from] ?? []
}
export function nextLotStates(from: LotState): LotState[] {
  return LOT_TRANSITIONS[from] ?? []
}

// ---------------------------------------------------------------------------
// Display metadata (labels + Tailwind chip colors) for every state
// ---------------------------------------------------------------------------
type StateMeta = { label: string; chip: string; dot: string }

export const BEAD_STATE_META: Record<BeadState, StateMeta> = {
  certified: { label: 'Certified', chip: 'bg-indigo-100 text-indigo-700', dot: 'bg-indigo-500' },
  sellable: { label: 'Sellable', chip: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500' },
  reserved: { label: 'Reserved', chip: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500' },
  sold: { label: 'Sold', chip: 'bg-ink-200 text-ink-700', dot: 'bg-ink-500' },
  returned: { label: 'Returned', chip: 'bg-orange-100 text-orange-700', dot: 'bg-orange-500' },
  missing: { label: 'Missing', chip: 'bg-red-100 text-red-700', dot: 'bg-red-500' },
  broken: { label: 'Broken', chip: 'bg-rose-100 text-rose-700', dot: 'bg-rose-500' },
  recombined: { label: 'Recombined', chip: 'bg-violet-100 text-violet-700', dot: 'bg-violet-500' },
  repacked: { label: 'Repacked', chip: 'bg-teal-100 text-teal-700', dot: 'bg-teal-500' },
  archived: { label: 'Archived', chip: 'bg-ink-100 text-ink-500', dot: 'bg-ink-400' },
}

export const LOT_STATE_META: Record<LotState, StateMeta> = {
  uninspected: { label: 'Uninspected', chip: 'bg-ink-100 text-ink-600', dot: 'bg-ink-400' },
  visually_inspected: { label: 'Inspected', chip: 'bg-blue-100 text-blue-700', dot: 'bg-blue-500' },
  rejected: { label: 'Rejected', chip: 'bg-red-100 text-red-700', dot: 'bg-red-500' },
  vendor_return: { label: 'Vendor Return', chip: 'bg-orange-100 text-orange-700', dot: 'bg-orange-500' },
  sent_to_lab: { label: 'At RRTL Lab', chip: 'bg-purple-100 text-purple-700', dot: 'bg-purple-500' },
  partially_certified: { label: 'Partly Certified', chip: 'bg-indigo-100 text-indigo-700', dot: 'bg-indigo-500' },
  consumed: { label: 'Consumed', chip: 'bg-ink-100 text-ink-500', dot: 'bg-ink-400' },
}

export const COMBINATION_STATE_META: Record<CombinationState, StateMeta> = {
  assembled: { label: 'Assembled', chip: 'bg-indigo-100 text-indigo-700', dot: 'bg-indigo-500' },
  sellable: { label: 'Sellable', chip: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500' },
  reserved: { label: 'Reserved', chip: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500' },
  sold: { label: 'Sold', chip: 'bg-ink-200 text-ink-700', dot: 'bg-ink-500' },
  broken: { label: 'Broken', chip: 'bg-rose-100 text-rose-700', dot: 'bg-rose-500' },
}

export function beadStateMeta(s: BeadState): StateMeta {
  return BEAD_STATE_META[s]
}
export function lotStateMeta(s: LotState): StateMeta {
  return LOT_STATE_META[s]
}
