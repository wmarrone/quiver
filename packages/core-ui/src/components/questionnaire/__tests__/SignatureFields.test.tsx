import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { ATTESTATION_STATEMENT, type Question } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import { SignatureControl } from '../SignatureFields.js'

const question = {
  id: 'sign',
  type: 'signature',
  prompt: 'Sign the form',
  required: true,
  sectionId: 'main',
  order: 1,
  namePath: 'legal_name',
  documentKeys: ['treatment'],
} as Question

function Harness() {
  const [value, setValue] = useState<unknown>(undefined)
  return (
    <SignatureControl
      question={question}
      id="sign"
      value={value}
      onChange={setValue}
      answers={{ legal_name: 'Ada Lovelace' }}
      presentation={{
        title: 'Sign the form',
        summary: '',
        body: '',
        documents: [{ title: 'Treatment consent', summary: 'Short', body: 'Full text' }],
      }}
    />
  )
}

describe('signature control', () => {
  it('starts unchecked, shows the statement and document, prefills the name, and clears it for a proxy', () => {
    render(<Harness />)
    expect(
      screen.getByRole('checkbox', { name: /signing the documents listed here/i }),
    ).not.toBeChecked()
    expect(screen.getAllByText(ATTESTATION_STATEMENT).length).toBeGreaterThan(0)
    expect(screen.getByText('Treatment consent')).toBeInTheDocument()
    expect(screen.getByLabelText('Full name')).toHaveValue('Ada Lovelace')
    fireEvent.click(screen.getByRole('checkbox', { name: /signing for someone else/i }))
    expect(screen.getByLabelText('Full name')).toHaveValue('')
  })

  it('records a self signature with proxy null when the box is checked', () => {
    const onChange = vi.fn()
    render(
      <SignatureControl
        question={question}
        id="sign"
        value={undefined}
        onChange={onChange}
        answers={{ legal_name: 'Ada Lovelace' }}
      />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /signing the documents listed here/i }))
    expect(onChange).toHaveBeenCalledWith({
      typedName: 'Ada Lovelace',
      accepted: true,
      proxy: null,
    })
  })

  it('does not record a relationship or the patient name when proxy mode is turned on', () => {
    const onChange = vi.fn()
    render(
      <SignatureControl
        question={question}
        id="sign"
        value={undefined}
        onChange={onChange}
        answers={{ legal_name: 'Ada Lovelace' }}
      />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /signing for someone else/i }))
    expect(onChange).toHaveBeenCalledWith({
      typedName: '',
      accepted: false,
      proxy: { relationship: '', authority: null, authorityDescription: '' },
    })
    fireEvent.click(screen.getByRole('checkbox', { name: /signing the documents listed here/i }))
    expect(onChange).toHaveBeenLastCalledWith({
      typedName: '',
      accepted: true,
      proxy: { relationship: '', authority: null, authorityDescription: '' },
    })
  })
})
