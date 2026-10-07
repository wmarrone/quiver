import { type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { SidebarInset, SidebarProvider } from '../../components/ui/sidebar'
import { TooltipProvider } from '../../components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import { AppSidebar } from './app-sidebar'
import { HashScrollTo } from './HashScrollTo'
import { RouteFocusReset } from './RouteFocusReset'
import { SiteHeader } from './site-header'
import type { AppShellConfig, OrgSwitcherConfig } from './types'
import type { SidebarTone } from '../../components/ui/sidebar'

export interface AppShellProps {
  config: AppShellConfig
  /** Brand mark (typically `BrandWordmark`). */
  title?: ReactNode
  /** Current page label for the header breadcrumb and wayfinding. */
  pageTitle?: string
  theme?: 'light' | 'dark'
  onThemeToggle?: () => void
  onSignOut?: () => void | Promise<void>
  /** Active-org context for the account menu (“Working as”; switcher when >1 membership). */
  orgSwitcher?: OrgSwitcherConfig
  /** Account-menu entries shown with sign-out. Placeholder Account and Billing items stay hidden. */
  extraMenuItems?: ReactNode
  /** Merged with defaults on the main content region (`min-h-0`, padding, outlet fill). */
  sidebarInsetClassName?: string
  /** Operator remaps sidebar tokens to night-500. Practice / portfolio stay Nightfall. */
  tone?: SidebarTone
}

export function AppShell({
  config,
  title,
  pageTitle,
  theme,
  onThemeToggle,
  onSignOut,
  orgSwitcher,
  extraMenuItems,
  sidebarInsetClassName,
  tone = 'default',
}: AppShellProps) {
  return (
    <TooltipProvider>
      <div
        className="flex h-svh flex-col overflow-hidden [--header-height:--spacing(14)]"
        data-shell-tone={tone === 'operator' ? 'operator' : undefined}
      >
        <a
          href="#main-content"
          className="bg-background text-foreground focus:ring-ring sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:px-4 focus:py-2 focus:shadow-md focus:outline-none focus:ring-2"
        >
          Skip to main content
        </a>
        <SidebarProvider className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <SiteHeader
            title={title}
            pageTitle={pageTitle}
            theme={theme}
            onThemeToggle={onThemeToggle}
            user={config.user}
            onSignOut={onSignOut}
            orgSwitcher={orgSwitcher}
            extraMenuItems={extraMenuItems}
          />
          <div className="flex min-h-0 min-w-0 flex-1">
            <AppSidebar config={config} tone={tone} />
            <SidebarInset
              id="main-content"
              tabIndex={-1}
              className={cn(
                'min-h-0 min-w-0 flex-1 overflow-auto p-4 sm:p-6',
                sidebarInsetClassName,
              )}
            >
              <HashScrollTo />
              <RouteFocusReset />
              <div
                data-slot="sidebar-inset-body"
                className="flex w-full min-w-0 flex-col [&>*]:min-w-0"
              >
                <Outlet />
              </div>
            </SidebarInset>
          </div>
        </SidebarProvider>
      </div>
    </TooltipProvider>
  )
}
