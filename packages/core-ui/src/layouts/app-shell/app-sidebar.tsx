import { Sidebar, SidebarContent, SidebarRail } from '../../components/ui/sidebar'
import { NavGroups } from './nav-main'
import type { AppShellConfig } from './types'

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  config: AppShellConfig
}

export function AppSidebar({ config, ...props }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarContent>
        <nav aria-label="Primary">
          <NavGroups groups={config.navGroups} />
        </nav>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
