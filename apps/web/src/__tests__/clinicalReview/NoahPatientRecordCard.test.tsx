import { NoahPatientRecordCard } from '@/components/clinicalReview/NoahPatientRecordCard'
import type { NoahPatientRecordField } from '@quiver/types'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const RECORD: NoahPatientRecordField[] = [
  { field: 'PatientNo', label: 'Patient number', value: { kind: 'text', text: 'TEST-PN-1' } },
  { field: 'MiddleName', label: 'Middle name', value: { kind: 'text', text: 'Testmiddle' } },
  { field: 'Gender', label: 'Gender', value: { kind: 'enum', text: 'Female' } },
  { field: 'BirthDate', label: 'Date of birth', value: { kind: 'date', date: '1970-01-02' } },
  {
    field: 'Updated',
    label: 'Updated in Noah',
    value: { kind: 'datetime', at: '2024-05-06T07:08:09.000Z' },
  },
  { field: 'Active', label: 'Active in Noah', value: { kind: 'boolean', value: false } },
  {
    field: 'Comment',
    label: 'Comment',
    value: { kind: 'text', text: 'Test comment', shortened: true },
  },
  { field: 'Address3', label: 'Address line 3', value: { kind: 'not_recorded' } },
  {
    field: 'Other1',
    label: 'Other 1',
    value: { kind: 'not_displayed', reason: 'unsupported_shape' },
  },
  { field: 'Title', label: 'Title', value: { kind: 'not_displayed', reason: 'too_long' } },
  {
    field: 'WorkPhone',
    label: 'Work phone',
    value: { kind: 'not_displayed', reason: 'chart_not_kept' },
  },
  {
    field: 'PatientCategories',
    label: 'Patient categories',
    value: { kind: 'not_displayed', reason: 'not_received' },
  },
]

function valueFor(label: string): HTMLElement {
  const term = screen.getByText(label, { selector: 'dt' })
  return term.nextElementSibling as HTMLElement
}

describe('NoahPatientRecordCard', () => {
  it('renders every listed field with its label, in order', () => {
    render(<NoahPatientRecordCard record={RECORD} />)
    const terms = screen.getAllByRole('term').map((node) => node.textContent)
    expect(terms).toEqual(RECORD.map((entry) => entry.label))
  })

  it('renders each value kind as a clinician reads it', () => {
    render(<NoahPatientRecordCard record={RECORD} />)
    expect(valueFor('Middle name')).toHaveTextContent('Testmiddle')
    expect(valueFor('Gender')).toHaveTextContent('Female')
    // Date of birth is a calendar date: shown as stored, never shifted by the viewer's zone.
    const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeZone: 'UTC' })
    expect(valueFor('Date of birth').textContent).toBe(shortDate.format(Date.UTC(1970, 0, 2)))
    expect(valueFor('Date of birth').textContent).not.toBe(shortDate.format(Date.UTC(1970, 0, 1)))
    // Noah timestamps are instants, shown in the viewer's zone with date and time.
    const updated = new Date('2024-05-06T07:08:09.000Z')
    expect(valueFor('Updated in Noah').textContent).toBe(
      updated.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }),
    )
    expect(valueFor('Updated in Noah')).toHaveTextContent(
      String(updated.getMinutes()).padStart(2, '0'),
    )
    expect(valueFor('Active in Noah')).toHaveTextContent('No')
    expect(within(valueFor('Comment')).getByText('(shortened)')).toBeInTheDocument()
    expect(valueFor('Address line 3')).toHaveTextContent('Not recorded')
    expect(valueFor('Other 1')).toHaveTextContent(
      'Not displayed. The stored value is not in a form',
    )
    expect(valueFor('Title')).toHaveTextContent('Not displayed. The stored value is too long.')
    expect(valueFor('Work phone')).toHaveTextContent('The Noah chart was not kept on capture.')
    expect(valueFor('Patient categories')).toHaveTextContent(
      'Noah ES does not send this field with the patient.',
    )
  })

  it.each(['America/Los_Angeles', 'UTC', 'Pacific/Auckland'])(
    'formats Date of birth as the stored calendar day in viewer zone %s without zone drift',
    (viewerTimeZone) => {
      const originalToLocaleDateString = Date.prototype.toLocaleDateString
      const spy = vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (
        this: Date,
        locales,
        options,
      ) {
        return originalToLocaleDateString.call(this, locales, {
          ...options,
          timeZone: options?.timeZone ?? viewerTimeZone,
        })
      })
      try {
        render(<NoahPatientRecordCard record={RECORD} />)
        const shortDate = new Intl.DateTimeFormat(undefined, {
          dateStyle: 'short',
          timeZone: 'UTC',
        })
        expect(valueFor('Date of birth').textContent).toBe(shortDate.format(Date.UTC(1970, 0, 2)))
        expect(valueFor('Date of birth').textContent).not.toBe(
          shortDate.format(Date.UTC(1970, 0, 1)),
        )
        expect(valueFor('Date of birth').textContent).not.toBe(
          shortDate.format(Date.UTC(1970, 0, 3)),
        )
        expect(spy).toHaveBeenCalledWith(undefined, expect.objectContaining({ timeZone: 'UTC' }))
      } finally {
        spy.mockRestore()
      }
    },
  )

  it('shows nothing the server did not list', () => {
    render(<NoahPatientRecordCard record={RECORD} />)
    for (const absent of ['National identifier', 'Ssnumber', 'Photo', 'Creator', 'Patient id']) {
      expect(screen.queryByText(new RegExp(absent, 'i'))).not.toBeInTheDocument()
    }
  })

  it('has an empty state', () => {
    render(<NoahPatientRecordCard record={[]} />)
    expect(screen.getByText('No Noah patient fields to show.')).toBeInTheDocument()
  })
})
