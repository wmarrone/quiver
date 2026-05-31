import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { Highlight } from 'prism-react-renderer'

import { Button } from '@quiver/core-ui/components/ui/button'
import { cn } from '@quiver/core-ui/lib/utils'

import { Prism } from './json-code-block-prism.js'
import { jsonCodeBlockTheme } from './json-code-block-theme.js'

export type JsonCodeBlockProps = {
  value: unknown
  className?: string
}

export function JsonCodeBlock({ value, className }: JsonCodeBlockProps) {
  const code = JSON.stringify(value, null, 2)
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard != null) {
        await navigator.clipboard.writeText(code)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className={cn('relative', className)}>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="bg-muted/90 hover:bg-muted absolute right-1.5 top-1.5 z-10 shadow-sm backdrop-blur-sm"
        onClick={() => void copy()}
        aria-label={copied ? 'Copied' : 'Copy JSON'}
      >
        {copied ? (
          <Check className="size-3.5" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
      </Button>
      <Highlight prism={Prism} theme={jsonCodeBlockTheme} code={code} language="json">
        {({ className: highlightClassName, style, tokens, getLineProps, getTokenProps }) => (
          <pre
            className={cn(
              'bg-muted overflow-auto rounded-md p-3 font-mono text-xs leading-relaxed',
              highlightClassName,
            )}
            style={{ ...style, margin: 0, background: undefined }}
          >
            <code>
              {tokens.map((line, i) => (
                <div key={i} {...getLineProps({ line })}>
                  {line.map((token, key) => (
                    <span key={key} {...getTokenProps({ token })} />
                  ))}
                </div>
              ))}
            </code>
          </pre>
        )}
      </Highlight>
    </div>
  )
}
