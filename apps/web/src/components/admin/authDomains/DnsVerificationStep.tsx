import { CopyableField } from '@/components/common/CopyableField'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainResponse, AuthDomainVerificationRecord } from '@quiver/types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { toast } from 'sonner'

type DnsVerificationStepProps = {
  authDomain: AuthDomainResponse
  /** Required for the polished happy-path display when the row is fresh from the API. */
  verificationRecord: AuthDomainVerificationRecord | null
  onVerified: (next: AuthDomainResponse) => void
}

/**
 * Synchronous DNS verification: clicking "Verify" calls the API once and the
 * response carries the new sync_status. We surface the spinner during the call
 * and emit the updated row to the parent on success. See
 * docs/identity-and-auth-architecture.md §7.2.
 */
export function DnsVerificationStep({
  authDomain,
  verificationRecord,
  onVerified,
}: DnsVerificationStepProps) {
  const client = useApiClient()
  const qc = useQueryClient()

  const verifyMut = useMutation({
    mutationFn: () => client.authDomains.verify(authDomain.slug),
    onSuccess: async (resp) => {
      await qc.invalidateQueries({ queryKey: ['auth-domains'] })
      await qc.invalidateQueries({ queryKey: ['auth-domain', authDomain.slug] })
      if (resp.status === 'active') {
        toast.success('Domain verified — identity provider active.')
      } else if (resp.status === 'verified_pending_provision') {
        toast.success('Domain verified — provisioning identity provider.')
      } else {
        toast.info('Domain already active.')
      }
      onVerified(resp.authDomain)
    },
    onError: () => {
      toast.error('Could not verify domain. Confirm the TXT record and try again.')
    },
  })

  if (verificationRecord == null) {
    return (
      <p className="text-muted-foreground text-sm">
        Verification is complete. No DNS action is required.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-base font-medium">Add this DNS TXT record</h3>
        <p className="text-muted-foreground text-sm">
          Add the record below at your domain registrar, then click Verify. The token is unique to
          this domain and is checked once.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <CopyableField id="dns-host" label="Host" value={verificationRecord.host} />
        <CopyableField id="dns-value" label="Value" value={verificationRecord.value} />
      </div>
      <div className="text-muted-foreground text-sm">
        Record type: <span className="font-mono">TXT</span>
      </div>
      <div className="flex justify-end">
        <Button
          type="button"
          onClick={() => verifyMut.mutate()}
          disabled={verifyMut.isPending}
          aria-busy={verifyMut.isPending}
        >
          {verifyMut.isPending ? (
            <>
              <Spinner className="size-4" aria-hidden="true" />
              Verifying…
            </>
          ) : (
            "I've added it — verify"
          )}
        </Button>
      </div>
    </div>
  )
}
