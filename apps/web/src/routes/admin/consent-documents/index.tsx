import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CONSENT_TYPES } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { useApiClient } from '@/providers/ApiClientProvider'

const empty = { documentKey: '', consentType: 'informational', title: '', summary: '', body: '' }

export default function AdminConsentDocumentsRoute() {
  const client = useApiClient()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(empty)
  const [selected, setSelected] = useState<string | null>(null)
  const list = useQuery({
    queryKey: ['consent-documents'],
    queryFn: () => client.consentDocuments.list(),
  })
  const detail = useQuery({
    queryKey: ['consent-documents', selected],
    queryFn: () => client.consentDocuments.get(selected!),
    enabled: selected != null,
  })
  const create = useMutation({
    mutationFn: () => client.consentDocuments.create(draft),
    onSuccess: async (row) => {
      setSelected(row.slug)
      setDraft(empty)
      await queryClient.invalidateQueries({ queryKey: ['consent-documents'] })
    },
  })
  const approve = useMutation({
    mutationFn: (slug: string) => client.consentDocuments.approve(slug),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['consent-documents'] })
    },
  })
  const publish = useMutation({
    mutationFn: (slug: string) => client.consentDocuments.publish(slug),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['consent-documents'] })
    },
  })
  const error = list.error ?? create.error ?? approve.error ?? publish.error ?? detail.error

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Consent documents</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Draft the text, have a different person approve it, then publish a version.
        </p>
      </div>
      {list.isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}
      {error != null && (
        <p className="text-destructive text-sm">
          {error instanceof Error ? error.message : 'Unable to update consent documents.'}
        </p>
      )}
      {list.data != null && list.data.items.length === 0 && (
        <p className="text-muted-foreground text-sm">No consent documents yet.</p>
      )}
      {list.data != null && list.data.items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {list.data.items.map((item) => (
            <li key={item.slug}>
              <button
                type="button"
                className="text-left underline"
                onClick={() => setSelected(item.slug)}
              >
                {item.title} ({item.documentKey})
              </button>
            </li>
          ))}
        </ul>
      )}
      {detail.data != null && (
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => approve.mutate(detail.data.slug)}>
            Approve
          </Button>
          <Button type="button" onClick={() => publish.mutate(detail.data.slug)}>
            Publish
          </Button>
        </div>
      )}
      <form
        className="flex max-w-xl flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          create.mutate()
        }}
      >
        <Input
          aria-label="Document key"
          placeholder="Document key"
          value={draft.documentKey}
          onChange={(event) => setDraft({ ...draft, documentKey: event.target.value })}
        />
        <label className="text-sm">
          Consent type
          <select
            className="mt-1 block w-full rounded border p-2"
            value={draft.consentType}
            onChange={(event) => setDraft({ ...draft, consentType: event.target.value })}
          >
            {CONSENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <Input
          aria-label="Title"
          placeholder="Title"
          value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
        />
        <Input
          aria-label="Summary"
          placeholder="Summary"
          value={draft.summary}
          onChange={(event) => setDraft({ ...draft, summary: event.target.value })}
        />
        <textarea
          aria-label="Full text"
          className="min-h-32 rounded border p-2"
          value={draft.body}
          onChange={(event) => setDraft({ ...draft, body: event.target.value })}
        />
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Saving…' : 'Save draft'}
        </Button>
      </form>
    </div>
  )
}
