import type { FieldErrors } from 'react-hook-form'
import { toast } from 'sonner'

/**
 * Recursively collect human-readable messages from a react-hook-form errors
 * tree, de-duplicated and in document order. Handles nested objects and
 * arrays (e.g. field arrays) and ignores RHF internals (`ref`/`type`/`types`).
 */
export function collectFormErrorMessages(errors: FieldErrors): string[] {
  const acc: string[] = []
  const visit = (node: unknown): void => {
    if (node == null || typeof node !== 'object') return
    const obj = node as Record<string, unknown>
    if (typeof obj.message === 'string' && obj.message.trim().length > 0) {
      acc.push(obj.message.trim())
      return
    }
    for (const [key, value] of Object.entries(obj)) {
      if (key === 'ref' || key === 'type' || key === 'types') continue
      visit(value)
    }
  }
  visit(errors)
  return Array.from(new Set(acc))
}

/**
 * Surface a toast when form validation blocks submission. Pass as the
 * `onInvalid` argument to `form.handleSubmit(onValid, notifyFormErrors)` so the
 * user always gets feedback instead of a Save button that appears to do nothing.
 */
export function notifyFormErrors(errors: FieldErrors): void {
  const messages = collectFormErrorMessages(errors)
  if (messages.length === 0) {
    toast.error('Please fix the highlighted fields before saving.')
    return
  }
  const [first, ...rest] = messages
  toast.error(rest.length > 0 ? `${first} (and ${rest.length} more)` : first)
}
