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
import type { NavGroup, NavMainItem, NavSubItem } from './types'

/** Pathname match for a nav URL (ignores hash fragments). */
function isNavUrlActive(pathname: string, url: string, matchEnd?: boolean): boolean {
  const pathOnly = url.split('#')[0] ?? ''
  if (pathOnly === '' || pathOnly === '/') {
    return pathname === '/'
  }
  if (matchEnd) {
    return pathname === pathOnly
  }
  return pathname === pathOnly || pathname.startsWith(`${pathOnly}/`)
}

/**
 * Among sibling sub-items, only the most specific (longest) matching URL is
 * active — so `/vcp` does not stay highlighted on `/vcp/planner`.
 */
function activeSubItemUrl(pathname: string, items: NavSubItem[] | undefined): string | null {
  if (items == null || items.length === 0) {
    return null
  }
  let best: string | null = null
  for (const sub of items) {
    if (!isNavUrlActive(pathname, sub.url, sub.matchEnd)) {
      continue
    }
    if (best === null || sub.url.length > best.length) {
      best = sub.url
    }
  }
  return best
}

function NavMenuItems({ items }: { items: NavMainItem[] }) {
  const location = useLocation()
  const { state, isMobile } = useSidebar()
  const isIconCollapsed = state === 'collapsed' && !isMobile

  return (
    <SidebarMenu>
      {items.map((item) => {
        const hasChildren = (item.items?.length ?? 0) > 0
        const activeChildUrl = activeSubItemUrl(location.pathname, item.items)
        const selfActive = isNavUrlActive(location.pathname, item.url, item.matchEnd)
        // Parent highlights when its own URL matches, or any child is the current page
        // (needed when sibling child URLs do not share a common prefix).
        const isActive = hasChildren ? activeChildUrl != null || selfActive : selfActive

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
                      <SidebarMenuSubButton asChild isActive={activeChildUrl === subItem.url}>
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
