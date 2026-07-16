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
    <header className="bg-night-dark border-gold sticky top-0 z-50 flex w-full items-center border-b-2 shadow-sm">
      <div className="h-(--header-height) flex w-full items-center gap-2 px-4">
        <Button
          className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground size-8"
          variant="ghost"
          size="icon"
          onClick={toggleSidebar}
        >
          <PanelLeftIcon />
        </Button>
        <Separator
          orientation="vertical"
          className="bg-sidebar-border mr-2 data-[orientation=vertical]:h-4"
        />
        <Breadcrumb className="hidden sm:block">
          <BreadcrumbList className="text-sidebar-foreground/70">
            <BreadcrumbItem>
              <BreadcrumbPage
                className={cn(
                  isPlainText && 'text-sidebar-foreground',
                  !isPlainText &&
                    'inline-flex min-h-0 max-w-[min(22rem,60vw)] items-center p-0 text-white',
                )}
              >
                {pageLabel}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="[&_[data-slot=button]]:text-sidebar-foreground [&_[data-slot=button]:hover]:bg-sidebar-accent [&_[data-slot=button]:hover]:text-sidebar-accent-foreground ml-auto flex items-center gap-2">
          {onThemeToggle && <ThemeToggle theme={theme} onToggle={onThemeToggle} />}
          {user && (
            <HeaderUser user={user} onSignOut={onSignOut} orgSwitcher={orgSwitcher} tone="header" />
          )}
        </div>
      </div>
    </header>
  )
}
