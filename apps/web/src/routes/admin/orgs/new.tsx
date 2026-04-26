import { OrgForm } from '@/components/admin/orgs/OrgForm'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useNavigate } from 'react-router-dom'

export default function AdminOrgNewRoute() {
  const navigate = useNavigate()

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">New organization</h1>
        <Button type="button" variant="outline" onClick={() => navigate('/admin/orgs')}>
          Back to list
        </Button>
      </div>
      <OrgForm
        mode="create"
        onSuccess={() => navigate('/admin/orgs')}
        onCancel={() => navigate('/admin/orgs')}
      />
    </div>
  )
}
