import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { DefaultsEditor } from './DefaultsEditor'
import { OverridesEditor } from './OverridesEditor'
export default function AdminFeatureAccessRoute() {
  return (
    <div className="mx-auto flex w-full max-w-none flex-col gap-6 p-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Feature access</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Edit global defaults by organization type and role, or per-organization overrides.
          Features are grouped like the sidebar (Admin, Financial, Clinical). Changes are audited on
          the server. Platform org columns only show toggles for features that can appear in the
          platform Tools menu when enabled for{' '}
          <span className="text-foreground font-medium">Admin</span> or{' '}
          <span className="text-foreground font-medium">User</span>.
        </p>
      </div>

      <Tabs defaultValue="defaults">
        <TabsList>
          <TabsTrigger value="defaults">Defaults</TabsTrigger>
          <TabsTrigger value="overrides">Per-org overrides</TabsTrigger>
        </TabsList>
        <TabsContent value="defaults">
          <DefaultsEditor />
        </TabsContent>
        <TabsContent value="overrides">
          <OverridesEditor />
        </TabsContent>
      </Tabs>
    </div>
  )
}
