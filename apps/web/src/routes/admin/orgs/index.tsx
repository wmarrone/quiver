import { OrgCreateWizard } from '@/components/admin/orgs/OrgCreateWizard'
import { OrgList } from '@/components/admin/orgs/OrgList'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useState } from 'react'

export default function AdminOrgsListRoute() {
  const [createOpen, setCreateOpen] = useState(false)

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Organizations</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Search, filter, and open an organization to manage details and relationships.
        </p>
      </div>
      <OrgList onCreateClick={() => setCreateOpen(true)} />
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[min(90vh,920px)] max-w-[min(96vw,960px)] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>New organization</DialogTitle>
            <DialogDescription>
              Create an organization and configure its type, slug, and related settings.
            </DialogDescription>
          </DialogHeader>
          <OrgCreateWizard
            onSuccess={() => setCreateOpen(false)}
            onCancel={() => setCreateOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
