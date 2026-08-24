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
        // Clear the fixed bottom-left Impersonate button / impersonation PHI peeker
        // (operator shell and any shell while impersonating or PHI-elevated).
        className="pb-24 scroll-pb-24"
      >
        <nav aria-label="Primary">
          <NavGroups groups={config.navGroups} />
        </nav>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
