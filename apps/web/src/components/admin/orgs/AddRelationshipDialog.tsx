import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgResponse } from '@quiver/types'
import { RELATIONSHIP_CONTEXTS } from '@quiver/types'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

type AddRelationshipDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentOrg: OrgResponse
  orgDirectory: OrgResponse[]
}

export function AddRelationshipDialog({
  open,
  onOpenChange,
  currentOrg,
  orgDirectory,
}: AddRelationshipDialogProps) {
  const client = useApiClient()
  const qc = useQueryClient()
  const [context, setContext] = useState(String(RELATIONSHIP_CONTEXTS[0]!.code))
  const [direction, setDirection] = useState<'outgoing' | 'incoming'>('outgoing')
  const [counterpartId, setCounterpartId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [isHipaaBa, setIsHipaaBa] = useState(false)

  const filteredCounterparts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return orgDirectory
      .filter((o) => o.id !== currentOrg.id && o.deactivatedAt == null)
      .filter((o) => {
        if (q.length === 0) {
          return true
        }
        return o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q)
      })
      .slice(0, 50)
  }, [orgDirectory, currentOrg.id, search])

  const createMut = useMutation({
    mutationFn: () => {
      if (counterpartId == null) {
        throw new Error('counterpart')
      }
      const ctx = Number(context)
      if (direction === 'outgoing') {
        return client.orgRelationships.create({
          sourceOrgId: currentOrg.id,
          targetOrgId: counterpartId,
          context: ctx,
          isHipaaBa: isHipaaBa || undefined,
        })
      }
      return client.orgRelationships.create({
        sourceOrgId: counterpartId,
        targetOrgId: currentOrg.id,
        context: ctx,
        isHipaaBa: isHipaaBa || undefined,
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add relationship</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4 py-2">
          <div className="space-y-2">
            <Label>Direction</Label>
            <Select
              value={direction}
              onValueChange={(v) => setDirection(v as 'outgoing' | 'incoming')}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="outgoing">This organization is the source</SelectItem>
                <SelectItem value="incoming">This organization is the target</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Context</Label>
            <Select value={context} onValueChange={setContext}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RELATIONSHIP_CONTEXTS.map((c) => (
                  <SelectItem key={c.code} value={String(c.code)}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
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
                <p className="text-muted-foreground p-3 text-sm">No matches.</p>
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
              onCheckedChange={(c) => setIsHipaaBa(c === true)}
            />
            <Label htmlFor="rel-ba" className="text-sm font-normal">
              HIPAA business associate (source toward target)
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
      </DialogContent>
    </Dialog>
  )
}
