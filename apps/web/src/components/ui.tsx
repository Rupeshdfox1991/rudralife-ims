import { type ReactNode, useEffect } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/format'
import type { User } from '@/lib/types'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('card', className)}>{children}</div>
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">{title}</h1>
        {subtitle && <p className="text-sm text-ink-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}

export function StatCard({ label, value, sub, icon, tone = 'default' }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'default' | 'brand' | 'good' | 'warn' | 'bad' }) {
  const toneRing: Record<string, string> = {
    default: 'text-ink-400 bg-ink-50',
    brand: 'text-brand-600 bg-brand-50',
    good: 'text-emerald-600 bg-emerald-50',
    warn: 'text-amber-600 bg-amber-50',
    bad: 'text-red-600 bg-red-50',
  }
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</div>
        {icon && <div className={cn('grid place-items-center h-8 w-8 rounded-lg', toneRing[tone])}>{icon}</div>}
      </div>
      <div className="mt-2 text-2xl font-bold text-ink-900 tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-500">{sub}</div>}
    </Card>
  )
}

export function Chip({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn('chip', className)}>{children}</span>
}

export function StateDot({ className }: { className: string }) {
  return <span className={cn('inline-block h-2 w-2 rounded-full', className)} />
}

export function Avatar({ user, size = 32 }: { user?: Pick<User, 'name' | 'avatarColor'>; size?: number }) {
  const initials = (user?.name ?? '?')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  return (
    <span
      className="inline-grid place-items-center rounded-full font-semibold text-white shrink-0"
      style={{ width: size, height: size, background: user?.avatarColor ?? '#61708d', fontSize: size * 0.4 }}
    >
      {initials}
    </span>
  )
}

/**
 * Modal — designed defensively for forms.
 *
 * Backdrop click is intentionally INERT: many modals across the app host
 * multi-step inputs (POS cart, edit-bill, photo-evidence upload, scan-and-pick
 * lists) where an accidental click outside would discard significant work.
 * Closing therefore requires an explicit gesture:
 *   • the ✕ button in the header
 *   • a Cancel button in the footer (when the consumer renders one)
 *   • the Escape key (kept for keyboard users; misfire risk is low)
 *
 * Pass `dismissOnBackdrop` only for genuinely info-only popovers — keep that
 * opt-in deliberate so the safer default sticks across the codebase.
 */
export function Modal({ open, onClose, title, children, footer, wide, dismissOnBackdrop }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; dismissOnBackdrop?: boolean }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="absolute inset-0 bg-ink-900/40 backdrop-blur-sm"
        onClick={dismissOnBackdrop ? onClose : undefined}
      />
      <div className={cn('relative card w-full max-h-[92vh] overflow-hidden flex flex-col rounded-b-none sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
          <h2 className="font-semibold text-ink-900">{title}</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700 rounded-lg p-1"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-ink-100 px-5 py-3 flex justify-end gap-2 bg-ink-50/50">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: string }) {
  return (
    <label className="block mb-3">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-400 mt-1">{hint}</span>}
    </label>
  )
}

export function EmptyState({ title, hint, icon, action }: { title: string; hint?: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-14 px-4">
      {icon && <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-ink-100 text-ink-400">{icon}</div>}
      <div className="font-semibold text-ink-700">{title}</div>
      {hint && <div className="text-sm text-ink-500 mt-1 max-w-sm mx-auto">{hint}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string; count?: number }[]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto no-scrollbar border-b border-ink-100 mb-4">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'whitespace-nowrap px-3.5 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
            active === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-ink-500 hover:text-ink-800',
          )}
        >
          {t.label}
          {t.count != null && <span className="ml-1.5 text-xs text-ink-400">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}
