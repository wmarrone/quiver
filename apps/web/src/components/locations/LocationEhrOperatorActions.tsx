import {
  useAttachLocationEhrLinkMutation,
  useLocationMergeRun,
  useMergeLocationsMutation,
  useOrgLocationEhrLinks,
  useSetLocationCdrPrimaryMutation,
} from '@/hooks/useLocations'
import { ApiError } from '@quiver/api-client'
import type { LocationEhrLinkResponse, LocationResponse } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

export function LocationEhrClinicCell({
  locationSlug,
  links,
}: {
  locationSlug: string
  links: LocationEhrLinkResponse[]
}) {
  const mine = links.filter((l) => l.locationSlug === locationSlug)
  if (mine.length === 0) return <span className="text-muted-foreground">—</span>
  return (
    <div className="flex flex-col gap-1">
      {mine.map((link) => (
        <span key={link.slug} className="font-mono text-xs">
          {link.ehrId}
          {link.isCdrPrimary ? (
            <Badge variant="secondary" className="ml-1">
              primary
            </Badge>
          ) : null}
          {link.deactivatedAt != null ? (
            <Badge variant="outline" className="ml-1">
              inactive
            </Badge>
          ) : null}
        </span>
      ))}
    </div>
  )
}

export function LocationEhrOperatorActions({
  orgSlug,
  location,
  allLocations,
  links,
}: {
  orgSlug: string
  location: LocationResponse
  allLocations: LocationResponse[]
  links: LocationEhrLinkResponse[]
}) {
  const attachMutation = useAttachLocationEhrLinkMutation(orgSlug)
  const primaryMutation = useSetLocationCdrPrimaryMutation(orgSlug)
  const mergeMutation = useMergeLocationsMutation(orgSlug)
  const [attachOpen, setAttachOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [ehrId, setEhrId] = useState('')
  const [survivorSlug, setSurvivorSlug] = useState('')
  const [mergeRunSlug, setMergeRunSlug] = useState<string | undefined>()
  const mergeRun = useLocationMergeRun(orgSlug, mergeRunSlug)
  const mine = links.filter((l) => l.locationSlug === location.slug)

  useEffect(() => {
    if (mergeRun.data?.status === 'succeeded') {
      toast.success('Location merge finished')
      setMergeRunSlug(undefined)
      setMergeOpen(false)
    } else if (mergeRun.data?.status === 'failed' || mergeRun.data?.status === 'interrupted') {
      toast.error(mergeRun.data.fatal ?? 'Location merge failed')
      setMergeRunSlug(undefined)
    }
  }, [mergeRun.data?.status, mergeRun.data?.fatal])

  async function handleAttach() {
    try {
      await attachMutation.mutateAsync({ locationSlug: location.slug, ehrId: ehrId.trim() })
      toast.success('EHR clinic attached')
      setAttachOpen(false)
      setEhrId('')
    } catch (e) {
      toast.error(e instanceof ApiError && e.detail != null ? e.detail : 'Could not attach clinic')
    }
  }

  async function handleMerge() {
    if (survivorSlug.length === 0) {
      toast.error('Choose a survivor location')
      return
    }
    try {
      const result = await mergeMutation.mutateAsync({
        sourceSlug: location.slug,
        survivorSlug,
      })
      setMergeRunSlug(result.runSlug)
    } catch (e) {
      toast.error(e instanceof ApiError && e.detail != null ? e.detail : 'Could not start merge')
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setAttachOpen(true)}>
        Attach EHR
      </Button>
      {mine
        .filter((l) => !l.isCdrPrimary)
        .map((link) => (
          <Button
            key={link.slug}
            type="button"
            variant="outline"
            size="sm"
            disabled={primaryMutation.isPending}
            onClick={() =>
              void primaryMutation.mutateAsync({
                locationSlug: location.slug,
                linkSlug: link.slug,
              })
            }
          >
            Set primary
          </Button>
        ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={location.deactivatedAt != null}
        onClick={() => setMergeOpen(true)}
      >
        Merge
      </Button>

      <Dialog open={attachOpen} onOpenChange={setAttachOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Attach EHR clinic</DialogTitle>
            <DialogDescription>
              Extra links are IWMS-only. Visits and billing stay on the CDR primary.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`ehr-id-${location.slug}`}>Clinic id</Label>
            <Input
              id={`ehr-id-${location.slug}`}
              value={ehrId}
              onChange={(e) => setEhrId(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => void handleAttach()} disabled={ehrId.trim().length === 0}>
              Attach
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Merge into another location</DialogTitle>
            <DialogDescription>
              Moves IWMS and CDR rows onto the survivor, then deactivates {location.name}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Survivor</Label>
            <Select value={survivorSlug} onValueChange={setSurvivorSlug}>
              <SelectTrigger>
                <SelectValue placeholder="Choose survivor" />
              </SelectTrigger>
              <SelectContent>
                {allLocations
                  .filter((l) => l.slug !== location.slug && l.deactivatedAt == null)
                  .map((l) => (
                    <SelectItem key={l.slug} value={l.slug}>
                      {l.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {mergeRunSlug != null ? (
              <p className="text-muted-foreground text-sm">
                Merge running… {mergeRun.data?.status ?? 'starting'}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => void handleMerge()}
              disabled={mergeMutation.isPending || mergeRunSlug != null}
            >
              Start merge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function useLocationEhrLinksForOrg(orgSlug: string) {
  const query = useOrgLocationEhrLinks(orgSlug)
  return useMemo(() => query.data?.items ?? [], [query.data?.items])
}
