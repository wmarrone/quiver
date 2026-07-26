import type { Components } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSlug from 'rehype-slug'
import { Link } from 'react-router-dom'
import { Highlight } from 'prism-react-renderer'

import { cn } from '@quiver/core-ui/lib/utils'
import { Prism } from '../json-code-block-prism.js'
import { jsonCodeBlockTheme } from '../json-code-block-theme.js'
import { Mermaid } from './mermaid.js'

export type MarkdownViewProps = {
  markdown: string
  className?: string
  /**
   * Rewrite markdown hrefs for in-app navigation. Return an absolute app path
   * (e.g. `/admin/docs/foo`) or `null` to leave the href unchanged.
   */
  resolveHref?: (href: string) => string | null
}

function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href) || href.startsWith('mailto:')
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  if (language !== 'json') {
    return (
      <pre className="bg-muted my-4 overflow-auto rounded-md p-3 font-mono text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    )
  }

  return (
    <Highlight prism={Prism} theme={jsonCodeBlockTheme} code={code} language="json">
      {({ className: highlightClassName, style, tokens, getLineProps, getTokenProps }) => (
        <pre
          className={cn(
            'bg-muted my-4 overflow-auto rounded-md p-3 font-mono text-xs leading-relaxed',
            highlightClassName,
          )}
          style={{ ...style, margin: undefined, background: undefined }}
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
  )
}

function buildComponents(resolveHref?: MarkdownViewProps['resolveHref']): Components {
  return {
    a({ href, children, ...rest }) {
      const raw = href ?? ''
      const resolved = resolveHref != null && raw.length > 0 ? resolveHref(raw) : null
      const target = resolved ?? raw

      if (target.length === 0) {
        return <span {...rest}>{children}</span>
      }

      if (isExternalHref(target)) {
        return (
          <a href={target} target="_blank" rel="noopener noreferrer" {...rest}>
            {children}
          </a>
        )
      }

      if (target.startsWith('/')) {
        return (
          <Link to={target} {...rest}>
            {children}
          </Link>
        )
      }

      return (
        <a href={target} {...rest}>
          {children}
        </a>
      )
    },
    code({ className, children, ...rest }) {
      const match = /language-(\w+)/.exec(className ?? '')
      const language = match?.[1] ?? ''
      const text = String(children).replace(/\n$/, '')
      const isBlock = className != null || text.includes('\n')

      if (!isBlock) {
        return (
          <code
            className={cn('bg-muted rounded px-1.5 py-0.5 font-mono text-[0.85em]', className)}
            {...rest}
          >
            {children}
          </code>
        )
      }

      if (language === 'mermaid') {
        return <Mermaid chart={text} />
      }

      return <CodeBlock language={language} code={text} />
    },
    pre({ children }) {
      // react-markdown wraps fenced code in <pre><code>; we render the block ourselves.
      return <>{children}</>
    },
    table({ children }) {
      return (
        <div className="my-4 w-full overflow-x-auto">
          <table className="w-full border-collapse text-sm">{children}</table>
        </div>
      )
    },
    th({ children }) {
      return (
        <th className="border-border bg-muted/50 border px-3 py-2 text-left font-medium">
          {children}
        </th>
      )
    },
    td({ children }) {
      return <td className="border-border border px-3 py-2 align-top">{children}</td>
    },
    blockquote({ children }) {
      return (
        <blockquote className="border-border text-muted-foreground my-4 border-l-4 pl-4 italic">
          {children}
        </blockquote>
      )
    },
    h1({ children, id }) {
      return (
        <h1 id={id} className="mb-4 mt-8 scroll-mt-20 text-3xl font-semibold tracking-tight">
          {children}
        </h1>
      )
    },
    h2({ children, id }) {
      return (
        <h2
          id={id}
          className="border-border mb-3 mt-8 scroll-mt-20 border-b pb-1 text-2xl font-semibold tracking-tight"
        >
          {children}
        </h2>
      )
    },
    h3({ children, id }) {
      return (
        <h3 id={id} className="mb-2 mt-6 scroll-mt-20 text-xl font-semibold tracking-tight">
          {children}
        </h3>
      )
    },
    h4({ children, id }) {
      return (
        <h4 id={id} className="mb-2 mt-4 scroll-mt-20 text-lg font-semibold">
          {children}
        </h4>
      )
    },
    p({ children }) {
      return <p className="my-3 leading-7">{children}</p>
    },
    ul({ children }) {
      return <ul className="my-3 list-disc space-y-1 pl-6">{children}</ul>
    },
    ol({ children }) {
      return <ol className="my-3 list-decimal space-y-1 pl-6">{children}</ol>
    },
    li({ children }) {
      return <li className="leading-7">{children}</li>
    },
    hr() {
      return <hr className="border-border my-8" />
    },
  }
}

/**
 * Renders GitHub-flavored Markdown with Mermaid fences and optional in-app link rewriting.
 */
export function MarkdownView({ markdown, className, resolveHref }: MarkdownViewProps) {
  return (
    <div className={cn('text-foreground max-w-none', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSlug]}
        components={buildComponents(resolveHref)}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  )
}
