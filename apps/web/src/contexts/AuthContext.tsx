// ============================================================================
// AuthContext — wired to the real API. On mount it asks /api/auth/me whether
// the httpOnly access cookie is still valid; if yes the session lives on
// across reloads with no JS-visible token. Login + logout are async; the
// state is null while bootstrapping (so we can show a tiny spinner instead
// of flashing the login screen).
// ============================================================================

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react'
import type { User } from '@/lib/types'
import { type Permission } from '@/lib/rbac'
import { api, ApiError } from '@/lib/apiClient'
import { refreshCustomers } from '@/data/customersSync'
import { refreshMasters } from '@/data/mastersSync'
import { refreshProcurement } from '@/data/procurementSync'
import { refreshBeads } from '@/data/beadsSync'
import { refreshSales } from '@/data/salesSync'
import { refreshCatalog } from '@/data/catalogSync'
import { refreshCombinations } from '@/data/combinationsSync'
import { refreshExhibitions } from '@/data/exhibitionsSync'
import { refreshDiscrepancies } from '@/data/discrepanciesSync'
import { refreshFeedback } from '@/data/feedbackSync'
import { refreshDispatches } from '@/data/dispatchesSync'
import { refreshLab } from '@/data/labSync'
import { refreshImportBatches } from '@/data/importSync'
import { refreshUsers } from '@/data/usersSync'

interface AuthValue {
  user: User | null
  /** Server-computed effective permission set for this user. */
  permissions: Permission[]
  /** True until the first /auth/me check resolves — used to delay the login UI. */
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  can: (p: Permission) => boolean
  canAny: (p: Permission[]) => boolean
}

const AuthContext = createContext<AuthValue | null>(null)

interface MeResponse { user: User; permissions: Permission[] }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [loading, setLoading] = useState(true)

  // On boot, ask /auth/me whether we already have a valid session cookie.
  useEffect(() => {
    let cancelled = false
    api.get<MeResponse>('/api/auth/me')
      .then(async (res) => {
        if (cancelled) return
        setUser(res.user)
        setPermissions(res.permissions)
        // Pull every API-backed collection once auth is confirmed so legacy
        // db.* reads (selectors, components) see live data.
        await Promise.all([refreshCustomers(), refreshMasters(), refreshProcurement(), refreshBeads(), refreshSales(), refreshCatalog(), refreshCombinations(), refreshExhibitions(), refreshDiscrepancies(), refreshFeedback(), refreshDispatches(), refreshLab(), refreshImportBatches(), refreshUsers()])
      })
      .catch((err) => {
        // 401 just means "not signed in" — silently move on. Other errors log.
        if (!(err instanceof ApiError && err.status === 401)) {
          // eslint-disable-next-line no-console
          console.warn('[auth] /me failed', err)
        }
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  // apiClient emits this when a 401 + refresh-failed combo means the session
  // is truly gone — clear local state so the login UI shows immediately.
  useEffect(() => {
    const onExpired = () => { setUser(null); setPermissions([]) }
    window.addEventListener('auth:expired', onExpired)
    return () => window.removeEventListener('auth:expired', onExpired)
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<MeResponse>('/api/auth/login', { email, password })
    setUser(res.user)
    setPermissions(res.permissions)
    await Promise.all([refreshCustomers(), refreshMasters(), refreshProcurement(), refreshBeads(), refreshSales(), refreshCatalog(), refreshCombinations(), refreshExhibitions(), refreshDiscrepancies(), refreshFeedback(), refreshDispatches(), refreshLab(), refreshImportBatches(), refreshUsers()])
  }, [])

  const logout = useCallback(async () => {
    try { await api.post('/api/auth/logout') } catch { /* ignore — clear state anyway */ }
    setUser(null)
    setPermissions([])
  }, [])

  const value: AuthValue = {
    user,
    permissions,
    loading,
    login,
    logout,
    can: (p) => permissions.includes(p),
    canAny: (p) => p.some((x) => permissions.includes(x)),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
