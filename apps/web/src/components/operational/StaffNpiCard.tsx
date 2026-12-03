import { useUpdateStaffProfileMutation } from '@/hooks/useStaff'
import { ApiError } from '@quiver/api-client'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { isValidNpi, NPI_INVALID_MESSAGE } from '@quiver/types'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

type StaffNpiCardProps = {
  userSlug: string
  npiNumber: string | null
}

export function StaffNpiCard({ userSlug, npiNumber }: StaffNpiCardProps) {
  const [npiInput, setNpiInput] = useState(npiNumber ?? '')
  const [npiError, setNpiError] = useState<string | null>(null)
  const [duplicateNpiWarning, setDuplicateNpiWarning] = useState(false)
  const updateProfileMut = useUpdateStaffProfileMutation(userSlug)

  useEffect(() => {
    setNpiInput(npiNumber ?? '')
    setNpiError(null)
  }, [npiNumber])

  async function onSaveNpi(e: React.FormEvent) {
    e.preventDefault()
    setNpiError(null)
    setDuplicateNpiWarning(false)

    const trimmed = npiInput.trim()
    if (trimmed.length === 0 || !isValidNpi(trimmed)) {
      setNpiError(NPI_INVALID_MESSAGE)
      return
    }
    try {
      const res = await updateProfileMut.mutateAsync({ npiNumber: trimmed })
      setDuplicateNpiWarning(res.duplicateNpiWarning)
      toast.success('NPI saved.')
    } catch (err) {
      if (err instanceof ApiError) {
        setNpiError(err.detail ?? NPI_INVALID_MESSAGE)
        return
      }
      setNpiError('Could not save NPI.')
    }
  }

  async function onClearNpi() {
    setNpiError(null)
    setDuplicateNpiWarning(false)
    try {
      await updateProfileMut.mutateAsync({ npiNumber: null })
      setNpiInput('')
      toast.success('NPI cleared.')
    } catch (err) {
      if (err instanceof ApiError) {
        setNpiError(err.detail ?? 'Could not clear NPI.')
        return
      }
      setNpiError('Could not clear NPI.')
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">National Provider Identifier (NPI)</CardTitle>
        <CardDescription>
          10-digit CMS NPI number for this provider. Shared across practices where they practice.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void onSaveNpi(e)} className="flex flex-wrap items-end gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="staff-npi-input">NPI number</Label>
            <Input
              id="staff-npi-input"
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit NPI"
              value={npiInput}
              onChange={(e) => {
                setNpiInput(e.target.value)
                if (npiError != null) setNpiError(null)
              }}
              className="w-52 font-mono"
            />
          </div>
          <Button type="submit" size="sm" disabled={updateProfileMut.isPending}>
            {updateProfileMut.isPending ? 'Saving…' : 'Save NPI'}
          </Button>
          {npiNumber != null ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={updateProfileMut.isPending}
              onClick={() => void onClearNpi()}
            >
              Clear
            </Button>
          ) : null}
        </form>
        {npiError != null ? (
          <p className="text-destructive mt-2 text-sm" role="alert">
            {npiError}
          </p>
        ) : null}
        {duplicateNpiWarning ? (
          <p className="mt-2 text-sm text-amber-700 dark:text-amber-400" role="status">
            Another active provider in your scope shares this NPI. Both records have been saved.
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
