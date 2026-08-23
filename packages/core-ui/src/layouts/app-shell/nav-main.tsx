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
import { scrollToHashId } from './hash-scroll'
import { clusterNavGroups } from './clusterNavGroups'
import type { NavGroup, NavMainItem, NavSubItem } from './types'

function hashFromNavUrl(url: string): string | null {
  const i = url.indexOf('#')
  return i >= 0 ? url.slice(i) : null
}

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

function normalizeHash(hash: string): string {
  if (hash === '' || hash === '#') return ''
  return hash.startsWith('#') ? hash : `#${hash}`
}

/**
 * Among sibling sub-items, only the most specific matching URL is active.
 * Hash-bearing items (`/components#tree`) match on pathname + hash; path-only
 * items keep the longest-prefix rule so `/vcp` does not stay highlighted on
 * `/vcp/planner`.
 */
function activeSubItemUrl(
  pathname: string,
  hash: string,
  items: NavSubItem[] | undefined,
): string | null {
  if (items == null || items.length === 0) {
    return null
  }

  const currentHash = normalizeHash(hash)
  if (currentHash !== '') {
    for (const sub of items) {
      const fragment = sub.url.includes('#') ? `#${sub.url.split('#')[1] ?? ''}` : ''
      if (fragment === '' || fragment !== currentHash) continue
      if (isNavUrlActive(pathname, sub.url, sub.matchEnd)) {
        return sub.url
      }
    }
  }

  let best: string | null = null
  for (const sub of items) {
    // Hash anchors are only active when the fragment matches (handled above).
    if (sub.url.includes('#')) continue
    if (!isNavUrlActive(pathname, sub.url, sub.matchEnd)) continue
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
        const activeChildUrl = activeSubItemUrl(location.pathname, location.hash, item.items)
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
                  {item.items?.map((subItem) => {
                    const hash = hashFromNavUrl(subItem.url)
                    return (
                      <SidebarMenuSubItem key={subItem.title}>
                        <SidebarMenuSubButton asChild isActive={activeChildUrl === subItem.url}>
                          <Link
                            to={subItem.url}
                            onClick={() => {
                              // Same-hash clicks don't re-run route effects; force scroll.
                              if (hash != null) {
                                requestAnimationFrame(() => scrollToHashId(hash))
                              }
                            }}
                          >
                            <span>{subItem.title}</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    )
                  })}
                </SidebarMenuSub>
              </CollapsibleContent>
            </SidebarMenuItem>
          </Collapsible>
        )
      })}
    </SidebarMenu>
  )
}

function NavGroupBlock({ group }: { group: NavGroup }) {
  return (
    <div className="contents">
      {group.separatorBefore === true ? <SidebarSeparator className="my-3" /> : null}
      <SidebarGroup>
        {group.label != null && group.label !== '' ? (
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
        ) : null}
        <NavMenuItems items={group.items} />
      </SidebarGroup>
    </div>
  )
}

export function NavGroups({ groups }: { groups: NavGroup[] }) {
  const clusters = clusterNavGroups(groups)
  let groupIndex = 0

  return (
    <>
      {clusters.map((cluster, clusterIndex) => {
        const startIndex = groupIndex
        const body = cluster.groups.map((group) => {
          const index = groupIndex
          groupIndex += 1
          return <NavGroupBlock key={group.label ?? `nav-group-${index}`} group={group} />
        })
        if (cluster.surface === 'org-context') {
          return (
            <div
              key={`nav-surface-${cluster.surface}-${clusterIndex}`}
              data-nav-surface="org-context"
            >
              {body}
            </div>
          )
        }
        return (
          <div key={`nav-surface-default-${startIndex}`} className="contents">
            {body}
          </div>
        )
      })}
    </>
  )
}

/**
 * Resolve the human page label for the current location from shell nav groups,
 * using the same active-matching rules as the sidebar.
 */
export function resolveNavTitle(
  pathname: string,
  hash: string,
  navGroups: NavGroup[],
): string | undefined {
  let bestTitle: string | undefined
  let bestScore = -1

  for (const group of navGroups) {
    for (const item of group.items) {
      const hasChildren = (item.items?.length ?? 0) > 0
      if (hasChildren) {
        const activeChildUrl = activeSubItemUrl(pathname, hash, item.items)
        if (activeChildUrl != null) {
          const sub = item.items?.find((s) => s.url === activeChildUrl)
          if (sub != null && activeChildUrl.length > bestScore) {
            bestScore = activeChildUrl.length
            bestTitle = sub.title
          }
          continue
        }
      }
      if (!isNavUrlActive(pathname, item.url, item.matchEnd)) continue
      const pathOnly = item.url.split('#')[0] ?? ''
      if (pathOnly.length > bestScore) {
        bestScore = pathOnly.length
        bestTitle = item.title
      }
    }
  }

  return bestTitle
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
