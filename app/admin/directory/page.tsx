import { DirectoryReview } from '@/components/directory-review'
import { PageHeader } from '@/components/admin/ui'

export default function AdminDirectoryPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Operations" title="Directory review" description="Approve or reject businesses that asked to be listed. Approved listings appear in the members-only directory and in lead search for signed-in workspaces." />
      <DirectoryReview />
    </div>
  )
}
