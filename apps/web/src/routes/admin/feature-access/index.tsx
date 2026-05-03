import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { DefaultsEditor } from './DefaultsEditor'
import { OverridesEditor } from './OverridesEditor'

export default function AdminFeatureAccessRoute() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Feature access</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Edit global defaults by organization type and role, or per-organization overrides. Changes
          are audited on the server.
        </p>
      </div>

      <Tabs defaultValue="defaults">
        <TabsList>
          <TabsTrigger value="defaults">Defaults</TabsTrigger>
          <TabsTrigger value="overrides">Per-org overrides</TabsTrigger>
        </TabsList>
        <TabsContent value="defaults" className="pt-4">
          <DefaultsEditor />
        </TabsContent>
        <TabsContent value="overrides" className="pt-4">
          <OverridesEditor />
        </TabsContent>
      </Tabs>
    </div>
  )
}
