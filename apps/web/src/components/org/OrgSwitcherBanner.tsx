import { useMyOrgsQuery, useSetActiveOrgMutation } from '@/hooks/useMyOrgs'
import { useSessionQuery } from '@/hooks/useSession'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Building2 } from 'lucide-react'

export function OrgSwitcherBanner() {
  const { data: session } = useSessionQuery()
  const { data: myOrgs } = useMyOrgsQuery(session?.impersonation == null)
  const setActive = useSetActiveOrgMutation()

  if (session?.impersonation != null) {
    return null
  }
  const orgs = myOrgs?.orgs ?? []
  if (orgs.length <= 1) {
    return null
  }

  const activeSlug = session?.principal.orgSlug ?? ''

  return (
    <div className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm">
      <span className="text-muted-foreground flex items-center gap-2">
        <Building2 className="size-4 shrink-0" aria-hidden />
        Organization
      </span>
      <Select
        value={activeSlug}
        disabled={setActive.isPending}
        onValueChange={(slug) => {
          if (slug.length > 0 && slug !== activeSlug) {
            void setActive.mutateAsync(slug)
          }
        }}
      >
        <SelectTrigger className="bg-background h-8 w-[min(100%,280px)]">
          <SelectValue placeholder="Select organization" />
        </SelectTrigger>
        <SelectContent>
          {orgs.map((o) => (
            <SelectItem key={o.orgSlug} value={o.orgSlug}>
              {o.orgName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
