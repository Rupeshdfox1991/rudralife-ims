import { Hammer } from 'lucide-react'
import { PageHeader, EmptyState } from '@/components/ui'

export default function ComingSoon({ title }: { title: string }) {
  return (
    <div>
      <PageHeader title={title} />
      <div className="card">
        <EmptyState icon={<Hammer size={22} />} title={`${title} module`} hint="This workspace is part of the platform build and will be wired up next." />
      </div>
    </div>
  )
}
