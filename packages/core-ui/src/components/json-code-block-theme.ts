import type { PrismTheme } from 'prism-react-renderer'

/** Semantic tokens so light/dark follow app theme without a JS theme switch. */
export const jsonCodeBlockTheme: PrismTheme = {
  plain: {
    color: 'var(--foreground)',
    backgroundColor: 'transparent',
  },
  styles: [
    {
      types: ['property'],
      style: { color: 'var(--primary)' },
    },
    {
      types: ['string', 'char', 'attr-value'],
      style: { color: 'var(--color-chart-2)' },
    },
    {
      types: ['number', 'boolean'],
      style: { color: 'var(--color-chart-6)' },
    },
    {
      types: ['null', 'keyword'],
      style: { color: 'var(--muted-foreground)', fontStyle: 'italic' },
    },
    {
      types: ['punctuation', 'operator'],
      style: { color: 'var(--muted-foreground)' },
    },
    {
      types: ['comment'],
      style: { color: 'var(--muted-foreground)' },
    },
  ],
}
