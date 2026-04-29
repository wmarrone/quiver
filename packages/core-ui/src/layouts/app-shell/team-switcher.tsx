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
import type { TeamItem } from './types'

export function TeamSwitcher({
  teams,
  menuLabel = 'Apps',
  addLabel,
}: {
  teams: TeamItem[]
  /** Label above the list in the dropdown (apps / product areas, not org teams). */
  menuLabel?: string
  /** `undefined`: show default "Add app" row; `null`: hide; string: custom label. */
  addLabel?: string | null
}) {
  const { isMobile } = useSidebar()
  const [activeSet, setActiveSet] = React.useState(teams[0])
  const showAddRow = addLabel !== null
  const addRowLabel = addLabel === undefined ? 'Add app' : addLabel

  if (!activeSet) {
    return null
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
                {activeSet.logo}
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{activeSet.name}</span>
                <span className="truncate text-xs">{activeSet.plan}</span>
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
            {teams.map((set, index) => (
              <DropdownMenuItem
                key={set.name}
                onClick={() => setActiveSet(set)}
                className="gap-2 p-2"
              >
                <div className="flex size-6 items-center justify-center rounded-md border">
                  {set.logo}
                </div>
                {set.name}
                <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut>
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
