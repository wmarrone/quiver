import { HipaaBaBadge } from '@/components/common/HipaaBaBadge'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

describe('HipaaBaBadge', () => {
  it('renders HIPAA BA label', () => {
    render(<HipaaBaBadge />)
    expect(screen.getByText('HIPAA BA')).toBeInTheDocument()
  })
})
