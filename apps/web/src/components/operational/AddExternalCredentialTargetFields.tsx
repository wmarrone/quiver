import {
  LinkedContractSelect,
  type LinkedContractSelection,
} from '@/components/operational/LinkedContractSelect'
import type { VendorContractResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'

export type TargetMode = 'practice_or_location' | 'other_record'
export type OtherHostType = 'equipment' | 'ops_license' | 'vendor'
export type PracticeOrLocationOption = {
  value: string
  hostType: 'org' | 'location'
  hostSlug: string
  orgId: number | null
  label: string
}

const OTHER_HOST_TYPES: ReadonlyArray<{ key: OtherHostType; label: string }> = [
  { key: 'equipment', label: 'Equipment' },
  { key: 'ops_license', label: 'License' },
  { key: 'vendor', label: 'Vendor' },
]

type AddExternalCredentialTargetFieldsProps = {
  mode: TargetMode
  onModeChange: (next: TargetMode) => void
  practiceOrLocationOptions: readonly PracticeOrLocationOption[]
  practiceOrLocValue: string
  onPracticeOrLocChange: (next: string) => void
  eligibleContracts: readonly VendorContractResponse[]
  linkedSelection: LinkedContractSelection
  onLinkedSelectionChange: (next: LinkedContractSelection) => void
  hasSelectedPracticeOrLoc: boolean
  otherHostType: OtherHostType
  onOtherHostTypeChange: (next: OtherHostType) => void
  otherHostOptions: ReadonlyArray<{ slug: string; label: string }>
  otherHostSlug: string
  onOtherHostSlugChange: (next: string) => void
}

export function AddExternalCredentialTargetFields({
  mode,
  onModeChange,
  practiceOrLocationOptions,
  practiceOrLocValue,
  onPracticeOrLocChange,
  eligibleContracts,
  linkedSelection,
  onLinkedSelectionChange,
  hasSelectedPracticeOrLoc,
  otherHostType,
  onOtherHostTypeChange,
  otherHostOptions,
  otherHostSlug,
  onOtherHostSlugChange,
}: AddExternalCredentialTargetFieldsProps) {
  return (
    <>
      <div className="flex gap-2" role="group" aria-label="Credential attachment">
        <Button
          type="button"
          size="sm"
          variant={mode === 'practice_or_location' ? 'default' : 'outline'}
          onClick={() => onModeChange('practice_or_location')}
        >
          Practice or location
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === 'other_record' ? 'default' : 'outline'}
          onClick={() => {
            onModeChange('other_record')
            onLinkedSelectionChange({ kind: 'none' })
          }}
        >
          Other record
        </Button>
      </div>

      {mode === 'practice_or_location' ? (
        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="cred-practice-location">Practice or location</Label>
            <Select value={practiceOrLocValue} onValueChange={onPracticeOrLocChange}>
              <SelectTrigger id="cred-practice-location" aria-label="Practice or location">
                <SelectValue
                  placeholder={
                    practiceOrLocationOptions.length === 0 ? 'No options available' : 'Select…'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {practiceOrLocationOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <LinkedContractSelect
            id="cred-linked-contract"
            eligibleContracts={eligibleContracts}
            selection={linkedSelection}
            onChange={onLinkedSelectionChange}
            disabled={!hasSelectedPracticeOrLoc}
          />
        </div>
      ) : (
        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="cred-other-type">Record type</Label>
            <Select
              value={otherHostType}
              onValueChange={(v) => {
                onOtherHostTypeChange(v as OtherHostType)
                onOtherHostSlugChange('')
              }}
            >
              <SelectTrigger id="cred-other-type" aria-label="Record type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OTHER_HOST_TYPES.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="cred-other-host">Record</Label>
            <Select value={otherHostSlug} onValueChange={onOtherHostSlugChange}>
              <SelectTrigger id="cred-other-host" aria-label="Record">
                <SelectValue
                  placeholder={otherHostOptions.length === 0 ? 'No options available' : 'Select…'}
                />
              </SelectTrigger>
              <SelectContent>
                {otherHostOptions.map((o) => (
                  <SelectItem key={o.slug} value={o.slug}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </>
  )
}
