import { type ReactNode } from 'react'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../../components/ui/breadcrumb'
import { Separator } from '../../components/ui/separator'
import { SidebarTrigger } from '../../components/ui/sidebar'
import { ThemeToggle } from './theme-toggle'
import { HeaderUser } from './nav-user'
import { cn } from '@quiver/core-ui/lib/utils'
import type { OrgSwitcherConfig, UserItem } from './types'

interface SiteHeaderProps {
  /** Brand mark (typically `BrandWordmark`). */
  title?: ReactNode
  /** Current page label shown after the brand in the breadcrumb. */
  pageTitle?: string
  theme?: 'light' | 'dark'
  onThemeToggle?: () => void
  user?: UserItem
  onSignOut?: () => void | Promise<void>
  orgSwitcher?: OrgSwitcherConfig
  extraMenuItems?: ReactNode
}

export function SiteHeader({
  title,
  pageTitle,
  theme = 'light',
  onThemeToggle,
  user,
  onSignOut,
  orgSwitcher,
  extraMenuItems,
}: SiteHeaderProps) {
  const brand = title
  const hasBrand = brand != null
  const hasPageTitle = pageTitle != null && pageTitle.length > 0

  return (
    <header className="bg-night border-gold sticky top-0 z-50 flex w-full items-center border-b-2 shadow-sm">
      <div className="h-(--header-height) flex w-full items-center gap-2 px-4">
        <SidebarTrigger
          size="icon"
          className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground size-8"
        />
        <Separator
          orientation="vertical"
          className="bg-sidebar-border mr-2 data-[orientation=vertical]:h-4"
        />
        {(hasBrand || hasPageTitle) && (
          <Breadcrumb>
            <BreadcrumbList className="text-sidebar-foreground/70">
              {hasBrand ? (
                <BreadcrumbItem>
                  <span
                    className={cn(
                      'inline-flex min-h-0 max-w-[min(22rem,60vw)] items-center p-0 text-white',
                    )}
                  >
                    {brand}
                  </span>
                </BreadcrumbItem>
              ) : null}
              {hasBrand && hasPageTitle ? (
                <BreadcrumbSeparator className="text-sidebar-foreground/50 hidden sm:block" />
              ) : null}
              {hasPageTitle ? (
                <BreadcrumbItem className="hidden sm:block">
                  <BreadcrumbPage className="text-sidebar-foreground">{pageTitle}</BreadcrumbPage>
                </BreadcrumbItem>
              ) : null}
            </BreadcrumbList>
          </Breadcrumb>
        )}
        <div className="[&_[data-slot=button]]:text-sidebar-foreground [&_[data-slot=button]:hover]:bg-sidebar-accent [&_[data-slot=button]:hover]:text-sidebar-accent-foreground ml-auto flex items-center gap-2">
          {onThemeToggle && <ThemeToggle theme={theme} onToggle={onThemeToggle} />}
          {user && (
            <HeaderUser
              user={user}
              onSignOut={onSignOut}
              orgSwitcher={orgSwitcher}
              extraMenuItems={extraMenuItems}
              tone="header"
            />
          )}
        </div>
      </div>
    </header>
  )
}
