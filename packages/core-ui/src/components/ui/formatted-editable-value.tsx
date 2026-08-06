import * as React from 'react'

import { Input } from '@quiver/core-ui/components/ui/input'
import { cn } from '@quiver/core-ui/lib/utils'
import { defaultFormatEditValue, defaultParseEditValue } from './formatted-editable-value-utils'

export type FormattedEditableValueProps = {
  value: number | null
  onValueChange: (value: number | null) => void
  /** Formatted label shown when not editing. */
  formatDisplay: (value: number | null) => string
  /** Raw string placed in the input when editing starts. */
  formatEdit?: (value: number | null) => string
  /** Parses the input string on commit (blur / Enter). */
  parseEdit?: (raw: string) => number | null
  /** Shown when `value` is null in display mode. */
  emptyDisplay?: string
  className?: string
  displayClassName?: string
  inputClassName?: string
  inputType?: React.HTMLInputTypeAttribute
  'aria-label'?: string
  disabled?: boolean
}

export function FormattedEditableValue({
  value,
  onValueChange,
  formatDisplay,
  formatEdit = defaultFormatEditValue,
  parseEdit = defaultParseEditValue,
  emptyDisplay = '—',
  className,
  displayClassName,
  inputClassName,
  inputType = 'number',
  'aria-label': ariaLabel,
  disabled = false,
}: FormattedEditableValueProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState('')

  const startEditing = React.useCallback(() => {
    if (disabled) return
    setDraft(formatEdit(value))
    setEditing(true)
  }, [disabled, formatEdit, value])

  React.useEffect(() => {
    if (!editing) return
    const input = inputRef.current
    if (input == null) return
    input.focus()
    input.select()
  }, [editing])

  const commit = React.useCallback(() => {
    onValueChange(parseEdit(draft))
    setEditing(false)
  }, [draft, onValueChange, parseEdit])

  const cancel = React.useCallback(() => {
    setEditing(false)
  }, [])

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
      inputRef.current?.blur()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      cancel()
    }
  }

  if (editing) {
    return (
      <Input
        ref={inputRef}
        type={inputType}
        className={cn('text-center tabular-nums', inputClassName, className)}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={onInputKeyDown}
        aria-label={ariaLabel}
        disabled={disabled}
      />
    )
  }

  const displayText = value === null ? emptyDisplay : formatDisplay(value)

  return (
    <button
      type="button"
      className={cn(
        'inline-flex min-h-8 min-w-0 items-center justify-center rounded-lg px-2.5 py-1 text-sm font-semibold tabular-nums transition-colors',
        'hover:bg-muted/60 focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-0',
        disabled && 'pointer-events-none opacity-50',
        displayClassName,
        className,
      )}
      onClick={startEditing}
      aria-label={ariaLabel}
      disabled={disabled}
    >
      {displayText}
    </button>
  )
}
