import { useState } from 'react'
import {
  ATTESTATION_STATEMENT,
  SIGNATURE_AUTHORITIES,
  SIGNATURE_RELATIONSHIPS,
  type Question,
} from '@quiver/types'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import type { QuestionControlProps } from './questionControls.js'

export type SignatureDocumentPresentation = {
  title: string
  summary: string
  body: string
}

type SignatureValue = {
  typedName?: string
  accepted?: boolean
  proxy?: {
    relationship: string
    authority: string | null
    authorityDescription: string
  } | null
}

const NO_AUTHORITY = 'none'

const RELATIONSHIP_LABELS: Record<(typeof SIGNATURE_RELATIONSHIPS)[number], string> = {
  parent_guardian: 'Parent or guardian',
  court_appointed_guardian: 'Court-appointed guardian',
  caregiver: 'Caregiver',
  spouse_partner: 'Spouse or partner',
  adult_child: 'Adult child',
  other: 'Other',
}

const AUTHORITY_LABELS: Record<(typeof SIGNATURE_AUTHORITIES)[number], string> = {
  parent_guardian_of_minor: 'Parent or guardian of a minor',
  court_appointed_guardian: 'Court-appointed guardian',
  healthcare_poa: 'Healthcare power of attorney',
  other_legal_representative: 'Other legal representative',
}

function relationshipLabel(value: string): string {
  return RELATIONSHIP_LABELS[value as keyof typeof RELATIONSHIP_LABELS] ?? value
}

function authorityLabel(value: string): string {
  if (value === NO_AUTHORITY) return 'No legal authority selected'
  return AUTHORITY_LABELS[value as keyof typeof AUTHORITY_LABELS] ?? value
}

export function SignatureControl({
  question,
  value,
  onChange,
  id,
  readOnly,
  answers,
  labelId,
  presentation,
}: QuestionControlProps) {
  const signature = question as Extract<Question, { type: 'signature' }>
  const current = (value ?? {}) as SignatureValue
  const [proxyOn, setProxyOn] = useState(current.proxy != null)
  const prefillValue = answers?.[signature.namePath]
  const prefill = typeof prefillValue === 'string' ? prefillValue : ''
  const shownName = current.typedName ?? (proxyOn ? '' : prefill)
  const documents = presentation?.documents ?? []
  const titles = documents
    .map((doc) => doc.title)
    .filter((title) => title.length > 0)
    .join(', ')

  function emit(patch: {
    typedName?: string
    accepted?: boolean
    proxy?: SignatureValue['proxy']
  }) {
    const proxy =
      patch.proxy !== undefined
        ? patch.proxy
        : proxyOn
          ? (current.proxy ?? { relationship: '', authority: null, authorityDescription: '' })
          : null
    onChange({
      typedName: patch.typedName ?? shownName,
      accepted: patch.accepted ?? current.accepted === true,
      proxy,
    })
  }

  return (
    <fieldset className="flex flex-col gap-3" aria-labelledby={labelId}>
      {documents.map((doc) => (
        <div key={doc.title} className="flex flex-col gap-3">
          <p className="text-sm font-medium">{doc.title}</p>
          {doc.summary.length > 0 ? <p>{doc.summary}</p> : null}
          {doc.body.length > 0 ? (
            <details>
              <summary>Read the full text</summary>
              <p className="whitespace-pre-wrap">{doc.body}</p>
            </details>
          ) : null}
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-proxy`}
          checked={proxyOn}
          disabled={readOnly}
          onCheckedChange={(checked) => {
            const on = checked === true
            setProxyOn(on)
            emit({
              typedName: on ? '' : prefill,
              proxy: on ? { relationship: '', authority: null, authorityDescription: '' } : null,
            })
          }}
        />
        <Label htmlFor={`${id}-proxy`}>I am signing for someone else</Label>
      </div>
      {proxyOn ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-relationship`}>Relationship</Label>
            <Select
              value={current.proxy?.relationship || undefined}
              disabled={readOnly}
              onValueChange={(relationship) =>
                emit({
                  proxy: {
                    relationship,
                    authority: current.proxy?.authority ?? null,
                    authorityDescription: current.proxy?.authorityDescription ?? '',
                  },
                })
              }
            >
              <SelectTrigger id={`${id}-relationship`} className="w-full">
                <SelectValue placeholder="Select relationship">
                  {current.proxy?.relationship
                    ? relationshipLabel(current.proxy.relationship)
                    : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SIGNATURE_RELATIONSHIPS.map((relationship) => (
                  <SelectItem key={relationship} value={relationship}>
                    {RELATIONSHIP_LABELS[relationship]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-authority`}>Legal authority</Label>
            <Select
              value={current.proxy?.authority ?? NO_AUTHORITY}
              disabled={readOnly}
              onValueChange={(authority) =>
                emit({
                  proxy: {
                    relationship: current.proxy?.relationship ?? '',
                    authority: authority === NO_AUTHORITY ? null : authority,
                    authorityDescription: current.proxy?.authorityDescription ?? '',
                  },
                })
              }
            >
              <SelectTrigger id={`${id}-authority`} className="w-full">
                <SelectValue>
                  {authorityLabel(current.proxy?.authority ?? NO_AUTHORITY)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_AUTHORITY}>No legal authority selected</SelectItem>
                {SIGNATURE_AUTHORITIES.map((authority) => (
                  <SelectItem key={authority} value={authority}>
                    {AUTHORITY_LABELS[authority]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-authority-text`}>Description of authority</Label>
            <Textarea
              id={`${id}-authority-text`}
              disabled={readOnly}
              value={current.proxy?.authorityDescription ?? ''}
              onChange={(event) =>
                emit({
                  proxy: {
                    relationship: current.proxy?.relationship ?? '',
                    authority: current.proxy?.authority ?? null,
                    authorityDescription: event.target.value,
                  },
                })
              }
            />
          </div>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-name`}>Full name</Label>
        <Input
          id={`${id}-name`}
          disabled={readOnly}
          value={shownName}
          onChange={(event) => emit({ typedName: event.target.value })}
        />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-accept`}
          checked={current.accepted === true}
          disabled={readOnly}
          onCheckedChange={(checked) =>
            emit({
              typedName: proxyOn
                ? (current.typedName ?? '')
                : current.typedName != null && current.typedName.length > 0
                  ? current.typedName
                  : prefill,
              accepted: checked === true,
            })
          }
        />
        <Label htmlFor={`${id}-accept`}>
          {titles.length > 0 ? <span>{titles}. </span> : null}
          {ATTESTATION_STATEMENT}
        </Label>
      </div>
    </fieldset>
  )
}
