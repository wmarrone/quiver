import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ACQUISITION_DEAL_STAGE_LABELS,
  ACQUISITION_DEAL_STATUS_LABELS,
  ACQUISITION_INITIATION_LABELS,
  ACQUISITION_NDA_COVERAGE_LABELS,
  ACQUISITION_ROFR_CHILD_STATUS_LABELS,
  ACQUISITION_ROFR_CHILD_STATUSES,
  ACQUISITION_ROFR_DISPOSITION_LABELS,
  ACQUISITION_ROFR_TRIGGER_LABELS,
  ACQUISITION_ROFR_TRIGGERS,
  ACQUISITION_DD_STEP_STATUS_LABELS,
  type AcquisitionDdStepStatus,
  type AcquisitionRofrChildStatus,
  type AcquisitionRofrTrigger,
} from '@quiver/types'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useState } from 'react'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { useApiClient } from '@/providers/ApiClientProvider'

function confirm(message: string): boolean {
  return window.confirm(message)
}

export default function AcquisitionDealOverviewRoute() {
  const { slug = '' } = useParams()
  const client = useApiClient()
  const qc = useQueryClient()
  const [passReason, setPassReason] = useState('')
  const [revisit, setRevisit] = useState(false)
  const [holder, setHolder] = useState('')
  const [trigger, setTrigger] = useState<AcquisitionRofrTrigger>('supply')
  const [inviteUrl, setInviteUrl] = useState<string | null>(null)

  const q = useQuery({
    queryKey: ['acquisition-deals', slug],
    queryFn: () => client.acquisition.getDeal(slug),
    enabled: slug.length > 0,
  })

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['acquisition-deals'] })
  }

  const advance = useMutation({
    mutationFn: () => client.acquisition.advance(slug),
    onSuccess: () => {
      toast.success('Stage updated')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const moveBack = useMutation({
    mutationFn: () => client.acquisition.moveBack(slug),
    onSuccess: () => {
      toast.success('Moved back')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const setStatus = useMutation({
    mutationFn: (body: {
      status: 'active' | 'on_hold' | 'passed_dead' | 'closed'
      reason?: string | null
      revisit?: boolean
    }) => client.acquisition.setStatus(slug, body),
    onSuccess: () => {
      toast.success('Status updated')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const setDispositionNone = useMutation({
    mutationFn: () => client.acquisition.patchDeal(slug, { rofrDisposition: 'none' }),
    onSuccess: () => {
      toast.success('No ROFRs on this deal')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const setNdaRequesting = useMutation({
    mutationFn: (ndaRequesting: boolean) => client.acquisition.patchDeal(slug, { ndaRequesting }),
    onSuccess: () => {
      toast.success('NDA request updated')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const setClosed = useMutation({
    mutationFn: () => client.acquisition.setStatus(slug, { status: 'closed' }),
    onSuccess: () => {
      toast.success('Marked Closed')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const setLoi = useMutation({
    mutationFn: () =>
      client.acquisition.patchDeal(slug, {
        loiSigned: 'yes',
        loiSignedOn: new Date().toISOString().slice(0, 10),
      }),
    onSuccess: () => {
      toast.success('LOI marked signed')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const addRofr = useMutation({
    mutationFn: () => client.acquisition.addRofr(slug, { holder: holder.trim(), trigger }),
    onSuccess: () => {
      toast.success('ROFR added')
      setHolder('')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const patchRofr = useMutation({
    mutationFn: (args: {
      rofrSlug: string
      status: AcquisitionRofrChildStatus
      noticeOn?: string
    }) =>
      client.acquisition.patchRofr(slug, args.rofrSlug, {
        status: args.status,
        ...(args.noticeOn != null ? { noticeOn: args.noticeOn } : {}),
      }),
    onSuccess: () => {
      toast.success('ROFR updated')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const patchDd = useMutation({
    mutationFn: (args: { stepSlug: string; status: AcquisitionDdStepStatus }) =>
      client.acquisition.patchDdStep(slug, args.stepSlug, { status: args.status }),
    onSuccess: () => {
      toast.success('DD step updated')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const invite = useMutation({
    mutationFn: () => client.acquisition.inviteApex(slug),
    onSuccess: (res) => {
      setInviteUrl(res.inviteUrl)
      toast.success('Apex invite created')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })
  const revoke = useMutation({
    mutationFn: () => client.acquisition.revokeApex(slug),
    onSuccess: () => {
      setInviteUrl(null)
      toast.success('Apex invite revoked')
      invalidate()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (q.isLoading) {
    return (
      <div className="text-muted-foreground flex items-center gap-2 p-8 text-sm">
        <Spinner className="size-4" />
        Loading deal…
      </div>
    )
  }
  if (q.isError || q.data == null) {
    return (
      <div className="p-8">
        <Alert variant="destructive">
          <AlertDescription>Deal not found.</AlertDescription>
        </Alert>
        <Button asChild variant="ghost" className="mt-4">
          <Link to="/acquisitions">Back to board</Link>
        </Button>
      </div>
    )
  }

  const deal = q.data

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/acquisitions">← Board</Link>
        </Button>
        <h1 className="text-h1 mt-2">{deal.codename}</h1>
        <p className="text-muted-foreground text-sm">
          {deal.legalName}
          {deal.dba != null ? ` · ${deal.dba}` : ''}
        </p>
      </div>

      <section className="grid gap-3 rounded-lg border p-4 md:grid-cols-2">
        <h2 className="text-h3 md:col-span-2">Overview</h2>
        <div>Stage: {ACQUISITION_DEAL_STAGE_LABELS[deal.stage]}</div>
        <div>Status: {ACQUISITION_DEAL_STATUS_LABELS[deal.status]}</div>
        <div>Owner: {deal.ownerName ?? '—'}</div>
        <div>Locations: {deal.locationCount}</div>
        <div>States: {deal.states.length > 0 ? deal.states.join(', ') : '—'}</div>
        <div>{ACQUISITION_INITIATION_LABELS[deal.initiationTag]}</div>
        <div>Source: {deal.sourceChannel ?? '—'}</div>
        <div>Sourced by: {deal.sourcedBy ?? '—'}</div>
        <div>Sourced on: {deal.sourcedOn ?? '—'}</div>
        <div>Ownership: {deal.ownershipType ?? '—'}</div>
        <div>
          Broker: {deal.brokerName ?? '—'}
          {deal.brokerCompany != null ? ` · ${deal.brokerCompany}` : ''}
        </div>
        <div>
          Primary contact: {deal.primarySellerContactName ?? '—'}
          {deal.primarySellerContactRole != null ? ` · ${deal.primarySellerContactRole}` : ''}
          {deal.primarySellerContactEmail != null ? ` · ${deal.primarySellerContactEmail}` : ''}
        </div>
        <div className="md:col-span-2">Notes: {deal.notes ?? '—'}</div>
        <div>Apex invited: {deal.apexInvited ? 'Yes' : 'No'}</div>
        {deal.passedDeadReason != null ? (
          <div>Passed-Dead reason: {deal.passedDeadReason}</div>
        ) : null}
        {deal.revisit ? <div>Revisit: Yes</div> : null}
        {deal.stageChangedAt != null ? (
          <div className="text-muted-foreground text-sm md:col-span-2">
            Last stage change {deal.stageChangedAt}
            {deal.stageChangedByName != null ? ` by ${deal.stageChangedByName}` : ''}
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-h3">Advance / hold</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              if (confirm(`Advance this deal from ${ACQUISITION_DEAL_STAGE_LABELS[deal.stage]}?`)) {
                advance.mutate()
              }
            }}
          >
            Advance
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              if (
                confirm(`Move this deal back from ${ACQUISITION_DEAL_STAGE_LABELS[deal.stage]}?`)
              ) {
                moveBack.mutate()
              }
            }}
          >
            Move back
          </Button>
          <Button variant="outline" onClick={() => setStatus.mutate({ status: 'on_hold' })}>
            On Hold
          </Button>
          <Button variant="outline" onClick={() => setStatus.mutate({ status: 'active' })}>
            Reopen (Active)
          </Button>
          <Button variant="outline" onClick={() => setClosed.mutate()}>
            Mark Closed
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">
          Status Closed is staff-set at any stage. Entering the Close column does not flip it.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Field>
            <FieldLabel htmlFor="pass-reason">Pass / dead reason</FieldLabel>
            <Input
              id="pass-reason"
              value={passReason}
              onChange={(e) => setPassReason(e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={revisit}
              onChange={(e) => setRevisit(e.target.checked)}
            />
            Revisit
          </label>
          <Button
            variant="destructive"
            onClick={() => setStatus.mutate({ status: 'passed_dead', reason: passReason, revisit })}
          >
            Pass / Dead
          </Button>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-h3">NDA</h2>
        <p>
          Coverage: {ACQUISITION_NDA_COVERAGE_LABELS[deal.ndaCoverage]} · signed{' '}
          {deal.ndaSigned === 'yes' ? 'Yes' : 'No'}
          {deal.ndaSignedOn != null ? ` · ${deal.ndaSignedOn}` : ''}
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={deal.ndaRequesting}
            onChange={(e) => setNdaRequesting.mutate(e.target.checked)}
          />
          Requesting NDA
        </label>
        <p className="text-muted-foreground text-sm">
          Seller Confidentiality shows only while asking or waiting: Deal or Broker umbrella
          coverage that is not signed, or coverage None with this mark on.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-h3">LOI gate</h2>
        <p>
          LOI signed: {deal.loiSigned === 'yes' ? 'Yes' : 'No'}
          {deal.loiSignedOn != null ? ` · ${deal.loiSignedOn}` : ''}
        </p>
        {deal.loiSigned !== 'yes' ? (
          <Button onClick={() => setLoi.mutate()}>Mark LOI signed</Button>
        ) : null}
        <p className="text-muted-foreground text-sm">
          This is a gate, not a board column. Staff cannot leave Qualified / pre-LOI until LOI
          signed is Yes.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-h3">ROFR</h2>
        <p>Disposition: {ACQUISITION_ROFR_DISPOSITION_LABELS[deal.rofrDisposition]}</p>
        <Button
          variant="outline"
          onClick={() => setDispositionNone.mutate()}
          disabled={deal.rofrs.length > 0}
        >
          No ROFRs on this deal
        </Button>
        <p className="text-muted-foreground text-sm">
          An empty list is not none. Unknown with zero rows still goes to ROFR wait after the LOI
          gate.
        </p>
        <div className="space-y-2">
          {deal.rofrs.map((row) => (
            <div key={row.slug} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
              <div className="min-w-[10rem] font-medium">{row.holder}</div>
              <div className="text-sm">{ACQUISITION_ROFR_TRIGGER_LABELS[row.trigger]}</div>
              <div className="text-sm">{ACQUISITION_ROFR_CHILD_STATUS_LABELS[row.status]}</div>
              {row.blocking ? <div className="text-destructive text-xs">Blocking</div> : null}
              <select
                className="border-input bg-background h-8 rounded-md border px-2 text-sm"
                value={row.status}
                onChange={(e) => {
                  const status = e.target.value as AcquisitionRofrChildStatus
                  const noticeOn =
                    status === 'notice_due'
                      ? (row.noticeOn ?? new Date().toISOString().slice(0, 10))
                      : undefined
                  patchRofr.mutate({ rofrSlug: row.slug, status, noticeOn })
                }}
              >
                {ACQUISITION_ROFR_CHILD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {ACQUISITION_ROFR_CHILD_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field>
            <FieldLabel htmlFor="rofr-holder">Holder</FieldLabel>
            <Input id="rofr-holder" value={holder} onChange={(e) => setHolder(e.target.value)} />
          </Field>
          <select
            className="border-input bg-background h-9 rounded-md border px-2 text-sm"
            value={trigger}
            onChange={(e) => setTrigger(e.target.value as AcquisitionRofrTrigger)}
          >
            {ACQUISITION_ROFR_TRIGGERS.map((t) => (
              <option key={t} value={t}>
                {ACQUISITION_ROFR_TRIGGER_LABELS[t]}
              </option>
            ))}
          </select>
          <Button onClick={() => addRofr.mutate()} disabled={holder.trim().length === 0}>
            Add ROFR
          </Button>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-h3">Due diligence steps</h2>
        {deal.ddSteps.map((step) => (
          <div key={step.slug} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
            <div className="min-w-[14rem] font-medium">{step.title}</div>
            <div className="text-muted-foreground text-sm">
              {step.posture === 'run_now' ? 'Run now' : 'Queue'}
            </div>
            <div className="text-sm">{ACQUISITION_DD_STEP_STATUS_LABELS[step.status]}</div>
            <select
              className="border-input bg-background h-8 rounded-md border px-2 text-sm"
              value={step.status}
              onChange={(e) =>
                patchDd.mutate({
                  stepSlug: step.slug,
                  status: e.target.value as AcquisitionDdStepStatus,
                })
              }
            >
              {(['not_started', 'in_progress', 'queued', 'done'] as const).map((s) => (
                <option key={s} value={s}>
                  {ACQUISITION_DD_STEP_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        ))}
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-h3">Apex invite</h2>
        <p>Optional. A deal can close without inviting the seller. Copy the URL — no email.</p>
        {deal.stage === 'market_participant' || deal.stage === 'screened' ? (
          <p className="text-muted-foreground text-sm">
            Invite from Lead / Target onward. Market Participant and Screened refuse.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => invite.mutate()}
            disabled={deal.stage === 'market_participant' || deal.stage === 'screened'}
          >
            {deal.apexInvited ? 'Rotate invite' : 'Invite Apex'}
          </Button>
          {deal.apexInvited ? (
            <Button variant="outline" onClick={() => revoke.mutate()}>
              Revoke
            </Button>
          ) : null}
        </div>
        {inviteUrl != null ? (
          <p className="break-all text-sm">Seller link (shown once): {inviteUrl}</p>
        ) : null}
      </section>
    </div>
  )
}
