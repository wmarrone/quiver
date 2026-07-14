import { type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { SidebarInset, SidebarProvider } from '../../components/ui/sidebar'
import { TooltipProvider } from '../../components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import { AppSidebar } from './app-sidebar'
import { SiteHeader } from './site-header'
import type { AppShellConfig, OrgSwitcherConfig } from './types'

export interface AppShellProps {
  config: AppShellConfig
  title?: ReactNode
  theme?: 'light' | 'dark'
  onThemeToggle?: () => void
  onSignOut?: () => void | Promise<void>
  /** Multi-membership “Working as” switcher in the account menu (customer users). */
  orgSwitcher?: OrgSwitcherConfig
  /** Merged with defaults on the main content region (`min-h-0`, padding, outlet fill). */
  sidebarInsetClassName?: string
}

export function AppShell({
  config,
  title,
  theme,
  onThemeToggle,
  onSignOut,
  orgSwitcher,
  sidebarInsetClassName,
}: AppShellProps) {
  return (
    <TooltipProvider>
      <div className="[--header-height:--spacing(14)]">
        <SidebarProvider className="flex flex-col">
          <SiteHeader
            title={title}
            theme={theme}
            onThemeToggle={onThemeToggle}
            user={config.user}
            onSignOut={onSignOut}
            orgSwitcher={orgSwitcher}
          />
          <div className="flex min-h-0 min-w-0 flex-1">
            <AppSidebar config={config} />
            <SidebarInset className={cn('min-w-0 p-4 sm:p-6', sidebarInsetClassName)}>
              <div
                data-slot="sidebar-inset-body"
                className="flex min-h-0 w-full min-w-0 flex-1 flex-col [&>*]:flex [&>*]:min-h-0 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:flex-col"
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
