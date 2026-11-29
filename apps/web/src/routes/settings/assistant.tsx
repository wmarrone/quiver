import { CopyableField } from '@/components/common/CopyableField'
import { ASSISTANT_GRANT_QUERY_KEY, useAssistantGrantQuery } from '@/hooks/useAssistantGrant'
import { useSessionQuery } from '@/hooks/useSession'
import { getApiBaseUrl } from '@/lib/env'
import { formatDateTime } from '@/lib/format'
import { useApiClient } from '@/providers/ApiClientProvider'
import {
  PLATFORM_ORG_TYPE_CODE,
  type AssistantConnector,
  type AssistantGrantResponse,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Callout, CalloutDescription, CalloutTitle } from '@quiver/core-ui/components/ui/callout'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot } from 'lucide-react'
import type { ReactNode } from 'react'

type EnabledGrant = Extract<AssistantGrantResponse, { enabled: true }>

/** Any value works. Quiver ignores `client_id`; some assistants refuse to continue without one. */
const PLACEHOLDER_CLIENT_ID = 'quiver'

function Heading() {
  return (
    <div className="flex items-center gap-2">
      <Bot className="size-6" aria-hidden="true" />
      <h1 className="text-2xl font-semibold tracking-tight">Assistant Connector</h1>
    </div>
  )
}

function Code({ children }: { children: ReactNode }) {
  return <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">{children}</code>
}

function connectorSteps(connector: AssistantConnector): {
  note: string | null
  steps: ReactNode[]
} {
  const approve = (
    <>
      Sign in to Quiver, then choose <strong>Approve</strong> on the page that names{' '}
      <strong>{connector.name}</strong>.
    </>
  )
  const oauth = (
    <>
      If it asks for OAuth details, enter <Code>{PLACEHOLDER_CLIENT_ID}</Code> as the client ID,
      leave the client secret empty, and choose PKCE only if it offers a token auth method.
    </>
  )
  if (connector.kind === 'claude') {
    return {
      note: 'Works in Claude on the web, desktop, and mobile. Claude Code cannot connect yet.',
      steps: [
        <>
          In Claude, open <strong>Settings → Connectors</strong> and choose{' '}
          <strong>Add custom connector</strong>.
        </>,
        <>Name it Quiver and paste the Quiver server URL.</>,
        <>
          If you open <strong>Advanced settings</strong>, enter <Code>{PLACEHOLDER_CLIENT_ID}</Code>{' '}
          as the OAuth client ID and leave the client secret empty.
        </>,
        <>
          Choose <strong>Add</strong>, then <strong>Connect</strong>. {approve}
        </>,
      ],
    }
  }
  if (connector.kind === 'grok_bot') {
    return {
      note: 'Connect from Grok Bot in the cloud. The Grok Bot desktop app cannot finish sign-in, but a connection made in the cloud works there too.',
      steps: [
        <>In Grok Bot, add a custom MCP connector.</>,
        <>Paste the Quiver server URL.</>,
        oauth,
        approve,
      ],
    }
  }
  return {
    note: null,
    steps: [
      <>In {connector.name}, add a custom MCP connector and paste the Quiver server URL.</>,
      oauth,
      approve,
    ],
  }
}

function ConnectorCard({ connector }: { connector: AssistantConnector }) {
  const { note, steps } = connectorSteps(connector)
  return (
    <Card>
      <CardHeader>
        <CardTitle asChild>
          <h3>{connector.kind === 'grok_bot' ? 'Grok Bot' : connector.name}</h3>
        </CardTitle>
        {note != null ? <CardDescription>{note}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          {steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      </CardContent>
    </Card>
  )
}

function accessLabel(level: EnabledGrant['accessLevel']): string {
  return level === 'read_write' ? 'Read and make changes' : 'Read only'
}

function Status({
  grant,
  stepsShown,
  disconnecting,
  downgrading,
  onDisconnect,
  onDowngrade,
}: {
  grant: EnabledGrant
  stepsShown: boolean
  disconnecting: boolean
  downgrading: boolean
  onDisconnect: () => void
  onDowngrade: () => void
}) {
  const since = grant.connectedAt != null ? ` since ${formatDateTime(grant.connectedAt)}` : ''
  if (grant.status === 'connected' && grant.connectedVia === 'assistant') {
    return (
      <Callout variant="success">
        <CalloutTitle>An assistant is connected{since}.</CalloutTitle>
        <CalloutDescription>
          Access is {accessLabel(grant.accessLevel)}. Disconnect stops it from reading Quiver. It
          does not sign you out of Quiver.
        </CalloutDescription>
        <div className="flex flex-wrap gap-2">
          {grant.accessLevel === 'read_write' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downgrading || disconnecting}
              onClick={onDowngrade}
            >
              Switch to read only
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disconnecting}
            onClick={onDisconnect}
          >
            Disconnect
          </Button>
        </div>
      </Callout>
    )
  }
  if (grant.status === 'connected') {
    return (
      <Callout>
        <CalloutTitle>Your sign-in check passed{since}. No assistant is connected.</CalloutTitle>
        <CalloutDescription>
          {stepsShown
            ? 'Follow the steps below in your assistant to connect it.'
            : 'No assistant is approved in this environment yet, so there is nothing to connect. Ask your Quiver administrator.'}
        </CalloutDescription>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disconnecting}
            onClick={onDisconnect}
          >
            Clear sign-in check
          </Button>
        </div>
      </Callout>
    )
  }
  return (
    <p className="text-sm">
      {grant.status === 'revoked'
        ? 'No assistant is connected. The last connection was disconnected.'
        : 'No assistant is connected.'}
    </p>
  )
}

export default function AssistantSettingsRoute() {
  const client = useApiClient()
  const qc = useQueryClient()
  const grantQuery = useAssistantGrantQuery()
  const sessionQuery = useSessionQuery()
  const isPlatformHome = sessionQuery.data?.principal.homeOrgType === PLATFORM_ORG_TYPE_CODE
  const disconnect = useMutation({
    mutationFn: () => client.assistantGrant.disconnect(),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ASSISTANT_GRANT_QUERY_KEY })
    },
  })
  const downgrade = useMutation({
    mutationFn: () => client.assistantGrant.downgradeToRead(),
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
        <Heading />
        <p className="text-sm">Could not load the assistant connection.</p>
        <Button type="button" variant="outline" onClick={() => void grantQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  const grant = grantQuery.data
  if (grant.enabled === false) {
    return (
      <div className="w-full max-w-2xl space-y-4">
        <Heading />
        <p className="text-sm">Assistant connections are turned off.</p>
      </div>
    )
  }

  const assistantConnected = grant.status === 'connected' && grant.connectedVia === 'assistant'

  return (
    <div className="w-full max-w-2xl space-y-6">
      <div className="space-y-1">
        <Heading />
        <p className="text-muted-foreground text-sm">
          Let an AI assistant read your practice profile, locations, and operating units, plus
          financial and operational KPI totals and metric definitions, in any organization you
          belong to. It cannot read patient information. You connect from the assistant, not from
          this page.
        </p>
      </div>

      <Status
        grant={grant}
        stepsShown={grant.canConnect && grant.connectors.length > 0}
        disconnecting={disconnect.isPending}
        downgrading={downgrade.isPending}
        onDisconnect={() => void disconnect.mutateAsync()}
        onDowngrade={() => void downgrade.mutateAsync()}
      />

      {!grant.canConnect ? (
        <Callout variant="warning">
          <CalloutTitle>Platform operator accounts cannot connect an assistant.</CalloutTitle>
          <CalloutDescription>Sign in with a practice account to connect one.</CalloutDescription>
        </Callout>
      ) : grant.connectors.length === 0 ? (
        <Callout>
          <CalloutTitle>No assistants are approved here yet.</CalloutTitle>
          <CalloutDescription>
            Ask your Quiver administrator which assistants you can connect.
          </CalloutDescription>
        </Callout>
      ) : (
        <section className="space-y-4" aria-labelledby="assistant-setup-heading">
          {isPlatformHome ? (
            <Callout>
              <CalloutTitle>Platform operator reach</CalloutTitle>
              <CalloutDescription>
                An assistant connected with your Platform operator account can inspect platform
                status, security events, and every customer organization you administer, and make
                changes when writes are enabled. It still cannot read patient information (PHI) or
                modify Platform-level permissions or protected settings.
              </CalloutDescription>
            </Callout>
          ) : null}
          <h2 id="assistant-setup-heading" className="text-lg font-semibold tracking-tight">
            Connect your assistant
          </h2>
          <CopyableField id="assistant-mcp-url" label="Quiver server URL" value={grant.mcpUrl} />
          {grant.connectors.map((connector) => (
            <ConnectorCard key={`${connector.kind}:${connector.name}`} connector={connector} />
          ))}
          <p className="text-muted-foreground text-xs">
            One assistant can be connected at a time. Connecting another one replaces it.
          </p>
        </section>
      )}

      {grant.canConnect && !assistantConnected ? (
        <section className="space-y-1" aria-labelledby="assistant-check-heading">
          <h2 id="assistant-check-heading" className="text-sm font-semibold">
            Check your sign-in
          </h2>
          <p className="text-muted-foreground text-xs">
            Confirms your account can sign in for an assistant. It does not connect one.
          </p>
          <a className="text-sm underline" href={`${getApiBaseUrl()}/auth/assistant/connect`}>
            Check sign-in
          </a>
        </section>
      ) : null}
    </div>
  )
}
