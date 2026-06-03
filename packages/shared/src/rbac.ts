import type { Role } from './types'

// ============================================================================
// Role-based access control — granular permission matrix.
// In production these map 1:1 to Supabase Row-Level-Security policies.
// ============================================================================

export type Permission =
  | 'dashboard.view'
  | 'procurement.manage'
  | 'inspection.manage'
  | 'lab.manage'
  | 'product.manage'
  | 'inventory.view'
  | 'inventory.transition'
  | 'combination.manage'
  | 'exhibition.manage'
  | 'exhibition.accept'
  | 'exhibition.operate' // on-site exhibition team: received inventory, create/break/convert, exhibition POS
  | 'store.accept' // retail-store recommender: accept inward dispatches at a destination store (Delhi, etc.)
  | 'store.operate' // retail-store team: store POS + inventory view for their assigned store(s)
  | 'pos.sell'
  | 'pos.edit'
  | 'pos.approve'
  | 'reconciliation.manage'
  | 'reconciliation.approve'
  | 'crm.view'
  | 'crm.manage'
  | 'feedback.manage'
  | 'reports.view'
  | 'reports.executive'
  | 'users.manage'
  | 'audit.view'
  | 'costs.view' // purchase/cost price — super admin (founder) only
  | 'help.view' // Help Center access — founder + admin only (everyone else relies on training)

const ALL: Permission[] = [
  'dashboard.view', 'procurement.manage', 'inspection.manage', 'lab.manage', 'product.manage',
  'inventory.view', 'inventory.transition', 'combination.manage', 'exhibition.manage', 'exhibition.accept', 'exhibition.operate',
  'store.accept', 'store.operate',
  'pos.sell', 'pos.edit', 'pos.approve', 'reconciliation.manage', 'reconciliation.approve',
  'crm.view', 'crm.manage', 'feedback.manage', 'reports.view', 'reports.executive', 'users.manage', 'audit.view', 'costs.view',
  'help.view',
]

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  founder: ALL, // super admin — the only role that can see purchase/cost prices
  admin: ALL.filter((p) => p !== 'reconciliation.approve' && p !== 'costs.view'), // founder is the final approver & sole cost-viewer
  warehouse_manager: [
    'dashboard.view', 'procurement.manage', 'inspection.manage', 'product.manage',
    'inventory.view', 'inventory.transition', 'combination.manage', 'exhibition.manage', 'reconciliation.manage',
    'reports.view', 'audit.view',
  ],
  store_team: [
    'dashboard.view', 'procurement.manage', 'inspection.manage',
    'inventory.view', 'inventory.transition', 'combination.manage',
  ],
  inspection_team: ['dashboard.view', 'inspection.manage', 'inventory.view'],
  lab_team: ['dashboard.view', 'lab.manage', 'inventory.view', 'combination.manage'],
  // Exhibition team — they work from the Exhibitions page (on-site stock) + POS, and must
  // NOT see the central Mumbai Main Store / RAW-NT inventory (no inventory.view).
  // Recommenders + accountants also get the store.* perms so that the same people can
  // run a permanent retail outpost (Delhi today) — visibility is further narrowed by
  // userStores(db, userId) so they only see stores they're actually rostered on.
  recommender: [
    'dashboard.view', 'exhibition.accept', 'exhibition.operate', 'store.accept', 'store.operate',
    'pos.sell', 'pos.approve', 'feedback.manage', 'reports.view',
  ],
  accountant: ['dashboard.view', 'exhibition.operate', 'store.operate', 'pos.sell', 'pos.edit', 'reports.view'],
  mala_maker: ['dashboard.view', 'combination.manage', 'inventory.view', 'exhibition.operate', 'store.operate'],
  // Customer data (crm.view / crm.manage) is restricted to founder + admin by
  // default. Support / recommender / other roles can be granted access on a
  // per-user basis via Users → Manage permissions (extraPermissions). The
  // POS Customer Lookup widget (search-by-phone/email to bill a customer) is
  // intentionally NOT gated by crm.view so field teams can still ring up
  // sales without exposing the central customer master.
  support: ['dashboard.view', 'feedback.manage'],
}

export function can(role: Role | undefined, permission: Permission): boolean {
  if (!role) return false
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

export function canAny(role: Role | undefined, permissions: Permission[]): boolean {
  return permissions.some((p) => can(role, p))
}

export const ROLE_LABELS: Record<Role, string> = {
  founder: 'Founder',
  admin: 'Administrator',
  warehouse_manager: 'Warehouse Manager',
  store_team: 'Store Team',
  inspection_team: 'Inspection Team',
  lab_team: 'RRTL Lab Team',
  recommender: 'Recommender',
  accountant: 'Accountant',
  mala_maker: 'Mala Maker',
  support: 'Customer Support',
}
