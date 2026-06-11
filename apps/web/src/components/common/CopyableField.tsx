import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

type CopyableFieldProps = {
  id: string
  label: string
  value: string
}

export function CopyableField({ id, label, value }: CopyableFieldProps) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard != null) {
        await navigator.clipboard.writeText(value)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Unable to copy. Select the text manually.')
    }
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} value={value} readOnly className="font-mono text-xs" />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => void copy()}
          aria-label={`Copy ${label}`}
        >
          {copied ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
        </Button>
      </div>
    </div>
  )
}
