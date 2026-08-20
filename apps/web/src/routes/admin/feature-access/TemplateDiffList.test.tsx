import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { FeatureTemplateDiffRow } from '@quiver/types'
import { TemplateApplyDialog, TemplateDiffList } from './TemplateDiffList'

const mixed: FeatureTemplateDiffRow[] = [
  { roleKey: 'org_admin', featureKey: 'vcp.calculator', current: false, next: true },
  { roleKey: 'org_admin', featureKey: 'bullseye.viewer', current: true, next: false },
]

describe('TemplateDiffList', () => {
  it('renders both turn-on and turn-off groups for a mixed fixture', () => {
    render(<TemplateDiffList changes={mixed} />)
    expect(screen.getByRole('heading', { name: 'Will turn on' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Will turn off' })).toBeInTheDocument()
    expect(screen.getByText('vcp.calculator · org_admin')).toBeInTheDocument()
    expect(screen.getByText('bullseye.viewer · org_admin')).toBeInTheDocument()
  })

  it('renders the already-matches empty state when changes is empty', () => {
    render(<TemplateDiffList changes={[]} />)
    expect(screen.getByText('This organization already matches the type template.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Will turn on' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Will turn off' })).not.toBeInTheDocument()
  })
})

describe('TemplateApplyDialog', () => {
  it('hides the apply button in inspect mode', () => {
    render(
      <TemplateApplyDialog
        open
        onOpenChange={() => undefined}
        mode="inspect"
        orgName="Acme"
        changes={mixed}
        loading={false}
        error={false}
        applying={false}
        onApply={() => undefined}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Apply template to this org' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Template diff' })).toBeInTheDocument()
  })

  it('shows the apply button in apply mode', () => {
    render(
      <TemplateApplyDialog
        open
        onOpenChange={() => undefined}
        mode="apply"
        orgName="Acme"
        changes={mixed}
        loading={false}
        error={false}
        applying={false}
        onApply={() => undefined}
      />,
    )
    expect(screen.getByRole('button', { name: 'Apply template to this org' })).toBeInTheDocument()
  })
})
