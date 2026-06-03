import { useDb } from '@/data/store'
import { PassportPanel } from '@/pages/Reports'

export default function PassportReport() {
  const db = useDb()
  return <PassportPanel db={db} />
}
