import { Suspense, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, ArrowLeft } from 'lucide-react'
import { Card } from '@/components/ui'
import { CATEGORIES, type ReportDef } from './registry'

interface ReportFrameProps {
  report: ReportDef
  children: ReactNode
  actions?: ReactNode
}

export default function ReportFrame({ report, children, actions }: ReportFrameProps) {
  const navigate = useNavigate()
  const cat = CATEGORIES.find((c) => c.id === report.category)

  return (
    <div>
      {/* Breadcrumb + back */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <nav className="flex items-center gap-1.5 text-xs text-ink-500 flex-wrap">
          <Link to="/reports" className="hover:text-brand-700 hover:underline">Reports</Link>
          <ChevronRight size={12} className="text-ink-300" />
          {cat && (
            <>
              <Link to={`/reports#${cat.id}`} className="hover:text-brand-700 hover:underline">{cat.label}</Link>
              <ChevronRight size={12} className="text-ink-300" />
            </>
          )}
          <span className="text-ink-700 font-medium">{report.title}</span>
        </nav>
        <button onClick={() => navigate('/reports')} className="btn-ghost text-xs inline-flex items-center gap-1">
          <ArrowLeft size={13} /> All reports
        </button>
      </div>

      {/* Header card */}
      <Card className={`p-4 mb-4 ${cat?.tint.bg ?? ''} ring-1 ${cat?.tint.ring ?? 'ring-ink-100'}`}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3">
            <span className={`grid place-items-center h-10 w-10 rounded-xl bg-white shadow-sm ${cat?.tint.text ?? ''}`}>
              {report.icon}
            </span>
            <div>
              <h1 className="text-lg font-semibold text-ink-900">{report.title}</h1>
              <div className="text-sm text-ink-600 mt-0.5">{report.blurb}</div>
            </div>
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      </Card>

      {/* Body */}
      <Suspense fallback={<Card className="p-8 text-center text-sm text-ink-400">Loading report…</Card>}>
        {children}
      </Suspense>
    </div>
  )
}
