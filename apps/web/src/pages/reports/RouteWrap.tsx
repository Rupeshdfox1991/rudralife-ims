import { Navigate, useParams } from 'react-router-dom'
import { REPORT_BY_ID } from './registry'
import ReportFrame from './ReportFrame'

export default function RouteWrap() {
  const { reportId } = useParams<{ reportId: string }>()
  const report = reportId ? REPORT_BY_ID[reportId] : undefined

  if (!report) return <Navigate to="/reports" replace />

  const C = report.Component
  return (
    <ReportFrame report={report}>
      <C />
    </ReportFrame>
  )
}
