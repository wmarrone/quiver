'use client'

import * as React from 'react'

import { cn } from '@quiver/core-ui/lib/utils'

type ActionTabsContextValue = {
  value: string
  onValueChange: (value: string) => void
}

const ActionTabsContext = React.createContext<ActionTabsContextValue | null>(null)

function useActionTabs() {
  const ctx = React.useContext(ActionTabsContext)
  if (ctx == null) {
    throw new Error('ActionTabs components must be used within <ActionTabs>')
  }
  return ctx
}

/**
 * Line-style tab strip for cases where Radix `Tabs` cannot work — nested
 * interactive children (close/remove), trailing non-tab controls (add), or
 * dynamic per-tab chrome. Prefer `Tabs` for standard panel switching.
 */
function ActionTabs({
  value,
  onValueChange,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'defaultValue'> & {
  value: string
  onValueChange: (value: string) => void
}) {
  return (
    <ActionTabsContext.Provider value={{ value, onValueChange }}>
      <div data-slot="action-tabs" className={cn(className)} {...props}>
        {children}
      </div>
    </ActionTabsContext.Provider>
  )
}

function ActionTabsList({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="action-tabs-list"
      role="tablist"
      className={cn('border-border flex flex-wrap items-end gap-1 border-b', className)}
      {...props}
    />
  )
}

function ActionTab({
  value,
  className,
  children,
  onClick,
  ...props
}: Omit<React.ComponentProps<'button'>, 'value'> & {
  value: string
}) {
  const { value: selected, onValueChange } = useActionTabs()
  const active = selected === value

  return (
    <button
      type="button"
      role="tab"
      data-slot="action-tab"
      data-state={active ? 'active' : 'inactive'}
      aria-selected={active}
      className={cn(
        '-mb-px inline-flex items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm font-semibold transition-colors',
        'focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-2',
        active
          ? 'border-b-primary text-foreground'
          : 'text-muted-foreground hover:border-border hover:text-foreground',
        className,
      )}
      {...props}
      onClick={(e) => {
        onClick?.(e)
        if (!e.defaultPrevented) onValueChange(value)
      }}
    >
      {children}
    </button>
  )
}

function ActionTabIndicator({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="action-tab-indicator"
      aria-hidden="true"
      className={cn('size-2.5 shrink-0 rounded-full', className)}
      {...props}
    />
  )
}

/**
 * Nested control inside an ActionTab (e.g. remove). Stops propagation so the
 * parent tab is not selected. Use a real button — do not wrap as a span.
 */
function ActionTabAction({
  className,
  onClick,
  onKeyDown,
  ...props
}: React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      data-slot="action-tab-action"
      className={cn(
        'hover:bg-muted -mr-1 rounded p-0.5 opacity-55 hover:opacity-100',
        'focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-2',
        className,
      )}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.(e)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation()
        }
        onKeyDown?.(e)
      }}
      {...props}
    />
  )
}

function ActionTabsTrailing({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="action-tabs-trailing"
      className={cn('mb-1.5 ml-2 inline-flex items-center gap-2', className)}
      {...props}
    />
  )
}

export {
  ActionTabs,
  ActionTabsList,
  ActionTab,
  ActionTabIndicator,
  ActionTabAction,
  ActionTabsTrailing,
}
