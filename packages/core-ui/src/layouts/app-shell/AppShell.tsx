import { type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { SidebarInset, SidebarProvider } from '../../components/ui/sidebar'
import { TooltipProvider } from '../../components/ui/tooltip'
import { AppSidebar } from './app-sidebar'
import { SiteHeader } from './site-header'
import type { AppShellConfig } from './types'

export interface AppShellProps {
  config: AppShellConfig
  title?: ReactNode
  theme?: 'light' | 'dark'
  onThemeToggle?: () => void
}

export function AppShell({ config, title, theme, onThemeToggle }: AppShellProps) {
  return (
    <TooltipProvider>
      <div className="[--header-height:--spacing(14)]">
        <SidebarProvider className="flex flex-col">
          <SiteHeader
            title={title}
            theme={theme}
            onThemeToggle={onThemeToggle}
            user={config.user}
          />
          <div className="flex flex-1">
            <AppSidebar config={config} />
            <SidebarInset>
              <Outlet />
            </SidebarInset>
          </div>
        </SidebarProvider>
      </div>
    </TooltipProvider>
  )
}
