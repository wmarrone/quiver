import * as React from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '../../components/ui/sidebar'
import { ChevronsUpDownIcon, PlusIcon } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { AppSwitcherItem } from './types'

function pickRoutedActiveApp(apps: AppSwitcherItem[], pathname: string): AppSwitcherItem {
  const adminApp = apps.find((a) => a.route?.startsWith('/admin'))
  if (adminApp?.route != null && pathname.startsWith('/admin')) {
    return adminApp
  }
  const orgApp = apps.find((a) => a.route != null && !a.route.startsWith('/admin'))
  return orgApp ?? apps[0]!
}

export function AppSwitcher({
  apps,
  menuLabel = 'Apps',
  addLabel,
}: {
  apps: AppSwitcherItem[]
  /** Label above the list in the dropdown. */
  menuLabel?: string
  /** `undefined`: show default "Add app" row; `null`: hide; string: custom label. */
  addLabel?: string | null
}) {
  const { isMobile } = useSidebar()
  const location = useLocation()
  const navigate = useNavigate()
  const routerMode = apps.some((a) => a.route != null && a.route !== '')
  const [localActive, setLocalActive] = React.useState<AppSwitcherItem | undefined>(() => apps[0])

  React.useEffect(() => {
    if (!routerMode && apps[0] != null) {
      setLocalActive((prev) => prev ?? apps[0])
    }
  }, [routerMode, apps])

  const activeApp = React.useMemo(() => {
    if (routerMode) {
      return pickRoutedActiveApp(apps, location.pathname)
    }
    return localActive ?? apps[0]
  }, [routerMode, apps, location.pathname, localActive])

  const showAddRow = addLabel !== null
  const addRowLabel = addLabel === undefined ? 'Add app' : addLabel

  if (!activeApp) {
    return null
  }

  function onSelectApp(app: AppSwitcherItem) {
    if (routerMode && app.route != null && app.route !== '') {
      navigate(app.route)
    } else {
      setLocalActive(app)
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu tone="sidebar">
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                {activeApp.logo}
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{activeApp.name}</span>
                <span className="truncate text-xs">{activeApp.plan}</span>
              </div>
              <ChevronsUpDownIcon className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            align="start"
            side={isMobile ? 'bottom' : 'right'}
            sideOffset={4}
          >
            <DropdownMenuLabel className="text-muted-foreground text-xs">
              {menuLabel}
            </DropdownMenuLabel>
            {apps.map((app, index) => (
              <DropdownMenuItem
                key={app.name}
                onClick={() => onSelectApp(app)}
                className="gap-2 p-2"
              >
                <div className="flex size-6 items-center justify-center rounded-md border">
                  {app.logo}
                </div>
                {app.name}
                {!routerMode ? <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut> : null}
              </DropdownMenuItem>
            ))}
            {showAddRow ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2 p-2">
                  <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                    <PlusIcon className="size-4" />
                  </div>
                  <div className="text-muted-foreground font-medium">{addRowLabel}</div>
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
