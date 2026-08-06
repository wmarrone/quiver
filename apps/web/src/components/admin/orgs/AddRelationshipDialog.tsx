import { PENDING_ACTION } from '@/lib/actionVerbs'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgResponse } from '@quiver/types'
import {
  ORG_TYPE_BY_CODE,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  relationshipOtherPartyRoleLabel,
  validatePairing,
} from '@quiver/types'
import {
  holdingCycleWouldExistWithEdges,
  OrgNetworkGraph,
} from '@quiver/core-ui/components/org-network-graph'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import type { RelationshipCreationPreset } from './relationshipCreationActions'

const STAKEHOLDER_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const FRANCHISE_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('franchise')!.code
const BUYING_GROUP_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('buying_group')!.code
const AUD_PRACTICE_CODE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_PRACTICE_CODE = ORG_TYPE_BY_KEY.get('ent_practice')!.code

function isPracticeOrgTypeCode(typeCode: number): boolean {
  return typeCode === AUD_PRACTICE_CODE || typeCode === ENT_PRACTICE_CODE
}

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
  const filterOwnedPracticesForPortfolio =
    open &&
    preset != null &&
    preset.contextCode === PORTFOLIO_CONTEXT_CODE &&
    preset.direction === 'outgoing'

  const activePortfolioTargetsQuery = useQuery({
    queryKey: ['org-relationships', 'active-portfolio-targets'],
    enabled: filterOwnedPracticesForPortfolio,
    queryFn: async () => {
      const rows = await client.orgRelationships.list({ context: PORTFOLIO_CONTEXT_CODE })
      return new Set(rows.map((r) => r.targetOrgId))
    },
  })

  const practicesInActivePortfolio = activePortfolioTargetsQuery.data ?? new Set<number>()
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
      if (
        filterOwnedPracticesForPortfolio &&
        isPracticeOrgTypeCode(o.type) &&
        practicesInActivePortfolio.has(o.id)
      ) {
        return false
      }
      const sourceType = preset.direction === 'outgoing' ? currentOrg.type : o.type
      const targetType = preset.direction === 'outgoing' ? o.type : currentOrg.type
      return validatePairing(sourceType, preset.contextCode, targetType).ok
    })
  }, [
    orgDirectory,
    currentOrg.id,
    currentOrg.type,
    preset,
    filterOwnedPracticesForPortfolio,
    practicesInActivePortfolio,
  ])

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

  const selectedContextDef =
    preset != null ? RELATIONSHIP_CONTEXT_BY_CODE.get(preset.contextCode) : undefined
  const isStakeholder = preset != null && preset.contextCode === STAKEHOLDER_CODE

  const counterpartOrg = useMemo(() => {
    if (counterpartId == null) {
      return undefined
    }
    return pairingEligible.find((o) => o.id === counterpartId)
  }, [counterpartId, pairingEligible])

  const showHipaaBaCheckbox = !isStakeholder && counterpartOrg != null

  const needsNetworkWrapperWarning = useMemo(() => {
    if (preset == null) {
      return false
    }
    return (
      preset.contextCode === FRANCHISE_CONTEXT_CODE ||
      preset.contextCode === BUYING_GROUP_CONTEXT_CODE
    )
  }, [preset])

  const hipaaBaLabel = useMemo(() => {
    if (counterpartOrg == null || preset == null) {
      return ''
    }
    if (preset.direction === 'outgoing') {
      return `${currentOrg.name} has a HIPAA Business Associate Agreement (BAA) with ${counterpartOrg.name}.`
    }
    return `${counterpartOrg.name} has a HIPAA Business Associate Agreement (BAA) with ${currentOrg.name}.`
  }, [counterpartOrg, currentOrg.name, preset])

  useEffect(() => {
    if (!showHipaaBaCheckbox) {
      setIsHipaaBa(false)
    }
  }, [showHipaaBaCheckbox])

  const otherPartyRole = useMemo(() => {
    if (preset == null) {
      return ''
    }
    return relationshipOtherPartyRoleLabel(preset.contextCode, preset.direction === 'outgoing')
  }, [preset])

  const otherOrgFieldLabel =
    otherPartyRole.length > 0 ? `${otherPartyRole} organization` : 'Other organization'

  const [cycleError, setCycleError] = useState(false)
  const isHoldingPreset = preset?.contextCode === HOLDING_CONTEXT_CODE

  const allRelsForCycleQuery = useQuery({
    queryKey: ['org-relationships', 'holding-cycle-preview'],
    enabled: open && isHoldingPreset,
    queryFn: () => client.orgRelationships.list(),
  })

  const proposedHoldingEdge = useMemo(() => {
    if (preset == null || counterpartId == null || !isHoldingPreset) {
      return null
    }
    if (preset.direction === 'outgoing') {
      return { sourceOrgId: currentOrg.id, targetOrgId: counterpartId }
    }
    return { sourceOrgId: counterpartId, targetOrgId: currentOrg.id }
  }, [preset, counterpartId, currentOrg.id, isHoldingPreset])

  const clientSideCycle = useMemo(() => {
    if (proposedHoldingEdge == null) {
      return false
    }
    const holdingEdges = (allRelsForCycleQuery.data ?? [])
      .filter((r) => r.context === HOLDING_CONTEXT_CODE && r.deactivatedAt == null)
      .map((r) => ({ sourceOrgId: r.sourceOrgId, targetOrgId: r.targetOrgId }))
    return holdingCycleWouldExistWithEdges(
      holdingEdges,
      proposedHoldingEdge.sourceOrgId,
      proposedHoldingEdge.targetOrgId,
    )
  }, [allRelsForCycleQuery.data, proposedHoldingEdge])

  const cyclePreviewGraph = useMemo(() => {
    if (proposedHoldingEdge == null) {
      return null
    }
    const holdingRels = (allRelsForCycleQuery.data ?? []).filter(
      (r) => r.context === HOLDING_CONTEXT_CODE && r.deactivatedAt == null,
    )
    const orgIds = new Set<number>([
      proposedHoldingEdge.sourceOrgId,
      proposedHoldingEdge.targetOrgId,
    ])
    for (const r of holdingRels) {
      orgIds.add(r.sourceOrgId)
      orgIds.add(r.targetOrgId)
    }
    const orgs = orgDirectory.filter((o) => orgIds.has(o.id))
    return { orgs, relationships: holdingRels, highlightCycle: proposedHoldingEdge }
  }, [allRelsForCycleQuery.data, orgDirectory, proposedHoldingEdge])

  useEffect(() => {
    if (!open) {
      setCycleError(false)
    }
  }, [open])

  useEffect(() => {
    setCycleError(false)
  }, [counterpartId])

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
      await qc.invalidateQueries({ queryKey: ['orgNetwork'] })
      toast.success('Relationship created.')
      onOpenChange(false)
      setCounterpartId(null)
      setSearch('')
      setIsHipaaBa(false)
      setCycleError(false)
    },
    onError: (err: unknown) => {
      const status =
        err != null && typeof err === 'object' && 'status' in err
          ? (err as { status: number }).status
          : null
      const type =
        err != null && typeof err === 'object' && 'type' in err
          ? (err as { type: string }).type
          : null
      if (status === 409 && type === '/problems/holding-cycle') {
        setCycleError(true)
      } else {
        toast.error('Could not create relationship.')
      }
    },
  })

  const emptyListMessage =
    pairingEligible.length === 0
      ? filterOwnedPracticesForPortfolio &&
        orgDirectory.some((o) => {
          if (o.id === currentOrg.id || o.deactivatedAt != null) {
            return false
          }
          if (!isPracticeOrgTypeCode(o.type) || !practicesInActivePortfolio.has(o.id)) {
            return false
          }
          const sourceType = preset!.direction === 'outgoing' ? currentOrg.type : o.type
          const targetType = preset!.direction === 'outgoing' ? o.type : currentOrg.type
          return validatePairing(sourceType, preset!.contextCode, targetType).ok
        })
        ? 'Every eligible practice in the directory is already in an active portfolio. Remove or end the existing portfolio relationship before assigning a new one.'
        : otherPartyRole.length > 0
          ? `No organizations in the directory match this relationship. Add or activate the ${otherPartyRole} organization first.`
          : 'No organizations in the directory match this relationship. Add or activate the other organization first.'
      : 'No matches.'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{preset?.title ?? 'Add relationship'}</DialogTitle>
          <DialogDescription>
            Choose the counterpart organization and confirm the relationship details.
          </DialogDescription>
        </DialogHeader>
        {preset == null ? null : (
          <div className="flex flex-col gap-4 py-2">
            {selectedContextDef != null ? (
              <p className="text-muted-foreground text-xs leading-relaxed">
                {selectedContextDef.description}
              </p>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="related-org-search">{otherOrgFieldLabel}</Label>
              <Input
                id="related-org-search"
                placeholder="Search by name"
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
                          <span className="text-muted-foreground text-xs">
                            {ORG_TYPE_BY_CODE.get(o.type)?.name ?? 'Organization'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            {showHipaaBaCheckbox ? (
              <div className="space-y-2 rounded-md border px-3 py-2">
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="rel-ba"
                    checked={isHipaaBa}
                    onCheckedChange={(c) => setIsHipaaBa(c === true)}
                    className="mt-0.5"
                  />
                  <Label htmlFor="rel-ba" className="text-sm font-normal leading-snug">
                    {hipaaBaLabel}
                  </Label>
                </div>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  Enable only when a signed Business Associate Agreement covers PHI. Facilities and
                  many HR partners are usually non-BA. Stakeholder (investor) relationships cannot
                  be HIPAA BA.
                </p>
              </div>
            ) : null}
            {needsNetworkWrapperWarning ? (
              <Alert variant="warning">
                <AlertTitle>Network wrapper required</AlertTitle>
                <AlertDescription>
                  <p>
                    Franchise and Buying Group relationships always target a{' '}
                    <span className="font-medium">Network</span>, not a lone practice. Create (or
                    reuse) a Network whose portfolio includes the practices, then attach the
                    franchisor or buying group to that Network.
                  </p>
                  <Button type="button" variant="outline" size="sm" className="mt-2" asChild>
                    <Link to="/admin/orgs/new">Create wrapper Network</Link>
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            {clientSideCycle || cycleError ? (
              <p className="text-destructive bg-destructive/10 rounded-md px-3 py-2 text-sm">
                This holding relationship would create a cycle in the network hierarchy. A network
                cannot hold a network that already holds it, directly or indirectly. Choose a
                different organization or remove the conflicting relationship first.
              </p>
            ) : null}
            {clientSideCycle && cyclePreviewGraph != null ? (
              <OrgNetworkGraph
                compact
                showDepthControl={false}
                orgs={cyclePreviewGraph.orgs}
                relationships={cyclePreviewGraph.relationships}
                highlightCycle={cyclePreviewGraph.highlightCycle}
                contexts={['holding']}
              />
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={counterpartId == null || createMut.isPending || clientSideCycle}
                onClick={() => createMut.mutate()}
              >
                {createMut.isPending ? PENDING_ACTION.add : 'Add'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
