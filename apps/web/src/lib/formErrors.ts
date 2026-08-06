import type { FieldErrors, FieldValues, Path, UseFormSetFocus } from 'react-hook-form'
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
 * First errored field path in document order, suitable for `form.setFocus`.
 * Skips RHF internals (`ref`/`type`/`types`/`root`/`message`).
 */
export function getFirstFormErrorPath(errors: FieldErrors): string | undefined {
  const visit = (node: unknown, prefix: string): string | undefined => {
    if (node == null || typeof node !== 'object') return undefined
    const obj = node as Record<string, unknown>
    if (typeof obj.message === 'string' && obj.message.trim().length > 0) {
      return prefix.length > 0 ? prefix : undefined
    }
    for (const [key, value] of Object.entries(obj)) {
      if (
        key === 'ref' ||
        key === 'type' ||
        key === 'types' ||
        key === 'message' ||
        key === 'root'
      ) {
        continue
      }
      const path = prefix.length > 0 ? `${prefix}.${key}` : key
      const found = visit(value, path)
      if (found != null) return found
    }
    return undefined
  }
  return visit(errors, '')
}

/**
 * Surface a toast when form validation blocks submission. Prefer
 * `createNotifyFormErrors(form)` so the first invalid field also receives focus.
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

/**
 * Factory for react-hook-form `onInvalid`: focus the first errored field, then
 * toast. Pass as `form.handleSubmit(onValid, createNotifyFormErrors(form))`.
 */
export function createNotifyFormErrors<TFieldValues extends FieldValues>(form: {
  setFocus: UseFormSetFocus<TFieldValues>
}): (errors: FieldErrors<TFieldValues>) => void {
  return (errors) => {
    const path = getFirstFormErrorPath(errors)
    if (path != null) {
      form.setFocus(path as Path<TFieldValues>)
    }
    notifyFormErrors(errors)
  }
}
