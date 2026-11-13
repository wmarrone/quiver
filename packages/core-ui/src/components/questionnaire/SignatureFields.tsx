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

export function SignatureControl({
  question,
  value,
  onChange,
  id,
  readOnly,
  answers,
  presentation,
}: QuestionControlProps) {
  const signature = question as Extract<Question, { type: 'signature' }>
  const current = (value ?? {}) as SignatureValue
  const [proxyOn, setProxyOn] = useState(current.proxy != null)
  const prefillValue = answers?.[signature.namePath]
  const prefill = typeof prefillValue === 'string' ? prefillValue : ''
  const shownName = current.typedName ?? (proxyOn ? '' : prefill)
  const documents = (presentation as { documents?: SignatureDocumentPresentation[] } | undefined)
    ?.documents
  const titles = (documents ?? []).map((doc) => doc.title).join(', ')
  function update(next: SignatureValue) {
    onChange(next)
  }
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">{signature.prompt}</legend>
      {(documents ?? []).map((doc) => (
        <div key={doc.title}>
          <p className="font-medium">{doc.title}</p>
          {doc.summary.length > 0 ? <p>{doc.summary}</p> : null}
          {doc.body.length > 0 ? (
            <details>
              <summary>Read the full text</summary>
              <p className="whitespace-pre-wrap">{doc.body}</p>
            </details>
          ) : null}
        </div>
      ))}
      <p>{ATTESTATION_STATEMENT}</p>
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-proxy`}
          checked={proxyOn}
          disabled={readOnly}
          onCheckedChange={(checked) => {
            const on = checked === true
            setProxyOn(on)
            update({
              ...current,
              typedName: on ? '' : prefill,
              proxy: on
                ? { relationship: 'parent_guardian', authority: null, authorityDescription: '' }
                : null,
            })
          }}
        />
        <Label htmlFor={`${id}-proxy`}>I am signing for someone else</Label>
      </div>
      {proxyOn ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-relationship`}>Relationship</Label>
          <select
            id={`${id}-relationship`}
            disabled={readOnly}
            value={current.proxy?.relationship ?? 'parent_guardian'}
            onChange={(event) =>
              update({
                ...current,
                proxy: {
                  relationship: event.target.value,
                  authority: current.proxy?.authority ?? null,
                  authorityDescription: current.proxy?.authorityDescription ?? '',
                },
              })
            }
          >
            {SIGNATURE_RELATIONSHIPS.map((relationship) => (
              <option key={relationship} value={relationship}>
                {RELATIONSHIP_LABELS[relationship]}
              </option>
            ))}
          </select>
          <Label htmlFor={`${id}-authority`}>Legal authority</Label>
          <select
            id={`${id}-authority`}
            disabled={readOnly}
            value={current.proxy?.authority ?? ''}
            onChange={(event) =>
              update({
                ...current,
                proxy: {
                  relationship: current.proxy?.relationship ?? 'parent_guardian',
                  authority: event.target.value === '' ? null : event.target.value,
                  authorityDescription: current.proxy?.authorityDescription ?? '',
                },
              })
            }
          >
            <option value="">No legal authority selected</option>
            {SIGNATURE_AUTHORITIES.map((authority) => (
              <option key={authority} value={authority}>
                {AUTHORITY_LABELS[authority]}
              </option>
            ))}
          </select>
          <Label htmlFor={`${id}-authority-text`}>Description of authority</Label>
          <Input
            id={`${id}-authority-text`}
            disabled={readOnly}
            value={current.proxy?.authorityDescription ?? ''}
            onChange={(event) =>
              update({
                ...current,
                proxy: {
                  relationship: current.proxy?.relationship ?? 'parent_guardian',
                  authority: current.proxy?.authority ?? null,
                  authorityDescription: event.target.value,
                },
              })
            }
          />
        </div>
      ) : null}
      <Label htmlFor={`${id}-name`}>Full name</Label>
      <Input
        id={`${id}-name`}
        disabled={readOnly}
        value={shownName}
        onChange={(event) => update({ ...current, typedName: event.target.value })}
      />
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-accept`}
          checked={current.accepted === true}
          disabled={readOnly}
          onCheckedChange={(checked) =>
            update({
              ...current,
              typedName:
                current.typedName != null && current.typedName.length > 0
                  ? current.typedName
                  : prefill,
              accepted: checked === true,
            })
          }
        />
        <Label htmlFor={`${id}-accept`}>
          <span className="sr-only">{titles}. </span>
          {ATTESTATION_STATEMENT}
        </Label>
      </div>
    </fieldset>
  )
}
