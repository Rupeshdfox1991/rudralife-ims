import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Menu, X, LogOut, ChevronDown, Repeat, HelpCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useDb } from '@/data/store'
import { ROLE_LABELS } from '@/lib/rbac'
import { NAV } from './nav'
import { Avatar } from './ui'
import { cn } from '@/lib/format'

function Brand() {
  return (
    <div className="flex items-center gap-2 px-2">
      <img
        src="/rudralife-logo.png"
        alt="Rudralife — Rudraksha power for you"
        className="h-10 w-auto object-contain"
        onError={(e) => { e.currentTarget.style.display = 'none' }}
      />
      <div className="leading-tight border-l border-ink-200 pl-2 ml-1">
        <div className="text-[10px] uppercase tracking-widest text-ink-400">Lifecycle IMS</div>
      </div>
    </div>
  )
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { canAny, can, user } = useAuth()
  const db = useDb()
  return (
    <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
      {NAV.map((group) => {
        const items = group.items.filter((i) =>
          canAny(i.perms) && (!i.extraGate || !user || i.extraGate(db, user.id, can)),
        )
        if (!items.length) return null
        return (
          <div key={group.label}>
            <div className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-widest text-ink-400">{group.label}</div>
            <div className="space-y-0.5">
              {items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-ink-100',
                    )
                  }
                >
                  {item.icon}
                  {item.label}
                </NavLink>
              ))}
            </div>
          </div>
        )
      })}
    </nav>
  )
}

function UserMenu() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  if (!user) return null
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-ink-100">
        <Avatar user={user} size={32} />
        <div className="hidden sm:block text-left leading-tight">
          <div className="text-sm font-semibold text-ink-900">{user.name}</div>
          <div className="text-[11px] text-ink-500">{ROLE_LABELS[user.role]}</div>
        </div>
        <ChevronDown size={16} className="text-ink-400" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-2 w-72 card p-2 shadow-lift">
            <div className="flex items-center gap-2.5 px-2 py-2 border-b border-ink-100">
              <Avatar user={user} size={36} />
              <div className="leading-tight min-w-0">
                <div className="text-sm font-semibold text-ink-900 truncate">{user.name}</div>
                <div className="text-[11px] text-ink-500 truncate">{user.email}</div>
                <div className="text-[11px] text-ink-400 mt-0.5">{ROLE_LABELS[user.role]}</div>
              </div>
            </div>
            <button onClick={() => { void logout(); setOpen(false) }} className="mt-1 w-full flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-red-600 hover:bg-red-50">
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const loc = useLocation()
  const { can } = useAuth()
  const title = NAV.flatMap((g) => g.items).find((i) => i.to === loc.pathname)?.label

  return (
    <div className="min-h-full flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-ink-100 bg-white">
        <div className="h-16 flex items-center border-b border-ink-100 px-3"><Brand /></div>
        <SidebarContent />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[80%] flex flex-col bg-white">
            <div className="h-16 flex items-center justify-between border-b border-ink-100 px-3">
              <Brand />
              <button onClick={() => setMobileOpen(false)} className="p-1 text-ink-400"><X size={20} /></button>
            </div>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 sticky top-0 z-30 flex items-center gap-3 border-b border-ink-100 bg-white/80 backdrop-blur px-4">
          <button onClick={() => setMobileOpen(true)} className="lg:hidden p-2 -ml-2 text-ink-600"><Menu size={22} /></button>
          <div className="font-semibold text-ink-900 lg:hidden">{title ?? 'Rudralife'}</div>
          <div className="flex-1" />
          {/* Help button — founder + admin only (help.view). Other roles rely on
              role-specific training instead of self-serve documentation. */}
          {can('help.view') && (
            <Link
              to="/help"
              className="flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-sm font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900"
              title="Help center"
            >
              <HelpCircle size={18} className="text-brand-600" />
              <span className="hidden sm:inline">Help</span>
            </Link>
          )}
          <UserMenu />
        </header>
        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  )
}
