import { useEffect, useId, useState } from 'react'
import { cn } from '@quiver/core-ui/lib/utils'

export type MermaidProps = {
  chart: string
  className?: string
}

function isDarkMode(): boolean {
  if (typeof document === 'undefined') return false
  return document.documentElement.classList.contains('dark')
}

/**
 * Renders a Mermaid diagram from source text. Initializes mermaid on first use
 * and re-renders when the chart or color scheme changes.
 */
export function Mermaid({ chart, className }: MermaidProps) {
  const reactId = useId().replace(/:/g, '')
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dark, setDark] = useState(isDarkMode)

  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    const update = () => setDark(root.classList.contains('dark'))
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let cancelled = false
    setSvg(null)
    setError(null)

    void (async () => {
      try {
        const mermaid = (await import('mermaid')).default
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: dark ? 'dark' : 'neutral',
        })
        const id = `mermaid-${reactId}-${dark ? 'd' : 'l'}`
        const { svg: rendered } = await mermaid.render(id, chart)
        if (!cancelled) {
          setSvg(rendered)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to render diagram')
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [chart, dark, reactId])

  if (error != null) {
    return (
      <div
        className={cn(
          'border-destructive/40 bg-destructive/5 text-destructive my-4 overflow-auto rounded-md border p-3 text-sm',
          className,
        )}
        role="alert"
      >
        <p className="mb-2 font-medium">Mermaid diagram failed to render</p>
        <pre className="text-muted-foreground whitespace-pre-wrap font-mono text-xs">{chart}</pre>
        <p className="mt-2 text-xs opacity-80">{error}</p>
      </div>
    )
  }

  if (svg == null) {
    return (
      <div
        className={cn(
          'bg-muted/40 text-muted-foreground my-4 flex min-h-24 items-center justify-center rounded-md text-sm',
          className,
        )}
      >
        Rendering diagram…
      </div>
    )
  }

  return (
    <div
      className={cn('my-4 overflow-x-auto [&_svg]:mx-auto [&_svg]:max-w-full', className)}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
