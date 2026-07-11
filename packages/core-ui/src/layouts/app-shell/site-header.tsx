import { type ReactNode } from 'react'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from '../../components/ui/breadcrumb'
import { Button } from '../../components/ui/button'
import { Separator } from '../../components/ui/separator'
import { useSidebar } from '../../components/ui/sidebar'
import { ThemeToggle } from './theme-toggle'
import { HeaderUser } from './nav-user'
import { PanelLeftIcon } from 'lucide-react'
import { cn } from '@quiver/core-ui/lib/utils'
import type { OrgSwitcherConfig, UserItem } from './types'

interface SiteHeaderProps {
  title?: ReactNode
  theme?: 'light' | 'dark'
  onThemeToggle?: () => void
  user?: UserItem
  onSignOut?: () => void | Promise<void>
  orgSwitcher?: OrgSwitcherConfig
}

export function SiteHeader({
  title,
  theme = 'light',
  onThemeToggle,
  user,
  onSignOut,
  orgSwitcher,
}: SiteHeaderProps) {
  const { toggleSidebar } = useSidebar()
  const pageLabel = title ?? 'Dashboard'
  const isPlainText = typeof pageLabel === 'string'

  return (
    <header className="bg-background border-border sticky top-0 z-50 flex w-full items-center border-b">
      <div className="h-(--header-height) flex w-full items-center gap-2 px-4">
        <Button className="size-8" variant="ghost" size="icon" onClick={toggleSidebar}>
          <PanelLeftIcon />
        </Button>
        <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
        <Breadcrumb className="hidden sm:block">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbPage
                className={cn(
                  !isPlainText && 'inline-flex min-h-0 max-w-[min(22rem,60vw)] items-center p-0',
                )}
              >
                {pageLabel}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="ml-auto flex items-center gap-2">
          {onThemeToggle && <ThemeToggle theme={theme} onToggle={onThemeToggle} />}
          {user && <HeaderUser user={user} onSignOut={onSignOut} orgSwitcher={orgSwitcher} />}
        </div>
      </div>
    </header>
  )
}
