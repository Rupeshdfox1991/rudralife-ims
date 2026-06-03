import { useDb } from '@/data/store'
import { Card, Chip } from '@/components/ui'
import { Sparkles } from 'lucide-react'
import { computeInsights } from '@/lib/insights'
import { SEV } from './widgets'

export default function InsightsReport() {
  const db = useDb()
  const insights = computeInsights(db)

  return (
    <Card className="p-4 bg-gradient-to-br from-brand-50 to-white border-brand-100">
      <div className="flex items-center gap-2 mb-3">
        <Sparkles size={18} className="text-brand-600" />
        <span className="font-semibold text-ink-900">AI insights</span>
        <Chip className="bg-brand-100 text-brand-700">{insights.length}</Chip>
      </div>
      {insights.length === 0 ? (
        <div className="text-sm text-ink-500">No insights right now — the engine surfaces anomalies, dues alerts, ageing stock, and unusual activity as they appear.</div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-2">
          {insights.map((ins) => (
            <div key={ins.id} className="rounded-xl border border-ink-100 bg-white p-3">
              <div className="flex items-center gap-2">
                <Chip className={SEV[ins.severity]}>{ins.category.replace('_', ' ')}</Chip>
                <span className="text-sm font-semibold text-ink-900">{ins.title}</span>
              </div>
              <div className="text-xs text-ink-500 mt-1">{ins.detail}</div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
