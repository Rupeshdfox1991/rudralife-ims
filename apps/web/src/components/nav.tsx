import {
  LayoutDashboard, Boxes, PackagePlus, ClipboardCheck, FlaskConical, Tags, Combine,
  Tent, ScanLine, Users, MessageSquare, Scale, BarChart3, History, ShieldCheck, Settings, PackageSearch,
  ArrowUpFromLine, ArrowDownToLine, Store as StoreIcon, Upload,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { Permission } from '@/lib/rbac'
import type { Database, ID } from '@/lib/types'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
  perms: Permission[]                                  // visible if user has ANY of these
  /**
   * Optional extra gate evaluated AFTER permissions. Reusable hook for
   * context-sensitive visibility — currently unused, but kept as infrastructure
   * for any future nav item that needs more than role checks (e.g. "show only
   * if the user has pending tasks").
   */
  extraGate?: (db: Database, userId: ID, can: (p: Permission) => boolean) => boolean
}
export interface NavGroup {
  label: string
  items: NavItem[]
}

const sz = 18

export const NAV: NavGroup[] = [
  {
    label: 'Operations',
    items: [
      { to: '/', label: 'Dashboard', icon: <LayoutDashboard size={sz} />, perms: ['dashboard.view'] },
      { to: '/procurement', label: 'Procurement', icon: <PackagePlus size={sz} />, perms: ['procurement.manage'] },
      { to: '/non-tested', label: 'RAW - Non-Tested (NT)', icon: <PackageSearch size={sz} />, perms: ['inventory.view'] },
      { to: '/inspection', label: 'Inspection', icon: <ClipboardCheck size={sz} />, perms: ['inspection.manage'] },
      { to: '/lab', label: 'RRTL Lab', icon: <FlaskConical size={sz} />, perms: ['lab.manage'] },
      { to: '/catalog', label: 'Catalog & Pricing', icon: <Tags size={sz} />, perms: ['product.manage'] },
      { to: '/combinations', label: 'Products & Combinations', icon: <Combine size={sz} />, perms: ['combination.manage'] },
    ],
  },
  {
    label: 'Mumbai Main Store',
    items: [
      { to: '/inventory', label: 'View Stock', icon: <Boxes size={sz} />, perms: ['inventory.view'] },
      { to: '/transfer-out', label: 'Transfer Out', icon: <ArrowUpFromLine size={sz} />, perms: ['inventory.transition'] },
      { to: '/transfer-in', label: 'Transfer In', icon: <ArrowDownToLine size={sz} />, perms: ['inventory.transition'] },
    ],
  },
  {
    label: 'Founder Vault',
    items: [
      { to: '/vault', label: 'View Vault Stock', icon: <ShieldCheck size={sz} />, perms: ['costs.view'] },
      { to: '/vault/transfer-out', label: 'Transfer Out', icon: <ArrowUpFromLine size={sz} />, perms: ['costs.view'] },
    ],
  },
  {
    label: 'Exhibition',
    items: [
      // The Exhibitions list is now the single entry point for everything exhibition-related.
      // Team members click into THEIR exhibition card and operate from there (Lifecycle / Products / POS tabs).
      // Hiding the workspace tabs from non-rostered users keeps the nav uncluttered — they only see exhibitions
      // they actually work on (or all of them, if super admin).
      { to: '/exhibitions', label: 'Exhibitions', icon: <Tent size={sz} />, perms: ['exhibition.manage', 'exhibition.accept', 'exhibition.operate'] },
    ],
  },
  {
    label: 'Retail Outposts',
    items: [
      // Permanent stores (Delhi today; Bangalore, Chennai, … as we open more). Mirrors the
      // Exhibition group's pattern: one nav entry → list page → per-store workspace.
      { to: '/stores', label: 'Stores', icon: <StoreIcon size={sz} />, perms: ['store.accept', 'store.operate', 'exhibition.manage'] },
    ],
  },
  {
    label: 'Sales & Customers',
    items: [
      { to: '/pos', label: 'Point of Sale', icon: <ScanLine size={sz} />, perms: ['pos.sell'] },
      { to: '/customers', label: 'Customers', icon: <Users size={sz} />, perms: ['crm.view'] },
      { to: '/feedback', label: 'Feedback', icon: <MessageSquare size={sz} />, perms: ['feedback.manage'] },
    ],
  },
  {
    label: 'Oversight',
    items: [
      { to: '/reconciliation', label: 'Reconciliation', icon: <Scale size={sz} />, perms: ['reconciliation.manage', 'exhibition.operate', 'store.operate'] },
      { to: '/reports', label: 'Reports', icon: <BarChart3 size={sz} />, perms: ['reports.view'] },
      { to: '/audit', label: 'Audit Log', icon: <History size={sz} />, perms: ['audit.view'] },
      { to: '/users', label: 'Users & Roles', icon: <ShieldCheck size={sz} />, perms: ['users.manage'] },
      { to: '/import', label: 'Legacy data import', icon: <Upload size={sz} />, perms: ['users.manage'] },
      { to: '/settings', label: 'Settings', icon: <Settings size={sz} />, perms: ['dashboard.view'] },
    ],
  },
]
