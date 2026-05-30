import { Sidebar, SidebarContent, SidebarRail } from '../../components/ui/sidebar'
import { NavMain } from './nav-main'
import type { AppShellConfig } from './types'

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  config: AppShellConfig
}

export function AppSidebar({ config, ...props }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarContent>
        <NavMain items={config.navMain} groupLabel={config.navMainGroupLabel ?? 'Platform'} />
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
