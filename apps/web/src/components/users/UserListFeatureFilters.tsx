import {
  FEATURES,
  isPracticeOrgTypeCode,
  PLATFORM_ORG_TYPE_CODE,
  type NamedSlugRef,
} from '@quiver/types'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useMemo } from 'react'

export type UserListFeatureFiltersProps = {
  allValue: string
  effectiveOrgType: number | undefined
  isRegularNetwork: boolean
  featureFilter: string
  practiceFilter: string
  networkPractices: readonly NamedSlugRef[]
  onFeatureChange: (next: string) => void
  onPracticeChange: (next: string) => void
}

export function UserListFeatureFilters({
  allValue,
  effectiveOrgType,
  isRegularNetwork,
  featureFilter,
  practiceFilter,
  networkPractices,
  onFeatureChange,
  onPracticeChange,
}: UserListFeatureFiltersProps) {
  const applicableFeatures = useMemo(() => {
    if (effectiveOrgType === undefined) return [...FEATURES]
    const isPractice = isPracticeOrgTypeCode(effectiveOrgType)
    const isPortfolio = !isPractice && effectiveOrgType !== PLATFORM_ORG_TYPE_CODE
    return FEATURES.filter((f) => {
      if (f.key === 'financial.dashboard.practice' && !isPractice) return false
      if (f.key === 'financial.dashboard.portfolio' && !isPortfolio) return false
      return true
    })
  }, [effectiveOrgType])

  return (
    <>
      <div className="space-y-2">
        <Label>Has feature</Label>
        <Select value={featureFilter} onValueChange={onFeatureChange}>
          <SelectTrigger aria-label="Has feature" className="w-full sm:w-52">
            <SelectValue placeholder="All features" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={allValue}>All features</SelectItem>
            {applicableFeatures.map((f) => (
              <SelectItem key={f.key} value={f.key}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {isRegularNetwork && networkPractices.length > 0 ? (
        <div className="space-y-2">
          <Label>Practice</Label>
          <Select value={practiceFilter} onValueChange={onPracticeChange}>
            <SelectTrigger aria-label="Practice" className="w-full sm:w-48">
              <SelectValue placeholder="All practices" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={allValue}>All practices</SelectItem>
              {networkPractices.map((p) => (
                <SelectItem key={p.slug} value={p.slug}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </>
  )
}
