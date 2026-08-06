import { useFieldControl } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { SelectTrigger } from '@quiver/core-ui/components/ui/select'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import type { ComponentProps, ReactNode } from 'react'

/**
 * Input wired to the enclosing Field (id / aria-invalid / aria-describedby).
 * Must be rendered inside `<Field>`.
 */
export function FieldInput(props: ComponentProps<typeof Input>) {
  const control = useFieldControl()
  return <Input {...control} {...props} />
}

/**
 * Textarea wired to the enclosing Field.
 * Must be rendered inside `<Field>`.
 */
export function FieldTextarea(props: ComponentProps<typeof Textarea>) {
  const control = useFieldControl()
  return <Textarea {...control} {...props} />
}

/**
 * SelectTrigger wired to the enclosing Field.
 * Must be rendered inside `<Field>`.
 */
export function FieldSelectTrigger(props: ComponentProps<typeof SelectTrigger>) {
  const control = useFieldControl()
  return <SelectTrigger {...control} {...props} />
}

/**
 * Render-prop access to Field control props for Combobox/custom controls that
 * accept an `id` (and optionally aria attributes).
 * Must be rendered inside `<Field>`.
 */
export function FieldControlBind({
  children,
}: {
  children: (control: ReturnType<typeof useFieldControl>) => ReactNode
}) {
  const control = useFieldControl()
  return <>{children(control)}</>
}
