import { OrgProfileForm } from '@/components/operational/OrgProfileForm'
import { OwnerPracticePicker } from '@/components/operational/OwnerPracticePicker'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import { pickShell } from '@/shells/pickShell'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useState } from 'react'

export default function PracticeProfileRoute() {
  const { data: session, isLoading } = useSessionQuery()
  const principal = session?.principal
  const impersonation = session?.impersonation ?? null
  const orgName = useActiveOrgName()
  const [selectedPracticeSlug, setSelectedPracticeSlug] = useState<string | null>(null)

  if (isLoading || principal == null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  const shell = pickShell(principal, impersonation)
  const needsPracticePicker = shell === 'portfolio' && principal.isPracticeGroup !== true
  const ownerPracticeSlug = needsPracticePicker ? selectedPracticeSlug : undefined
  const title = needsPracticePicker ? 'Practice profiles' : 'Practice profile'
  const description = needsPracticePicker
    ? 'Select a practice in your portfolio to view or edit its legal names, tax ID, HQ address, and owner contacts.'
    : 'Legal names, tax ID, HQ address, and owner contacts for this practice.'

  return (
    <div className="w-full space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground text-sm">{description}</p>
      </div>
      {needsPracticePicker ? (
        <OwnerPracticePicker
          value={selectedPracticeSlug ?? undefined}
          allowNetworkWide={false}
          label="Practice"
          onChange={({ practiceSlug }) => {
            setSelectedPracticeSlug(
              practiceSlug != null && practiceSlug.length > 0 ? practiceSlug : null,
            )
          }}
        />
      ) : null}
      {needsPracticePicker && selectedPracticeSlug == null ? (
        <p className="text-muted-foreground text-sm">Choose a practice to load its profile.</p>
      ) : (
        <>
          <OrgProfileForm ownerPracticeSlug={ownerPracticeSlug} />
          {!needsPracticePicker ? (
            <>
              <DocumentsPanel
                inline
                hostType="org"
                hostSlug={principal.orgSlug}
                hostLabel={orgName}
              />
              <ExternalCredentialsPanel
                inline
                hostType="org"
                hostSlug={principal.orgSlug}
                hostLabel={orgName}
              />
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
