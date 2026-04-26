import { AuthDomainCreateWizard } from '@/components/admin/authDomains/AuthDomainCreateWizard'
import { AuthDomainList } from '@/components/admin/authDomains/AuthDomainList'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

export default function AdminAuthDomainsListRoute() {
  const [createOpen, setCreateOpen] = useState(false)
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const initialOrgSlug = searchParams.get('org') ?? undefined

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Auth domains</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Manage email-domain to identity-provider mappings. Create a domain, prove ownership via
          DNS TXT, and Quiver will provision the matching Cognito identity provider.
        </p>
      </div>
      <AuthDomainList onCreateClick={() => setCreateOpen(true)} />
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>New auth domain</DialogTitle>
          </DialogHeader>
          <AuthDomainCreateWizard
            initialOrgSlug={initialOrgSlug}
            onCancel={() => setCreateOpen(false)}
            onComplete={(authDomain) => {
              setCreateOpen(false)
              navigate(`/admin/auth-domains/${encodeURIComponent(authDomain.slug)}`)
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
