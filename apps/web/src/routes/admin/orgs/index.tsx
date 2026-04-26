import { OrgForm } from '@/components/admin/orgs/OrgForm'
import { OrgList } from '@/components/admin/orgs/OrgList'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useState } from 'react'

export default function AdminOrgsListRoute() {
  const [createOpen, setCreateOpen] = useState(false)

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Organizations</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Search, filter, and open an organization to manage details and relationships.
        </p>
      </div>
      <OrgList onCreateClick={() => setCreateOpen(true)} />
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New organization</DialogTitle>
          </DialogHeader>
          <OrgForm
            mode="create"
            onSuccess={() => setCreateOpen(false)}
            onCancel={() => setCreateOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
