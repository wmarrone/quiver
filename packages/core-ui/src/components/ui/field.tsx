import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@quiver/core-ui/lib/utils'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Separator } from '@quiver/core-ui/components/ui/separator'

type FieldControlContextValue = {
  id: string
  descriptionId: string
  errorId: string
  invalid: boolean
  descriptionPresent: boolean
  errorPresent: boolean
  setDescriptionPresent: (present: boolean) => void
  setErrorPresent: (present: boolean) => void
}

const FieldControlContext = createContext<FieldControlContextValue | null>(null)

function useFieldControlContext(): FieldControlContextValue | null {
  return useContext(FieldControlContext)
}

/**
 * Props to spread onto a field control (Input, SelectTrigger, etc.) so the
 * label, description, and error are correctly associated for assistive tech.
 * Must be used within a `<Field>`.
 */
function useFieldControl(): {
  id: string
  'aria-invalid': boolean
  'aria-describedby': string | undefined
} {
  const ctx = useFieldControlContext()
  if (ctx == null) {
    throw new Error('useFieldControl must be used within a Field')
  }

  const describedBy = [
    ctx.descriptionPresent ? ctx.descriptionId : null,
    ctx.errorPresent ? ctx.errorId : null,
  ]
    .filter((part): part is string => part != null)
    .join(' ')

  return {
    id: ctx.id,
    'aria-invalid': ctx.invalid,
    'aria-describedby': describedBy.length > 0 ? describedBy : undefined,
  }
}

function isDataInvalid(value: unknown): boolean {
  return value === true || value === 'true' || value === ''
}

function FieldSet({ className, ...props }: ComponentProps<'fieldset'>) {
  return (
    <fieldset
      data-slot="field-set"
      className={cn(
        'flex flex-col gap-4 has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3',
        className,
      )}
      {...props}
    />
  )
}

function FieldLegend({
  className,
  variant = 'legend',
  ...props
}: ComponentProps<'legend'> & { variant?: 'legend' | 'label' }) {
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn(
        'mb-1.5 font-medium data-[variant=label]:text-sm data-[variant=legend]:text-base',
        className,
      )}
      {...props}
    />
  )
}

function FieldGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-group"
      className={cn(
        'group/field-group @container/field-group flex w-full flex-col gap-6 data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-5',
        className,
      )}
      {...props}
    />
  )
}

const fieldVariants = cva('group/field flex w-full data-[invalid=true]:text-destructive', {
  variants: {
    orientation: {
      vertical: 'flex-col gap-2 *:w-full [&>.sr-only]:w-auto',
      horizontal:
        'flex-row items-center gap-2 has-[>[data-slot=field-content]]:items-start *:data-[slot=field-label]:flex-auto has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px',
      responsive:
        'flex-col gap-2 *:w-full @md/field-group:flex-row @md/field-group:items-center @md/field-group:gap-2 @md/field-group:*:w-auto @md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:*:data-[slot=field-label]:flex-auto [&>.sr-only]:w-auto @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px',
    },
  },
  defaultVariants: {
    orientation: 'vertical',
  },
})

function Field({
  className,
  orientation = 'vertical',
  'data-invalid': dataInvalid,
  ...props
}: ComponentProps<'div'> &
  VariantProps<typeof fieldVariants> & {
    'data-invalid'?: boolean | 'true' | 'false'
  }) {
  const reactId = useId()
  const id = `field-${reactId}`
  const descriptionId = `${id}-description`
  const errorId = `${id}-error`
  const [descriptionPresent, setDescriptionPresent] = useState(false)
  const [errorPresent, setErrorPresent] = useState(false)
  const invalid = isDataInvalid(dataInvalid) || errorPresent

  const contextValue = useMemo<FieldControlContextValue>(
    () => ({
      id,
      descriptionId,
      errorId,
      invalid,
      descriptionPresent,
      errorPresent,
      setDescriptionPresent,
      setErrorPresent,
    }),
    [id, descriptionId, errorId, invalid, descriptionPresent, errorPresent],
  )

  return (
    <FieldControlContext.Provider value={contextValue}>
      <div
        role="group"
        data-slot="field"
        data-orientation={orientation}
        data-invalid={dataInvalid}
        className={cn(fieldVariants({ orientation }), className)}
        {...props}
      />
    </FieldControlContext.Provider>
  )
}

function FieldContent({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-content"
      className={cn('group/field-content flex flex-1 flex-col gap-0.5 leading-snug', className)}
      {...props}
    />
  )
}

function FieldLabel({ className, htmlFor, ...props }: ComponentProps<typeof Label>) {
  const ctx = useFieldControlContext()
  return (
    <Label
      data-slot="field-label"
      htmlFor={htmlFor ?? ctx?.id}
      className={cn(
        'group/field-label peer/field-label has-data-checked:border-primary/30 has-data-checked:bg-primary/5 dark:has-data-checked:border-primary/20 dark:has-data-checked:bg-primary/10 flex w-fit gap-2 leading-snug has-[>[data-slot=field]]:rounded-lg has-[>[data-slot=field]]:border *:data-[slot=field]:p-2.5 group-data-[disabled=true]/field:opacity-50',
        'has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col',
        className,
      )}
      {...props}
    />
  )
}

function FieldTitle({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-label"
      className={cn(
        'flex w-fit items-center gap-2 text-sm font-medium group-data-[disabled=true]/field:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

function FieldDescription({ className, id, ...props }: ComponentProps<'p'>) {
  const ctx = useFieldControlContext()
  const descriptionId = id ?? ctx?.descriptionId
  const setDescriptionPresent = ctx?.setDescriptionPresent

  useLayoutEffect(() => {
    if (setDescriptionPresent == null) return
    setDescriptionPresent(true)
    return () => setDescriptionPresent(false)
  }, [setDescriptionPresent])

  return (
    <p
      data-slot="field-description"
      id={descriptionId}
      className={cn(
        'text-muted-foreground group-has-data-horizontal/field:text-balance text-left text-sm font-normal leading-normal [[data-variant=legend]+&]:-mt-1.5',
        'nth-last-2:-mt-1 last:mt-0',
        '[&>a:hover]:text-primary [&>a]:underline [&>a]:underline-offset-4',
        className,
      )}
      {...props}
    />
  )
}

function FieldSeparator({
  children,
  className,
  ...props
}: ComponentProps<'div'> & {
  children?: ReactNode
}) {
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={cn(
        'relative -my-2 h-5 text-sm group-data-[variant=outline]/field-group:-mb-2',
        className,
      )}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2" />
      {children && (
        <span
          className="bg-background text-muted-foreground relative mx-auto block w-fit px-2"
          data-slot="field-separator-content"
        >
          {children}
        </span>
      )}
    </div>
  )
}

function FieldError({
  className,
  children,
  errors,
  id,
  ...props
}: ComponentProps<'div'> & {
  errors?: Array<{ message?: string } | undefined>
}) {
  const ctx = useFieldControlContext()
  const errorId = id ?? ctx?.errorId
  const setErrorPresent = ctx?.setErrorPresent

  const content = useMemo(() => {
    if (children) {
      return children
    }

    if (!errors?.length) {
      return null
    }

    const uniqueErrors = [...new Map(errors.map((error) => [error?.message, error])).values()]

    if (uniqueErrors?.length == 1) {
      return uniqueErrors[0]?.message
    }

    return (
      <ul className="ml-4 flex list-disc flex-col gap-1">
        {uniqueErrors.map((error, index) => error?.message && <li key={index}>{error.message}</li>)}
      </ul>
    )
  }, [children, errors])

  const hasContent = content != null

  useLayoutEffect(() => {
    if (setErrorPresent == null) return
    setErrorPresent(hasContent)
    return () => setErrorPresent(false)
  }, [setErrorPresent, hasContent])

  if (!hasContent) {
    return null
  }

  return (
    <div
      role="alert"
      data-slot="field-error"
      id={errorId}
      className={cn('text-destructive text-sm font-normal', className)}
      {...props}
    >
      {content}
    </div>
  )
}

export {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
  useFieldControl,
}
