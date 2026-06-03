import { useDb } from '@/data/store'
import { TestingPanel } from '@/pages/Reports'

export default function TestingReport() {
  const db = useDb()
  return <TestingPanel db={db} />
}
