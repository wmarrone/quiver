import { ASSISTANT_GRANT_QUERY_KEY, useAssistantGrantQuery } from '@/hooks/useAssistantGrant'
import { getApiBaseUrl } from '@/lib/env'
import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot } from 'lucide-react'

export default function AssistantSettingsRoute() {
  const client = useApiClient()
  const qc = useQueryClient()
  const grantQuery = useAssistantGrantQuery()
  const disconnect = useMutation({
    mutationFn: () => client.assistantGrant.disconnect(),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ASSISTANT_GRANT_QUERY_KEY })
    },
  })

  if (grantQuery.isLoading) {
    return (
      <div className="w-full space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  if (grantQuery.isError || grantQuery.data == null) {
    return (
      <div className="w-full space-y-3">
        <div className="flex items-center gap-2">
          <Bot className="size-6" aria-hidden="true" />
          <h1 className="text-2xl font-semibold tracking-tight">Assistant Connector</h1>
        </div>
        <p className="text-sm">Could not load the assistant connection.</p>
        <Button type="button" variant="outline" onClick={() => void grantQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  const grant = grantQuery.data
  const connectHref = `${getApiBaseUrl()}/auth/assistant/connect`

  return (
    <div className="w-full max-w-xl space-y-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Bot className="size-6" aria-hidden="true" />
          <h1 className="text-2xl font-semibold tracking-tight">Assistant Connector</h1>
        </div>
        <p className="text-muted-foreground text-sm">Connect your assistant.</p>
      </div>
      {grant.enabled === false ? (
        <p className="text-sm">Assistant connections are turned off.</p>
      ) : grant.status === 'connected' ? (
        <div className="space-y-3">
          <p className="text-sm">
            Connected
            {grant.connectedAt != null ? ` since ${grant.connectedAt}` : ''}.
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={disconnect.isPending}
            onClick={() => void disconnect.mutateAsync()}
          >
            Disconnect
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">{grant.status === 'revoked' ? 'Disconnected' : 'Not connected'}</p>
          <a className="text-sm underline" href={connectHref}>
            Connect
          </a>
        </div>
      )}
    </div>
  )
}
