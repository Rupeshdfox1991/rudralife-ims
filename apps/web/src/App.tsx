import { Routes, Route, Navigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { AppShell } from '@/components/AppShell'
import type { Permission } from '@/lib/rbac'
import Login from '@/pages/Login'
import Dashboard from '@/pages/Dashboard'
import Inventory, { NonTested, TransferOut, TransferIn, FounderVault, VaultTransferOut } from '@/pages/Inventory'
import ComingSoon from '@/pages/ComingSoon'
import Procurement from '@/pages/Procurement'
import Inspection from '@/pages/Inspection'
import Lab from '@/pages/Lab'
import Catalog from '@/pages/Catalog'
import Combinations from '@/pages/Combinations'
import Exhibitions, { ExhibitionDetailPage } from '@/pages/Exhibitions'
import StoresIndex, { StoreDetailPage } from '@/pages/Store'
import POS from '@/pages/POS'
import BillDetail from '@/pages/BillDetail'
import Customers, { CustomerDetailPage } from '@/pages/Customers'
import Feedback from '@/pages/Feedback'
import Reconciliation from '@/pages/Reconciliation'
import ReportsHub from '@/pages/reports/Hub'
import ReportRouteWrap from '@/pages/reports/RouteWrap'
import Audit from '@/pages/Audit'
import Users from '@/pages/Users'
import Settings from '@/pages/Settings'
import ImportPage from '@/pages/Import'
import HelpHub, { HelpSection } from '@/pages/Help'
import PublicFeedback from '@/pages/PublicFeedback'

function Protected({ perms, children }: { perms: Permission[]; children: ReactNode }) {
  const { canAny } = useAuth()
  return canAny(perms) ? <>{children}</> : <Navigate to="/" replace />
}

function Workspace() {
  const { user, loading } = useAuth()
  // Public, no-login route — customer-facing feedback form. Must be matched
  // BEFORE the login gate so the WhatsApp / email link opens regardless of
  // whether the customer has Rudralife credentials (they don't).
  const publicPath = typeof window !== 'undefined' && /^\/feedback\/[^/]+/.test(window.location.pathname)
  if (publicPath) {
    return (
      <Routes>
        <Route path="/feedback/:saleId" element={<PublicFeedback />} />
      </Routes>
    )
  }
  // While the boot-time /auth/me check is in flight, show a tiny brand splash
  // instead of flashing the login screen for users with a valid cookie.
  if (loading) {
    return (
      <div className="min-h-full flex items-center justify-center bg-gradient-to-br from-brand-50 to-amber-50">
        <div className="text-center">
          <div className="grid h-14 w-14 mx-auto place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white text-2xl font-bold shadow-lift">ॐ</div>
          <div className="text-xs text-ink-400 uppercase tracking-widest mt-3">Loading…</div>
        </div>
      </div>
    )
  }
  if (!user) return <Login />
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/inventory" element={<Protected perms={['inventory.view']}><Inventory /></Protected>} />
        <Route path="/transfer-out" element={<Protected perms={['inventory.transition']}><TransferOut /></Protected>} />
        <Route path="/transfer-in" element={<Protected perms={['inventory.transition']}><TransferIn /></Protected>} />
        <Route path="/vault" element={<Protected perms={['costs.view']}><FounderVault /></Protected>} />
        <Route path="/vault/transfer-out" element={<Protected perms={['costs.view']}><VaultTransferOut /></Protected>} />
        <Route path="/non-tested" element={<Protected perms={['inventory.view']}><NonTested /></Protected>} />
        <Route path="/procurement" element={<Protected perms={['procurement.manage']}><Procurement /></Protected>} />
        <Route path="/inspection" element={<Protected perms={['inspection.manage']}><Inspection /></Protected>} />
        <Route path="/lab" element={<Protected perms={['lab.manage']}><Lab /></Protected>} />
        <Route path="/catalog" element={<Protected perms={['product.manage']}><Catalog /></Protected>} />
        <Route path="/combinations" element={<Protected perms={['combination.manage']}><Combinations /></Protected>} />
        <Route path="/exhibitions" element={<Protected perms={['exhibition.manage', 'exhibition.accept', 'exhibition.operate']}><Exhibitions /></Protected>} />
        {/* Full-page detail — no modal, no backdrop, no accidental dismiss.
            URL pattern supports deep-linking direct to a tab (e.g. /exhibitions/exh1/pos). */}
        <Route path="/exhibitions/:exId" element={<Protected perms={['exhibition.manage', 'exhibition.accept', 'exhibition.operate']}><ExhibitionDetailPage /></Protected>} />
        <Route path="/exhibitions/:exId/:tab" element={<Protected perms={['exhibition.manage', 'exhibition.accept', 'exhibition.operate']}><ExhibitionDetailPage /></Protected>} />
        {/* Retail-store outposts (Delhi, etc.) — list + per-store workspace with
            Stock / Inward / POS tabs. Visibility is store.accept || store.operate
            plus the admin/founder fall-through for management. */}
        <Route path="/stores" element={<Protected perms={['store.accept', 'store.operate', 'exhibition.manage']}><StoresIndex /></Protected>} />
        <Route path="/stores/:storeId" element={<Protected perms={['store.accept', 'store.operate', 'exhibition.manage']}><StoreDetailPage /></Protected>} />
        <Route path="/stores/:storeId/:tab" element={<Protected perms={['store.accept', 'store.operate', 'exhibition.manage']}><StoreDetailPage /></Protected>} />
        {/* Legacy workspace routes — the team now operates inside the chosen exhibition's tabs (Lifecycle / Products / POS).
            Anyone landing on the old URLs is bounced to the exhibitions list to pick one explicitly. */}
        <Route path="/exhibition/inventory" element={<Navigate to="/exhibitions" replace />} />
        <Route path="/exhibition/products" element={<Navigate to="/exhibitions" replace />} />
        <Route path="/exhibition/pos" element={<Navigate to="/exhibitions" replace />} />
        <Route path="/pos" element={<Protected perms={['pos.sell']}><POS /></Protected>} />
        {/* Tally-style invoice view — same view for Walk-in, Exhibition, future Website channels.
            View / Print / Download / Edit / Version history all live here. */}
        <Route path="/bills/:saleId" element={<Protected perms={['pos.sell', 'pos.edit', 'reports.view']}><BillDetail /></Protected>} />
        <Route path="/customers" element={<Protected perms={['crm.view']}><Customers /></Protected>} />
        <Route path="/customers/:customerId" element={<Protected perms={['crm.view']}><CustomerDetailPage /></Protected>} />
        <Route path="/feedback" element={<Protected perms={['feedback.manage']}><Feedback /></Protected>} />
        <Route path="/reconciliation" element={<Protected perms={['reconciliation.manage', 'exhibition.operate', 'store.operate']}><Reconciliation /></Protected>} />
        <Route path="/reports" element={<Protected perms={['reports.view']}><ReportsHub /></Protected>} />
        <Route path="/reports/:reportId" element={<Protected perms={['reports.view']}><ReportRouteWrap /></Protected>} />
        <Route path="/audit" element={<Protected perms={['audit.view']}><Audit /></Protected>} />
        <Route path="/users" element={<Protected perms={['users.manage']}><Users /></Protected>} />
        <Route path="/import" element={<Protected perms={['users.manage']}><ImportPage /></Protected>} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/help" element={<Protected perms={['help.view']}><HelpHub /></Protected>} />
        <Route path="/help/:sectionId" element={<Protected perms={['help.view']}><HelpSection /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Workspace />
    </AuthProvider>
  )
}
