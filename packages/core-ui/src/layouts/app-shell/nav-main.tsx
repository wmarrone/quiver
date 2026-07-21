import { Link, useLocation } from 'react-router-dom'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../components/ui/collapsible'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
  useSidebar,
} from '../../components/ui/sidebar'
import { ChevronRightIcon } from 'lucide-react'
import type { NavGroup, NavMainItem } from './types'

function NavMenuItems({ items }: { items: NavMainItem[] }) {
  const location = useLocation()
  const { state, isMobile } = useSidebar()
  const isIconCollapsed = state === 'collapsed' && !isMobile

  return (
    <SidebarMenu>
      {items.map((item) => {
        const hasChildren = (item.items?.length ?? 0) > 0
        const isActive = item.matchEnd
          ? location.pathname === item.url
          : item.url === '/'
            ? location.pathname === '/'
            : location.pathname.startsWith(item.url)

        if (!hasChildren) {
          return (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton asChild tooltip={item.title} isActive={isActive}>
                <Link to={item.url}>
                  {item.icon}
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        }

        if (isIconCollapsed) {
          return (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton asChild tooltip={item.title} isActive={isActive}>
                <Link to={item.url}>
                  {item.icon}
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        }

        return (
          <Collapsible
            key={item.title}
            asChild
            defaultOpen={item.isActive || isActive}
            className="group/collapsible"
          >
            <SidebarMenuItem>
              <CollapsibleTrigger asChild>
                <SidebarMenuButton tooltip={item.title} isActive={isActive}>
                  {item.icon}
                  <span>{item.title}</span>
                  <ChevronRightIcon className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                </SidebarMenuButton>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarMenuSub>
                  {item.items?.map((subItem) => (
                    <SidebarMenuSubItem key={subItem.title}>
                      <SidebarMenuSubButton asChild>
                        {subItem.url.includes('#') ? (
                          <a href={subItem.url}>
                            <span>{subItem.title}</span>
                          </a>
                        ) : (
                          <Link to={subItem.url}>
                            <span>{subItem.title}</span>
                          </Link>
                        )}
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  ))}
                </SidebarMenuSub>
              </CollapsibleContent>
            </SidebarMenuItem>
          </Collapsible>
        )
      })}
    </SidebarMenu>
  )
}

export function NavGroups({ groups }: { groups: NavGroup[] }) {
  return (
    <>
      {groups.map((group, index) => (
        <div key={group.label ?? `nav-group-${index}`} className="contents">
          {group.separatorBefore === true ? <SidebarSeparator className="my-3" /> : null}
          <SidebarGroup>
            {group.label != null && group.label !== '' ? (
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            ) : null}
            <NavMenuItems items={group.items} />
          </SidebarGroup>
        </div>
      ))}
    </>
  )
}

/** @deprecated Prefer NavGroups with a single group. */
export function NavMain({
  items,
  groupLabel = 'Platform',
}: {
  items: NavMainItem[]
  groupLabel?: string
}) {
  return <NavGroups groups={[{ label: groupLabel, items }]} />
}
