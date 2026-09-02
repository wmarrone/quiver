import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ACQUISITION_DEAL_STATUS_LABELS,
  ACQUISITION_INITIATION_TAGS,
  ACQUISITION_INITIATION_LABELS,
  type AcquisitionDealBoardCard,
  type AcquisitionInitiationTag,
} from '@quiver/types'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { useState } from 'react'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { useApiClient } from '@/providers/ApiClientProvider'

function statusClass(status: AcquisitionDealBoardCard['status']): string {
  if (status === 'active') return 'text-foreground'
  if (status === 'on_hold') return 'text-amber-700'
  if (status === 'passed_dead') return 'text-destructive'
  return 'text-muted-foreground'
}

function Card({ card }: { card: AcquisitionDealBoardCard }) {
  return (
    <Link
      to={`/acquisitions/${card.slug}`}
      className="bg-card hover:border-primary/40 block rounded-md border p-3 text-left shadow-sm"
    >
      <div className="font-medium">{card.codename}</div>
      <div className="text-muted-foreground text-sm">{card.dba ?? card.legalName}</div>
      <div className="text-muted-foreground mt-2 space-y-0.5 text-xs">
        <div>Owner: {card.ownerName ?? '—'}</div>
        <div>Locations: {card.locationCount}</div>
        <div className={statusClass(card.status)}>
          {ACQUISITION_DEAL_STATUS_LABELS[card.status]}
        </div>
        {card.stage === 'rofr_wait' ? <div>Blocking ROFRs: {card.blockingRofrCount}</div> : null}
      </div>
    </Link>
  )
}

export default function AcquisitionsBoardRoute() {
  const client = useApiClient()
  const qc = useQueryClient()
  const [codename, setCodename] = useState('')
  const [legalName, setLegalName] = useState('')
  const [initiationTag, setInitiationTag] = useState<AcquisitionInitiationTag>('they_initiated')
  const [ownerName, setOwnerName] = useState('')
  const [locationCount, setLocationCount] = useState('0')

  const board = useQuery({
    queryKey: ['acquisition-deals', 'board'],
    queryFn: () => client.acquisition.listBoard(),
  })

  const create = useMutation({
    mutationFn: () =>
      client.acquisition.createDeal({
        codename: codename.trim(),
        legalName: legalName.trim(),
        initiationTag,
        ownerName: ownerName.trim() || null,
        locationCount: Number.parseInt(locationCount, 10) || 0,
      }),
    onSuccess: () => {
      toast.success('Deal created')
      setCodename('')
      setLegalName('')
      setOwnerName('')
      setLocationCount('0')
      void qc.invalidateQueries({ queryKey: ['acquisition-deals'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-h1">Acquisitions</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Arrow corporate deals. One board, locked stages. Status can change without moving the
          card.
        </p>
      </div>

      <form
        className="bg-card grid max-w-3xl gap-3 rounded-lg border p-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate()
        }}
      >
        <h2 className="text-h3 md:col-span-2">Create deal</h2>
        <Field>
          <FieldLabel htmlFor="acq-codename">Codename</FieldLabel>
          <Input
            id="acq-codename"
            value={codename}
            onChange={(e) => setCodename(e.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="acq-legal">Legal name</FieldLabel>
          <Input
            id="acq-legal"
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="acq-init">Who started it</FieldLabel>
          <select
            id="acq-init"
            className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
            value={initiationTag}
            onChange={(e) => setInitiationTag(e.target.value as AcquisitionInitiationTag)}
          >
            {ACQUISITION_INITIATION_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                {ACQUISITION_INITIATION_LABELS[tag]}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor="acq-owner">Deal owner</FieldLabel>
          <Input id="acq-owner" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="acq-locs">Location count</FieldLabel>
          <Input
            id="acq-locs"
            type="number"
            min={0}
            value={locationCount}
            onChange={(e) => setLocationCount(e.target.value)}
          />
        </Field>
        <div className="flex items-end">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create deal'}
          </Button>
        </div>
      </form>

      {board.isLoading ? (
        <div className="text-muted-foreground flex items-center gap-2 text-sm">
          <Spinner className="size-4" />
          Loading board…
        </div>
      ) : null}
      {board.isError ? (
        <Alert variant="destructive">
          <AlertDescription>Unable to load the pipeline board.</AlertDescription>
        </Alert>
      ) : null}
      {board.data != null && board.data.columns.every((c) => c.cards.length === 0) ? (
        <p className="text-muted-foreground text-sm">No deals yet. Create the first one above.</p>
      ) : null}

      {board.data != null ? (
        <div className="grid gap-3 overflow-x-auto pb-4 md:grid-cols-7">
          {board.data.columns.map((col) => (
            <section key={col.stage} className="bg-muted/40 min-w-[12rem] rounded-lg p-2">
              <h2 className="px-1 py-2 text-sm font-semibold">{col.label}</h2>
              <div className="space-y-2">
                {col.cards.length === 0 ? (
                  <p className="text-muted-foreground px-1 text-xs">Empty</p>
                ) : (
                  col.cards.map((card) => <Card key={card.slug} card={card} />)
                )}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  )
}
