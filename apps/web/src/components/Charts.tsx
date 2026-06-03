import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell, PieChart, Pie, Legend } from 'recharts'
import { compactInr } from '@/lib/format'

const PALETTE = ['#d96f1e', '#4c5a74', '#0f766e', '#7c3aed', '#2563eb', '#db2777', '#059669', '#c25716']

export function BarChartCard({ data, money = false, height = 240 }: { data: { key: string; value: number }[]; money?: boolean; height?: number }) {
  if (!data.length) return <div className="text-sm text-ink-400 py-8 text-center">No data yet</div>
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: money ? 12 : 0 }}>
        <XAxis dataKey="key" tick={{ fontSize: 11, fill: '#61708d' }} axisLine={false} tickLine={false} interval={0} angle={data.length > 5 ? -20 : 0} textAnchor={data.length > 5 ? 'end' : 'middle'} height={data.length > 5 ? 50 : 24} />
        <YAxis tick={{ fontSize: 11, fill: '#61708d' }} axisLine={false} tickLine={false} width={money ? 56 : 32} tickFormatter={(v) => (money ? compactInr(v) : String(v))} />
        <Tooltip formatter={(v: number) => (money ? compactInr(v) : v)} cursor={{ fill: 'rgba(15,23,42,0.04)' }} contentStyle={{ borderRadius: 12, border: '1px solid #eceef2', fontSize: 12 }} />
        <Bar dataKey="value" radius={[6, 6, 0, 0]} isAnimationActive={false}>
          {data.map((_, i) => (
            <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

export function DonutCard({ data, money = false, height = 240 }: { data: { key: string; value: number }[]; money?: boolean; height?: number }) {
  const filtered = data.filter((d) => d.value > 0)
  if (!filtered.length) return <div className="text-sm text-ink-400 py-8 text-center">No data yet</div>
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={filtered} dataKey="value" nameKey="key" innerRadius={48} outerRadius={80} paddingAngle={2} isAnimationActive={false}>
          {filtered.map((_, i) => (
            <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Pie>
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Tooltip formatter={(v: number) => (money ? compactInr(v) : v)} contentStyle={{ borderRadius: 12, border: '1px solid #eceef2', fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  )
}
