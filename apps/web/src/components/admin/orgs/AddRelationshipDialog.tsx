import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgResponse } from '@quiver/types'
import {
  RELATIONSHIP_CONTEXT_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  validatePairing,
} from '@quiver/types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { RelationshipCreationPreset } from './relationshipCreationActions'

const STAKEHOLDER_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

type AddRelationshipDialogProps = {
  preset: RelationshipCreationPreset | null
  onOpenChange: (open: boolean) => void
  currentOrg: OrgResponse
  orgDirectory: OrgResponse[]
}

export function AddRelationshipDialog({
  preset,
  onOpenChange,
  currentOrg,
  orgDirectory,
}: AddRelationshipDialogProps) {
  const open = preset != null
  const client = useApiClient()
  const qc = useQueryClient()
  const [counterpartId, setCounterpartId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [isHipaaBa, setIsHipaaBa] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }
    setCounterpartId(null)
    setSearch('')
    setIsHipaaBa(false)
  }, [open, preset?.id])

  const pairingEligible = useMemo(() => {
    if (preset == null) {
      return []
    }
    return orgDirectory.filter((o) => {
      if (o.id === currentOrg.id || o.deactivatedAt != null) {
        return false
      }
      const sourceType = preset.direction === 'outgoing' ? currentOrg.type : o.type
      const targetType = preset.direction === 'outgoing' ? o.type : currentOrg.type
      return validatePairing(sourceType, preset.contextCode, targetType).ok
    })
  }, [orgDirectory, currentOrg.id, currentOrg.type, preset])

  const filteredCounterparts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return pairingEligible
      .filter((o) => {
        if (q.length === 0) {
          return true
        }
        return o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q)
      })
      .slice(0, 50)
  }, [pairingEligible, search])

  useEffect(() => {
    if (preset != null && preset.contextCode === STAKEHOLDER_CODE) {
      setIsHipaaBa(false)
    }
  }, [preset])

  const selectedContextDef =
    preset != null ? RELATIONSHIP_CONTEXT_BY_CODE.get(preset.contextCode) : undefined
  const isStakeholder = preset != null && preset.contextCode === STAKEHOLDER_CODE

  const createMut = useMutation({
    mutationFn: () => {
      if (preset == null || counterpartId == null) {
        throw new Error('counterpart')
      }
      const ctx = preset.contextCode
      if (preset.direction === 'outgoing') {
        return client.orgRelationships.create({
          sourceOrgId: currentOrg.id,
          targetOrgId: counterpartId,
          context: ctx,
          isHipaaBa: isStakeholder ? false : isHipaaBa || undefined,
        })
      }
      return client.orgRelationships.create({
        sourceOrgId: counterpartId,
        targetOrgId: currentOrg.id,
        context: ctx,
        isHipaaBa: isStakeholder ? false : isHipaaBa || undefined,
      })
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['org-relationships'] })
      toast.success('Relationship created.')
      onOpenChange(false)
      setCounterpartId(null)
      setSearch('')
      setIsHipaaBa(false)
    },
    onError: () => {
      toast.error('Could not create relationship.')
    },
  })

  const emptyListMessage =
    pairingEligible.length === 0
      ? 'No organizations in the directory match this relationship. Add or activate the counterpart org first.'
      : 'No matches.'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{preset?.title ?? 'Add relationship'}</DialogTitle>
        </DialogHeader>
        {preset == null ? null : (
          <div className="flex flex-col gap-4 py-2">
            {selectedContextDef != null ? (
              <p className="text-muted-foreground text-xs leading-relaxed">
                {selectedContextDef.description}
              </p>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="counterpart-search">Counterpart organization</Label>
              <Input
                id="counterpart-search"
                placeholder="Filter by name or slug"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="border-input max-h-48 overflow-auto rounded-md border">
                {filteredCounterparts.length === 0 ? (
                  <p className="text-muted-foreground p-3 text-sm">{emptyListMessage}</p>
                ) : (
                  <ul className="divide-y">
                    {filteredCounterparts.map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          className={`hover:bg-muted flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm ${
                            counterpartId === o.id ? 'bg-muted' : ''
                          }`}
                          onClick={() => setCounterpartId(o.id)}
                        >
                          <span className="font-medium">{o.name}</span>
                          <span className="text-muted-foreground font-mono text-xs">{o.slug}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="rel-ba"
                checked={isHipaaBa}
                disabled={isStakeholder}
                onCheckedChange={(c) => setIsHipaaBa(c === true)}
              />
              <Label htmlFor="rel-ba" className="text-sm font-normal">
                HIPAA business associate (source toward target). Not used for stakeholder edges.
              </Label>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={counterpartId == null || createMut.isPending}
                onClick={() => createMut.mutate()}
              >
                {createMut.isPending ? 'Saving…' : 'Add'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
