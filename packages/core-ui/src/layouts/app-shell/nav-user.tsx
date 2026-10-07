import { Avatar, AvatarFallback, AvatarImage } from '../../components/ui/avatar'
import { Button } from '../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '../../components/ui/sidebar'
import {
  BadgeCheckIcon,
  BellIcon,
  Building2Icon,
  ChevronsUpDownIcon,
  CreditCardIcon,
  LogOutIcon,
  SparklesIcon,
} from 'lucide-react'
import { cn } from '@quiver/core-ui/lib/utils'
import type { ReactNode } from 'react'
import type { OrgSwitcherConfig, UserItem } from './types'

function UserDropdownContent({
  user,
  onSignOut,
  orgSwitcher,
  extraMenuItems,
}: {
  user: UserItem
  onSignOut?: () => void | Promise<void>
  orgSwitcher?: OrgSwitcherConfig
  extraMenuItems?: ReactNode
}) {
  const minimal = onSignOut != null
  const showOrgSwitcher = orgSwitcher != null && orgSwitcher.options.length > 1
  const singleOrg =
    orgSwitcher != null && orgSwitcher.options.length === 1
      ? (orgSwitcher.options.find((o) => o.id === orgSwitcher.activeId) ?? orgSwitcher.options[0])
      : undefined

  return (
    <>
      <DropdownMenuLabel className="p-0 font-normal">
        <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
          <Avatar className="size-8 rounded-lg">
            <AvatarImage src={user.avatar} alt={user.name} />
            <AvatarFallback className="bg-sidebar-accent text-sidebar-foreground rounded-lg">
              {user.name.slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{user.name}</span>
            <span className="truncate text-xs">{user.email}</span>
          </div>
        </div>
      </DropdownMenuLabel>
      {showOrgSwitcher ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-muted-foreground flex items-center gap-1.5 text-xs font-normal">
            <Building2Icon className="size-3.5" aria-hidden />
            Working as
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={orgSwitcher.activeId}
            onValueChange={(id) => {
              if (id.length > 0 && id !== orgSwitcher.activeId && !orgSwitcher.pending) {
                orgSwitcher.onSelect(id)
              }
            }}
          >
            {orgSwitcher.options.map((org) => (
              <DropdownMenuRadioItem
                key={org.id}
                value={org.id}
                disabled={orgSwitcher.pending}
                className="items-start py-2"
              >
                <div className="grid gap-0.5 leading-tight">
                  <span className="font-medium">{org.label}</span>
                  {org.description != null && org.description.length > 0 ? (
                    <span className="text-muted-foreground text-xs font-normal">
                      {org.description}
                    </span>
                  ) : null}
                </div>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </>
      ) : singleOrg != null ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-muted-foreground flex items-center gap-1.5 text-xs font-normal">
            <Building2Icon className="size-3.5" aria-hidden />
            Working as
          </DropdownMenuLabel>
          <div className="grid gap-0.5 px-2 py-1.5 text-sm leading-tight">
            <span className="truncate font-medium">{singleOrg.label}</span>
            {singleOrg.description != null && singleOrg.description.length > 0 ? (
              <span className="text-muted-foreground truncate text-xs font-normal">
                {singleOrg.description}
              </span>
            ) : null}
          </div>
        </>
      ) : null}
      {!minimal ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem>
              <SparklesIcon />
              Upgrade to Pro
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem>
              <BadgeCheckIcon />
              Account
            </DropdownMenuItem>
            <DropdownMenuItem>
              <CreditCardIcon />
              Billing
            </DropdownMenuItem>
            <DropdownMenuItem>
              <BellIcon />
              Notifications
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
        </>
      ) : (
        <DropdownMenuSeparator />
      )}
      {extraMenuItems != null ? (
        <>
          {extraMenuItems}
          <DropdownMenuSeparator />
        </>
      ) : null}
      <DropdownMenuItem
        onSelect={() => {
          if (onSignOut) void onSignOut()
        }}
      >
        <LogOutIcon />
        Log out
      </DropdownMenuItem>
    </>
  )
}

export function NavUser({
  user,
  onSignOut,
  orgSwitcher,
  extraMenuItems,
}: {
  user: UserItem
  onSignOut?: () => void | Promise<void>
  orgSwitcher?: OrgSwitcherConfig
  extraMenuItems?: ReactNode
}) {
  const { isMobile } = useSidebar()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu tone="sidebar">
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarImage src={user.avatar} alt={user.name} />
                <AvatarFallback className="bg-sidebar-accent text-sidebar-foreground rounded-lg">
                  {user.name.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-xs">{user.email}</span>
              </div>
              <ChevronsUpDownIcon className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={4}
          >
            <UserDropdownContent
              user={user}
              onSignOut={onSignOut}
              orgSwitcher={orgSwitcher}
              extraMenuItems={extraMenuItems}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function HeaderUser({
  user,
  onSignOut,
  orgSwitcher,
  extraMenuItems,
  tone = 'default',
}: {
  user: UserItem
  onSignOut?: () => void | Promise<void>
  orgSwitcher?: OrgSwitcherConfig
  extraMenuItems?: ReactNode
  tone?: 'default' | 'header'
}) {
  const onDarkHeader = tone === 'header'
  const activeOrgLabel =
    orgSwitcher != null
      ? (orgSwitcher.options.find((o) => o.id === orgSwitcher.activeId)?.label ??
        orgSwitcher.options[0]?.label)
      : undefined

  return (
    <DropdownMenu tone="sidebar">
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className={cn(
            'h-8 gap-2 px-2',
            onDarkHeader &&
              'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-accent-foreground',
          )}
        >
          <Avatar className="size-7 rounded-lg">
            <AvatarImage src={user.avatar} alt={user.name} />
            <AvatarFallback
              className={cn(
                'rounded-lg text-xs',
                onDarkHeader && 'bg-sidebar-accent text-sidebar-foreground',
              )}
            >
              {user.name.slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="hidden flex-col text-left text-xs leading-tight sm:flex">
            <span className={cn('truncate font-medium', onDarkHeader && 'text-sidebar-foreground')}>
              {user.name}
            </span>
            <span
              className={cn(
                'truncate',
                onDarkHeader ? 'text-sidebar-foreground/70' : 'text-muted-foreground',
              )}
            >
              {activeOrgLabel != null ? activeOrgLabel : user.email}
            </span>
          </div>
          <ChevronsUpDownIcon
            className={cn(
              'size-3.5',
              onDarkHeader ? 'text-sidebar-foreground/70' : 'text-muted-foreground',
            )}
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-56 rounded-lg" side="bottom" align="end" sideOffset={4}>
        <UserDropdownContent
          user={user}
          onSignOut={onSignOut}
          orgSwitcher={orgSwitcher}
          extraMenuItems={extraMenuItems}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
