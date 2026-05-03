import { Sidebar, SidebarContent, SidebarHeader, SidebarRail } from '../../components/ui/sidebar'
import { NavMain } from './nav-main'
import { AppSwitcher } from './app-switcher'
import type { AppShellConfig } from './types'

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  config: AppShellConfig
}

export function AppSidebar({ config, ...props }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <AppSwitcher
          apps={config.apps}
          menuLabel={config.appSwitcherMenuLabel}
          addLabel={config.appSwitcherAddLabel}
        />
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={config.navMain} groupLabel={config.navMainGroupLabel ?? 'Platform'} />
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
