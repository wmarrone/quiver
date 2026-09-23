import { useState } from 'react'
import { getApiBaseUrl } from '@/lib/env'
import { Button } from '@quiver/core-ui/components/ui/button'

export default function MarketingDownloadRoute() {
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const redeem = async () => {
    const token = window.location.hash.replace(/^#/, '')
    if (token.length < 20) {
      setMessage('This link is missing its one-time code.')
      return
    }
    setPending(true)
    try {
      const response = await fetch(`${getApiBaseUrl()}/marketing-downloads/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      if (!response.ok) {
        setMessage('This link is not valid.')
        return
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'support-list.csv'
      document.body.appendChild(a)
      a.click()
      window.setTimeout(() => {
        a.remove()
        URL.revokeObjectURL(url)
      }, 1500)
      window.history.replaceState(null, '', '/marketing/download')
      setMessage('Download started. This link cannot be used again.')
    } catch {
      setMessage('Download failed.')
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Support list download</h1>
      <p className="text-muted-foreground text-sm">
        This file contains patient information. Download it once, then close this page.
      </p>
      <Button onClick={() => void redeem()} disabled={pending}>
        {pending ? 'Downloading…' : 'Download CSV'}
      </Button>
      {message != null && <p className="text-sm">{message}</p>}
    </main>
  )
}
