import type { ReactNode } from 'react'
import { ORG_TYPE_BY_CODE, type OrgResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@quiver/core-ui/components/ui/sheet'

type OrgNetworkDetailDrawerProps = {
  org: OrgResponse | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenFullPage?: (org: OrgResponse) => void
  actions?: ReactNode
}

export function OrgNetworkDetailDrawer({
  org,
  open,
  onOpenChange,
  onOpenFullPage,
  actions,
}: OrgNetworkDetailDrawerProps) {
  if (org == null) {
    return null
  }
  const typeName = ORG_TYPE_BY_CODE.get(org.type)?.name ?? String(org.type)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-border border-b" data-slug={org.slug}>
          <SheetTitle>{org.name}</SheetTitle>
          <SheetDescription className="sr-only">
            Organization details for {org.name}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="text-muted-foreground mb-1 text-xs font-medium uppercase tracking-wide">
                Type
              </dt>
              <dd>{typeName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground mb-1 text-xs font-medium uppercase tracking-wide">
                HIPAA covered entity
              </dt>
              <dd>{org.isHipaaCe ? 'Yes' : 'No'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground mb-1 text-xs font-medium uppercase tracking-wide">
                Practice group
              </dt>
              <dd>{org.isPracticeGroup ? 'Yes' : 'No'}</dd>
            </div>
            {org.deactivatedAt != null ? (
              <div>
                <dt className="text-muted-foreground mb-1 text-xs font-medium uppercase tracking-wide">
                  Deactivated
                </dt>
                <dd>{org.deactivatedAt}</dd>
              </div>
            ) : null}
          </dl>
        </div>

        {actions != null || onOpenFullPage != null ? (
          <SheetFooter className="border-border border-t flex-col gap-2 sm:flex-col">
            {actions}
            {onOpenFullPage != null ? (
              <Button type="button" className="w-full" onClick={() => onOpenFullPage(org)}>
                Open full org page
              </Button>
            ) : null}
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
