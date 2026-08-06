import * as React from 'react'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@quiver/core-ui/components/ui/resizable'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@quiver/core-ui/components/ui/sidebar'
import { HomeIcon, SettingsIcon, UsersIcon } from 'lucide-react'
import { DemoGrid } from './ButtonsSection'

export function LayoutSection() {
  const [active, setActive] = React.useState('home')

  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Sidebar">
        <div className="col-span-full overflow-hidden rounded-lg border">
          <SidebarProvider
            defaultOpen
            className="min-h-0!"
            style={
              {
                '--sidebar-width': '12rem',
                '--header-height': '0px',
              } as React.CSSProperties
            }
          >
            <div className="flex h-56 w-full">
              <Sidebar collapsible="none" className="border-r">
                <SidebarHeader className="border-b px-2 py-2 text-sm font-medium">
                  Demo App
                </SidebarHeader>
                <SidebarContent>
                  <SidebarGroup>
                    <SidebarGroupLabel>Navigate</SidebarGroupLabel>
                    <SidebarGroupContent>
                      <SidebarMenu>
                        <SidebarMenuItem>
                          <SidebarMenuButton
                            isActive={active === 'home'}
                            onClick={() => setActive('home')}
                          >
                            <HomeIcon />
                            <span>Home</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                        <SidebarMenuItem>
                          <SidebarMenuButton
                            isActive={active === 'team'}
                            onClick={() => setActive('team')}
                          >
                            <UsersIcon />
                            <span>Team</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                        <SidebarMenuItem>
                          <SidebarMenuButton
                            isActive={active === 'settings'}
                            onClick={() => setActive('settings')}
                          >
                            <SettingsIcon />
                            <span>Settings</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      </SidebarMenu>
                    </SidebarGroupContent>
                  </SidebarGroup>
                </SidebarContent>
              </Sidebar>
              <SidebarInset className="bg-background">
                <header className="flex h-10 items-center gap-2 border-b px-3">
                  <SidebarTrigger />
                  <span className="text-sm font-medium capitalize">{active}</span>
                </header>
                <div className="text-muted-foreground p-3 text-sm">
                  Nested sidebar demo (collapsible=&quot;none&quot; so it stays in-flow).
                </div>
              </SidebarInset>
            </div>
          </SidebarProvider>
        </div>
      </DemoGrid>

      <DemoGrid label="Resizable">
        <div className="col-span-full h-40 overflow-hidden rounded-lg border">
          <ResizablePanelGroup orientation="horizontal" className="size-full">
            <ResizablePanel defaultSize={40} minSize={20}>
              <div className="bg-muted/40 text-muted-foreground flex size-full items-center justify-center text-sm">
                Left
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={60} minSize={20}>
              <div className="text-muted-foreground flex size-full items-center justify-center text-sm">
                Right — drag the handle
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      </DemoGrid>
    </div>
  )
}
