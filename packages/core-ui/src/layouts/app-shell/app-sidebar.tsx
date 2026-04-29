import { Sidebar, SidebarContent, SidebarHeader, SidebarRail } from '../../components/ui/sidebar'
import { NavMain } from './nav-main'
import { NavProjects } from './nav-projects'
import { TeamSwitcher } from './team-switcher'
import type { AppShellConfig } from './types'

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  config: AppShellConfig
}

export function AppSidebar({ config, ...props }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <TeamSwitcher
          teams={config.teams}
          menuLabel={config.featureSetSwitcherMenuLabel}
          addLabel={config.featureSetSwitcherAddLabel}
        />
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={config.navMain} groupLabel={config.navMainGroupLabel ?? 'Platform'} />
        <NavProjects projects={config.navProjects} />
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
