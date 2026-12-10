import type { OpsListContext } from '@/components/operational/opsListContext'
import {
  buildOpsOwnerOptions,
  isOwnerScopedByContext,
  OPS_OWNER_ALL,
  resolveEffectiveOwnerFilter,
  shouldShowOpsOwnerFilter,
  type OpsOwnerOption,
  type OpsOwnerRow,
} from '@/components/operational/opsOwnerFilter'
import { useEffect, useMemo, useState } from 'react'

export type OpsOwnerFilterState = {
  value: string
  setValue: (value: string) => void
  options: readonly OpsOwnerOption[]
  showOwnerFilter: boolean
  hideOwner: boolean
  isActive: boolean
}

const EMPTY_ROWS: readonly OpsOwnerRow[] = []

export function useOpsOwnerFilter(
  rows: readonly OpsOwnerRow[] | undefined,
  context?: OpsListContext,
): OpsOwnerFilterState {
  const source = rows ?? EMPTY_ROWS
  const [rawValue, setRawValue] = useState<string>(OPS_OWNER_ALL)
  const options = useMemo(() => buildOpsOwnerOptions(source), [source])
  const hideOwner = isOwnerScopedByContext(context)
  const showOwnerFilter = shouldShowOpsOwnerFilter(options, context)
  const value = showOwnerFilter ? resolveEffectiveOwnerFilter(rawValue, options) : OPS_OWNER_ALL

  useEffect(() => {
    if (
      rawValue !== OPS_OWNER_ALL &&
      source.length > 0 &&
      !options.some((opt) => opt.value === rawValue)
    ) {
      setRawValue(OPS_OWNER_ALL)
    }
  }, [rawValue, source.length, options])

  return {
    value,
    setValue: setRawValue,
    options,
    showOwnerFilter,
    hideOwner,
    isActive: value !== OPS_OWNER_ALL,
  }
}
