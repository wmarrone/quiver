import { useState } from 'react'
import { useSunoInboundDropsQuery, useSunoInboundInboxQuery } from '@/hooks/useSunoInboundDrops'
import { DropLogSection } from './DropLogSection'
import { InboxSection } from './InboxSection'
import { SageExportSection } from './SageExportSection'

export default function AdminSunoInboundRoute() {
  const dropsQuery = useSunoInboundDropsQuery()
  const inbox = useSunoInboundInboxQuery()
  const [openSlug, setOpenSlug] = useState<string | null>(null)

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Suno inbound</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Nightly CSVs Suno uploaded, and the practice files we wrote (last 90 days). This is a
          split log — nothing is imported into CDR from these files yet.
        </p>
      </div>

      <InboxSection inbox={inbox} />

      <DropLogSection
        query={dropsQuery}
        inbox={inbox}
        openSlug={openSlug}
        onToggleSlug={setOpenSlug}
      />

      <SageExportSection />
    </div>
  )
}
