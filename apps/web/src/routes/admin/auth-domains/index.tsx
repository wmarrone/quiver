import { AuthDomainCreateWizard } from '@/components/admin/authDomains/AuthDomainCreateWizard'
import { AuthDomainList } from '@/components/admin/authDomains/AuthDomainList'
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Auth domains</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Manage email-domain to identity-provider mappings. Create a domain, prove ownership via
          DNS TXT, and Quiver will provision the matching Cognito identity provider.
        </p>
      </div>
      <AuthDomainList onCreateClick={() => setCreateOpen(true)} />
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[min(90vh,900px)] max-w-[min(96vw,960px)] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>New auth domain</DialogTitle>
            <DialogDescription>
              Map an email domain to an identity provider and configure sign-in for that domain.
            </DialogDescription>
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
