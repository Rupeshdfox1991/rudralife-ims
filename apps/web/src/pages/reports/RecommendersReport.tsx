import { useDb } from '@/data/store'
import { RecommenderPerformancePanel } from '@/pages/Reports'

export default function RecommendersReport() {
  const db = useDb()
  return <RecommenderPerformancePanel db={db} />
}
