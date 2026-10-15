import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { AdminControlCenter } from '@/components/admin-control-center'
import { PageHeader } from '@/components/admin/ui'

export default function NewWorkspacePage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link href="/admin/workspaces" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />All workspaces</Link>
      <PageHeader eyebrow="Onboarding" title="New workspace" description="Onboard a new business with a subscription link or a ready-made account, or add a person to an existing workspace." />
      <AdminControlCenter />
    </div>
  )
}
