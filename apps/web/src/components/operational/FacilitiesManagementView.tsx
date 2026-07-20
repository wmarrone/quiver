import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
import { OrgProfileForm } from '@/components/operational/OrgProfileForm'
import { VendorContractList } from '@/components/operational/VendorContractList'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'

export function FacilitiesManagementView() {
  const { data: session, isLoading } = useSessionQuery()
  const principal = session?.principal

  if (isLoading || principal == null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Facilities management</h1>
        <p className="text-muted-foreground text-sm">Organization: {principal.orgSlug}</p>
      </div>

      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="contracts">Contracts</TabsTrigger>
          <TabsTrigger value="licenses">Licenses</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="space-y-4 pt-4">
          <div className="space-y-2">
            <h2 className="text-lg font-medium tracking-tight">Practice operational profile</h2>
            <p className="text-muted-foreground text-sm">
              Legal names, tax ID, HQ address, and owner contacts for this practice.
            </p>
          </div>
          <OrgProfileForm />
        </TabsContent>

        <TabsContent value="contracts" className="space-y-4 pt-4">
          <div className="space-y-2">
            <h2 className="text-lg font-medium tracking-tight">Vendor contracts</h2>
            <p className="text-muted-foreground text-sm">
              Leases, insurance, utilities, HVAC, and other facility service agreements.
            </p>
          </div>
          <VendorContractList />
        </TabsContent>

        <TabsContent value="licenses" className="space-y-4 pt-4">
          <div className="space-y-2">
            <h2 className="text-lg font-medium tracking-tight">Licenses &amp; permits</h2>
            <p className="text-muted-foreground text-sm">
              Business operating permits, sales-tax registrations, occupancy certificates, and
              related licenses.
            </p>
          </div>
          <OpsLicenseList />
        </TabsContent>
      </Tabs>
    </div>
  )
}
