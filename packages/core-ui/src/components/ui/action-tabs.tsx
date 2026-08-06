'use client'

import * as React from 'react'

import { cn } from '@quiver/core-ui/lib/utils'

type ActionTabsContextValue = {
  value: string
  onValueChange: (value: string) => void
  baseId: string
}

const ActionTabsContext = React.createContext<ActionTabsContextValue | null>(null)

function useActionTabs() {
  const ctx = React.useContext(ActionTabsContext)
  if (ctx == null) {
    throw new Error('ActionTabs components must be used within <ActionTabs>')
  }
  return ctx
}

function tabId(baseId: string, value: string) {
  return `${baseId}-tab-${value}`
}

function panelId(baseId: string, value: string) {
  return `${baseId}-panel-${value}`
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
  id,
  ...props
}: Omit<React.ComponentProps<'div'>, 'defaultValue'> & {
  value: string
  onValueChange: (value: string) => void
}) {
  const reactId = React.useId()
  const baseId = id ?? reactId.replace(/:/g, '')

  return (
    <ActionTabsContext.Provider value={{ value, onValueChange, baseId }}>
      <div data-slot="action-tabs" id={id} className={cn(className)} {...props}>
        {children}
      </div>
    </ActionTabsContext.Provider>
  )
}

function ActionTabsList({ className, onKeyDown, ...props }: React.ComponentProps<'div'>) {
  const { value: selected, onValueChange } = useActionTabs()

  return (
    <div
      data-slot="action-tabs-list"
      role="tablist"
      className={cn('border-border flex flex-wrap items-end gap-1 border-b', className)}
      {...props}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.defaultPrevented) return
        if (
          e.key !== 'ArrowLeft' &&
          e.key !== 'ArrowRight' &&
          e.key !== 'Home' &&
          e.key !== 'End'
        ) {
          return
        }

        const tabs = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])'),
        )
        if (tabs.length === 0) return

        const currentIndex = tabs.findIndex((t) => t === document.activeElement)
        let nextIndex = currentIndex
        if (e.key === 'ArrowRight')
          nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % tabs.length
        if (e.key === 'ArrowLeft') {
          nextIndex =
            currentIndex < 0 ? tabs.length - 1 : (currentIndex - 1 + tabs.length) % tabs.length
        }
        if (e.key === 'Home') nextIndex = 0
        if (e.key === 'End') nextIndex = tabs.length - 1

        e.preventDefault()
        const next = tabs[nextIndex]
        next?.focus()
        const nextValue = next?.dataset.value
        if (nextValue != null && nextValue !== selected) {
          onValueChange(nextValue)
        }
      }}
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
  const { value: selected, onValueChange, baseId } = useActionTabs()
  const active = selected === value

  return (
    <button
      type="button"
      role="tab"
      data-slot="action-tab"
      data-state={active ? 'active' : 'inactive'}
      data-value={value}
      id={tabId(baseId, value)}
      aria-controls={panelId(baseId, value)}
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      className={cn(
        '-mb-px inline-flex items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm font-semibold transition-colors',
        'focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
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
        'hover:bg-muted -mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded opacity-55 hover:opacity-100',
        'focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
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

/** Optional panel associated with an ActionTab via `aria-controls` / id wiring. */
function ActionTabPanel({
  value,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'id'> & {
  value: string
}) {
  const { value: selected, baseId } = useActionTabs()
  const active = selected === value

  return (
    <div
      data-slot="action-tab-panel"
      role="tabpanel"
      id={panelId(baseId, value)}
      aria-labelledby={tabId(baseId, value)}
      hidden={!active}
      className={cn(className)}
      {...props}
    >
      {active ? children : null}
    </div>
  )
}

export {
  ActionTabs,
  ActionTabsList,
  ActionTab,
  ActionTabIndicator,
  ActionTabAction,
  ActionTabsTrailing,
  ActionTabPanel,
}
