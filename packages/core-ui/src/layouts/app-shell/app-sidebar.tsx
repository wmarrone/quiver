import { Sidebar, SidebarContent, SidebarRail } from '../../components/ui/sidebar'
import type { SidebarTone } from '../../components/ui/sidebar'
import { NavGroups } from './nav-main'
import type { AppShellConfig } from './types'

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  config: AppShellConfig
  tone?: SidebarTone
}

export function AppSidebar({ config, tone = 'default', ...props }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon" tone={tone} {...props}>
      <SidebarContent
        // Clear the fixed Impersonate / PHI peeker that sits on the lower-left rail.
        className={tone === 'operator' ? 'pb-20 scroll-pb-20' : undefined}
      >
        <nav aria-label="Primary">
          <NavGroups groups={config.navGroups} />
        </nav>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
