import * as React from 'react'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '../../components/ui/sidebar'
import { useNavigate } from 'react-router-dom'
import type { AppSwitcherItem } from './types'

/**
 * Sidebar header brand button. Renders a single app entry (the only app for the current shell).
 * Clicking navigates to the entry's `route` when one is provided. The dropdown-based "switcher"
 * was removed when the platform stopped modeling multiple "apps" as an access entity.
 */
export function AppSwitcher({
  apps,
}: {
  apps: AppSwitcherItem[]
  /** Retained for backwards-compatible callers; no longer rendered. */
  menuLabel?: string
  /** Retained for backwards-compatible callers; no longer rendered. */
  addLabel?: string | null
}) {
  const navigate = useNavigate()
  const app = apps[0]
  const route = app?.route
  const onClick = React.useCallback(() => {
    if (route != null && route !== '') {
      navigate(route)
    }
  }, [navigate, route])
  if (app == null) {
    return null
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" onClick={onClick}>
          <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
            {app.logo}
          </div>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{app.name}</span>
            <span className="truncate text-xs">{app.plan}</span>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
