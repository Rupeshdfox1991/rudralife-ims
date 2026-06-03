import type React from 'react'
import type { Severity } from '@/lib/insights'

export const SEV: Record<Severity, string> = {
  info: 'bg-sky-100 text-sky-700',
  warn: 'bg-amber-100 text-amber-700',
  critical: 'bg-red-100 text-red-700',
}

export function Title({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return <div className="font-semibold text-ink-900 mb-3 flex items-center gap-1.5">{icon}{children}</div>
}

export function Metric({ label, value, tone, sub }: { label: string; value: React.ReactNode; tone?: 'bad' | 'warn'; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-ink-50 p-3">
      <div className={`text-xl font-bold tabular-nums ${tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-ink-900'}`}>{value}</div>
      <div className="text-[11px] text-ink-500">{label}</div>
      {sub && <div className="text-[10px] text-ink-400 mt-0.5">{sub}</div>}
    </div>
  )
}

export function MetricButton({ label, value, tone, sub, active, onClick }: { label: string; value: React.ReactNode; tone?: 'bad' | 'warn'; sub?: React.ReactNode; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-xl p-3 transition border focus:outline-none focus:ring-2 focus:ring-brand-300 ${active ? 'bg-brand-50 border-brand-300 shadow-sm' : 'bg-ink-50 border-transparent hover:bg-ink-100 hover:border-ink-200'}`}
      aria-pressed={active}
    >
      <div className={`text-xl font-bold tabular-nums ${tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-ink-900'}`}>{value}</div>
      <div className="text-[11px] text-ink-500">{label}</div>
      {sub && <div className="text-[10px] text-ink-400 mt-0.5">{sub}</div>}
    </button>
  )
}

export function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-ink-50 p-3">
      <div className="text-[10px] uppercase tracking-wide text-ink-400 mb-1">{k}</div>
      <div className="text-sm text-ink-800">{v}</div>
    </div>
  )
}
