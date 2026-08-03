import { type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { SidebarInset, SidebarProvider } from '../../components/ui/sidebar'
import { TooltipProvider } from '../../components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import { AppSidebar } from './app-sidebar'
import { HashScrollTo } from './HashScrollTo'
import { SiteHeader } from './site-header'
import type { AppShellConfig, OrgSwitcherConfig } from './types'

export interface AppShellProps {
  config: AppShellConfig
  title?: ReactNode
  theme?: 'light' | 'dark'
  onThemeToggle?: () => void
  onSignOut?: () => void | Promise<void>
  /** Active-org context for the account menu (“Working as”; switcher when >1 membership). */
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
      <div className="flex h-svh flex-col overflow-hidden [--header-height:--spacing(14)]">
        <SidebarProvider className="flex min-h-0 flex-1 flex-col overflow-hidden">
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
            <SidebarInset
              className={cn(
                'min-h-0 min-w-0 flex-1 overflow-auto p-4 sm:p-6',
                sidebarInsetClassName,
              )}
            >
              <HashScrollTo />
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
