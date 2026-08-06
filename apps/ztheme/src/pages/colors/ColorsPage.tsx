import * as React from 'react'
import { formatHex, formatHsl, formatRgb, parse, toGamut } from 'culori'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Card, CardContent, CardHeader } from '@quiver/core-ui/components/ui/card'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { cn } from '@quiver/core-ui/lib/utils'
import { PageHeader } from '../../components/PageHeader'
import { useSectionScrollSpy } from '../../hooks/useSectionScrollSpy'
import {
  TAILWIND_DEFAULT_SWATCHES,
  TAILWIND_SWATCH_FAMILY_ORDER,
} from './tailwind-default-swatch-classes'
import {
  isTailwindPaletteOverrideFamily,
  tailwindPaletteFamilyKind,
} from './tailwind-palette-override-families'
import { BRAND_SWATCH_GROUPS, BRAND_SWATCH_CSS_VARS } from './brand-swatch-groups'

/** Section heading ids in document order (must match SectionBlock `id`s / sidebar hashes). */
const COLOR_SECTIONS = ['brand', 'semantic', 'chart', 'tailwind'] as const

interface SectionBlockProps {
  id: string
  title: string
  badge?: string
  description?: React.ReactNode
  children: React.ReactNode
}

function SectionBlock({ id, title, badge, description, children }: SectionBlockProps) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader className="border-b">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          {badge && <Badge variant="outline">{badge}</Badge>}
        </div>
        {description && <p className="text-muted-foreground text-sm">{description}</p>}
      </CardHeader>
      <CardContent className="pt-4">{children}</CardContent>
    </Card>
  )
}

type TokenOrigin = 'shadcn-base' | 'override'

interface TokenEntry {
  name: string
  cssVar: string
  origin: TokenOrigin
}

const SEMANTIC_TOKENS: TokenEntry[] = [
  { name: 'background', cssVar: '--background', origin: 'shadcn-base' },
  { name: 'foreground', cssVar: '--foreground', origin: 'shadcn-base' },
  { name: 'card', cssVar: '--card', origin: 'shadcn-base' },
  { name: 'card-foreground', cssVar: '--card-foreground', origin: 'shadcn-base' },
  { name: 'popover', cssVar: '--popover', origin: 'shadcn-base' },
  { name: 'popover-foreground', cssVar: '--popover-foreground', origin: 'shadcn-base' },
  { name: 'primary', cssVar: '--primary', origin: 'shadcn-base' },
  { name: 'primary-foreground', cssVar: '--primary-foreground', origin: 'shadcn-base' },
  { name: 'secondary', cssVar: '--secondary', origin: 'shadcn-base' },
  { name: 'secondary-foreground', cssVar: '--secondary-foreground', origin: 'shadcn-base' },
  { name: 'muted', cssVar: '--muted', origin: 'shadcn-base' },
  { name: 'muted-foreground', cssVar: '--muted-foreground', origin: 'shadcn-base' },
  { name: 'accent', cssVar: '--accent', origin: 'shadcn-base' },
  { name: 'accent-foreground', cssVar: '--accent-foreground', origin: 'shadcn-base' },
  { name: 'destructive', cssVar: '--destructive', origin: 'shadcn-base' },
  { name: 'destructive-foreground', cssVar: '--destructive-foreground', origin: 'override' },
  { name: 'warning', cssVar: '--warning', origin: 'override' },
  { name: 'warning-tint', cssVar: '--warning-tint', origin: 'override' },
  { name: 'warning-border', cssVar: '--warning-border', origin: 'override' },
  { name: 'warning-foreground', cssVar: '--warning-foreground', origin: 'override' },
  { name: 'info', cssVar: '--info', origin: 'override' },
  { name: 'info-tint', cssVar: '--info-tint', origin: 'override' },
  { name: 'info-border', cssVar: '--info-border', origin: 'override' },
  { name: 'info-foreground', cssVar: '--info-foreground', origin: 'override' },
  { name: 'success', cssVar: '--success', origin: 'override' },
  { name: 'success-tint', cssVar: '--success-tint', origin: 'override' },
  { name: 'success-border', cssVar: '--success-border', origin: 'override' },
  { name: 'success-foreground', cssVar: '--success-foreground', origin: 'override' },
  { name: 'border', cssVar: '--border', origin: 'shadcn-base' },
  { name: 'input', cssVar: '--input', origin: 'shadcn-base' },
  { name: 'ring', cssVar: '--ring', origin: 'shadcn-base' },
  { name: 'sidebar', cssVar: '--sidebar', origin: 'shadcn-base' },
  { name: 'sidebar-foreground', cssVar: '--sidebar-foreground', origin: 'shadcn-base' },
  { name: 'sidebar-primary', cssVar: '--sidebar-primary', origin: 'shadcn-base' },
  {
    name: 'sidebar-primary-foreground',
    cssVar: '--sidebar-primary-foreground',
    origin: 'shadcn-base',
  },
  { name: 'sidebar-accent', cssVar: '--sidebar-accent', origin: 'shadcn-base' },
  {
    name: 'sidebar-accent-foreground',
    cssVar: '--sidebar-accent-foreground',
    origin: 'shadcn-base',
  },
  { name: 'sidebar-border', cssVar: '--sidebar-border', origin: 'shadcn-base' },
  { name: 'sidebar-ring', cssVar: '--sidebar-ring', origin: 'shadcn-base' },
]

const CHART_TOKENS: TokenEntry[] = Array.from({ length: 10 }, (_, i) => ({
  name: `chart-${i + 1}`,
  cssVar: `--chart-${i + 1}`,
  origin: 'shadcn-base' as const,
}))

function readCssVar(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim()
}

function toHex(raw: string): string {
  if (!raw) return ''
  try {
    const parsed = parse(raw)
    if (!parsed) return ''
    const gamutMapped = toGamut('rgb', 'oklch')(parsed)
    return formatHex(gamutMapped) ?? ''
  } catch {
    return ''
  }
}

function toHslStr(raw: string): string {
  if (!raw) return ''
  try {
    const parsed = parse(raw)
    if (!parsed) return ''
    const gamutMapped = toGamut('rgb', 'oklch')(parsed)
    return formatHsl(gamutMapped) ?? ''
  } catch {
    return ''
  }
}

function toRgbStr(raw: string): string {
  if (!raw) return ''
  try {
    const parsed = parse(raw)
    if (!parsed) return ''
    const gamutMapped = toGamut('rgb', 'oklch')(parsed)
    return formatRgb(gamutMapped) ?? ''
  } catch {
    return ''
  }
}

function readThemeChromaticVar(family: string, shade: number): string {
  if (typeof document === 'undefined') return ''
  return getComputedStyle(document.documentElement)
    .getPropertyValue(`--color-${family}-${shade}`)
    .trim()
}

type TailwindCopyFormat = 'oklch' | 'hex' | 'hsl' | 'rgb'

const TAILWIND_COPY_FORMATS: TailwindCopyFormat[] = ['oklch', 'hex', 'hsl', 'rgb']

function colorStringForCopy(oklchRaw: string, format: TailwindCopyFormat): string {
  if (!oklchRaw) return ''
  if (format === 'oklch') return oklchRaw
  if (format === 'hex') return toHex(oklchRaw)
  if (format === 'hsl') return toHslStr(oklchRaw)
  return toRgbStr(oklchRaw)
}

function CopyButton({
  value,
  label,
  className,
}: {
  value: string
  label?: string
  className?: string
}) {
  const [copied, setCopied] = React.useState(false)
  const handleCopy = async () => {
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        'text-muted-foreground hover:bg-muted hover:text-foreground max-w-[120px] truncate rounded px-1 py-0.5 text-left font-mono text-[10px] transition-colors',
        className,
      )}
      title={`Copy: ${value}`}
    >
      {copied ? '✓ copied' : (label ?? value)}
    </button>
  )
}

function ColorSwatch({
  label,
  lightValue,
  darkValue,
  origin,
}: {
  label: string
  lightValue: string
  darkValue: string
  origin: TokenOrigin
}) {
  const lightHex = toHex(lightValue)
  const lightHsl = toHslStr(lightValue)
  const darkHex = toHex(darkValue)

  return (
    <div className="bg-card flex items-start gap-3 rounded-lg border p-3">
      <div className="flex shrink-0 gap-1.5">
        <div
          className="size-10 rounded-md border shadow-inner"
          style={{ backgroundColor: lightHex || lightValue || undefined }}
          title="Light"
        />
        <div
          className="size-10 rounded-md border shadow-inner"
          style={{ backgroundColor: darkHex || darkValue || undefined }}
          title="Dark"
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="truncate font-mono text-xs font-medium">{label}</span>
          <Badge variant="outline" className="shrink-0 px-1 py-0 text-[10px]">
            {origin === 'shadcn-base' ? 'base' : 'override'}
          </Badge>
        </div>
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1">
            <span className="text-muted-foreground w-8 shrink-0 text-[10px]">light</span>
            {lightValue && <CopyButton value={lightValue} />}
            {lightHex && <CopyButton value={lightHex} />}
            {lightHsl && <CopyButton value={lightHsl} />}
          </div>
          {darkValue && darkValue !== lightValue && (
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground w-8 shrink-0 text-[10px]">dark</span>
              {darkValue && <CopyButton value={darkValue} />}
              {darkHex && <CopyButton value={darkHex} />}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function TailwindShadeColumn({
  family,
  shade,
  cls,
  copyFormat,
}: {
  family: string
  shade: number
  cls: string
  copyFormat: TailwindCopyFormat
}) {
  const oklch = readThemeChromaticVar(family, shade)
  const toCopy = colorStringForCopy(oklch, copyFormat)
  const [copied, setCopied] = React.useState(false)

  const handleCopy = async () => {
    if (!toCopy) return
    await navigator.clipboard.writeText(toCopy)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div className="border-border bg-muted/15 flex w-14 shrink-0 flex-col items-center gap-0.5 rounded border px-0.5 py-1">
      <button
        type="button"
        disabled={!toCopy}
        onClick={handleCopy}
        aria-label={`Copy ${family}-${shade} as ${copyFormat}`}
        title={toCopy ? `Copy: ${toCopy}` : cls}
        className={cn(
          'focus-visible:outline-ring shrink-0 rounded border transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2',
          toCopy && 'hover:ring-primary/40 cursor-pointer hover:ring-2',
          !toCopy && 'cursor-not-allowed opacity-50',
          copied && 'ring-primary ring-2',
        )}
      >
        <div className={cn('size-9 rounded-sm shadow-inner', cls)} />
      </button>
      <span className="text-muted-foreground text-center font-mono text-[10px] tabular-nums leading-none">
        {shade}
      </span>
    </div>
  )
}

function BrandFlatSwatch({
  name,
  cssVar,
  referenceHex,
  role,
  value,
}: {
  name: string
  cssVar: string
  referenceHex: string
  role: string
  value: string
}) {
  const hex = toHex(value) || referenceHex

  return (
    <div className="bg-card flex items-start gap-3 rounded-lg border p-3">
      <div
        className="size-12 shrink-0 rounded-md border shadow-inner"
        style={{ backgroundColor: hex }}
        title={name}
      />
      <div className="min-w-0 flex-1">
        <div className="mb-0.5 flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-medium">{cssVar}</span>
          <Badge variant="secondary" className="px-1 py-0 text-[10px] font-normal">
            brand
          </Badge>
        </div>
        <p className="text-muted-foreground mb-1.5 text-xs leading-snug">{role}</p>
        <div className="flex flex-wrap items-center gap-1">
          {value && <CopyButton value={value} />}
          {hex && <CopyButton value={hex} label={hex} />}
          <span className="text-muted-foreground font-mono text-[10px]">{referenceHex}</span>
        </div>
      </div>
    </div>
  )
}

function TailwindFamilyRow({
  family,
  copyFormat,
}: {
  family: string
  copyFormat: TailwindCopyFormat
}) {
  const rows = TAILWIND_DEFAULT_SWATCHES[family] ?? []
  const kind = tailwindPaletteFamilyKind(family)
  return (
    <div
      className={cn(
        'hover:bg-muted/25 flex flex-col gap-1.5 px-2 py-2 sm:flex-row sm:items-center sm:gap-3 sm:py-1.5',
        kind === 'brand' && 'border-l-gold border-l-2',
        kind === 'override' && 'border-l-primary border-l-2',
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:w-28">
        <h3 className="text-foreground text-sm font-semibold capitalize leading-none">{family}</h3>
        {kind !== null ? (
          <Badge
            variant="secondary"
            className="px-1 py-0 text-[10px] font-normal leading-none"
            title={
              kind === 'brand'
                ? 'Brand family — no stock Tailwind ramp of this name'
                : 'Stock Tailwind ramp replaced with brand-derived values'
            }
          >
            {kind}
          </Badge>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-row flex-nowrap gap-1 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1.5">
          {rows.map(({ shade, cls }) => (
            <TailwindShadeColumn
              key={shade}
              family={family}
              shade={shade}
              cls={cls}
              copyFormat={copyFormat}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export function ColorsPage() {
  const [lightValues, setLightValues] = React.useState<Record<string, string>>({})
  const [darkValues, setDarkValues] = React.useState<Record<string, string>>({})
  const [brandValues, setBrandValues] = React.useState<Record<string, string>>({})
  const [tailwindCopyFormat, setTailwindCopyFormat] = React.useState<TailwindCopyFormat>('oklch')
  const [tailwindOverridesOnly, setTailwindOverridesOnly] = React.useState(false)

  const visibleTailwindFamilies = React.useMemo(
    () =>
      tailwindOverridesOnly
        ? TAILWIND_SWATCH_FAMILY_ORDER.filter((family) => isTailwindPaletteOverrideFamily(family))
        : TAILWIND_SWATCH_FAMILY_ORDER,
    [tailwindOverridesOnly],
  )

  React.useEffect(() => {
    const root = document.documentElement
    const allTokens = [...SEMANTIC_TOKENS, ...CHART_TOKENS]

    const light: Record<string, string> = {}
    for (const token of allTokens) {
      light[token.cssVar] = readCssVar(root, token.cssVar)
    }
    for (const cssVar of BRAND_SWATCH_CSS_VARS) {
      light[cssVar] = readCssVar(root, cssVar)
    }
    setLightValues(light)
    setBrandValues(Object.fromEntries(BRAND_SWATCH_CSS_VARS.map((v) => [v, light[v] ?? ''])))

    const probeEl = document.createElement('div')
    probeEl.classList.add('dark')
    probeEl.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'
    document.body.appendChild(probeEl)
    const dark: Record<string, string> = {}
    for (const token of allTokens) {
      dark[token.cssVar] = readCssVar(probeEl, token.cssVar) || light[token.cssVar]
    }
    document.body.removeChild(probeEl)
    setDarkValues(dark)
  }, [])

  useSectionScrollSpy(COLOR_SECTIONS)

  return (
    <div className="flex flex-col gap-10 p-4 lg:p-6">
      <PageHeader
        title="Colors"
        description="All design tokens and palettes. Semantic and chart swatches show light (left) and dark (right) values. Click any value to copy."
      />

      <SectionBlock
        id="brand"
        title="Brand palette"
        badge="Brand Guide v2.0"
        description="Flat brand tokens from the Arrow Audiology Brand Guide — Golden Treasure, Nightfall, Green Suede, semantic states, and warm surfaces. Use these for UI meaning; use the Tailwind ramps below for shade scales."
      >
        <div className="flex flex-col gap-8">
          {BRAND_SWATCH_GROUPS.map((group) => (
            <div key={group.id} className="flex flex-col gap-3">
              <div>
                <h3 className="text-h3 scroll-mt-20" id={`brand-${group.id}`}>
                  {group.label}
                </h3>
                <p className="text-muted-foreground mt-1 text-sm">{group.description}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {group.tokens.map((token) => (
                  <BrandFlatSwatch
                    key={token.cssVar}
                    name={token.name}
                    cssVar={token.cssVar}
                    referenceHex={token.referenceHex}
                    role={token.role}
                    value={brandValues[token.cssVar] ?? ''}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionBlock>

      <SectionBlock id="semantic" title="Semantic Tokens" badge="shadcn base">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {SEMANTIC_TOKENS.map((token) => (
            <ColorSwatch
              key={token.cssVar}
              label={token.cssVar}
              lightValue={lightValues[token.cssVar] ?? ''}
              darkValue={darkValues[token.cssVar] ?? lightValues[token.cssVar] ?? ''}
              origin={token.origin}
            />
          ))}
        </div>
      </SectionBlock>

      <SectionBlock
        id="chart"
        title="Chart Colors"
        badge="shadcn base"
        description={
          <>
            Ten chart tokens mapped via{' '}
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">--chart-1</code>–
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">--chart-10</code>. Used
            by Recharts via{' '}
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">--color-chart-*</code>{' '}
            utilities.
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {CHART_TOKENS.map((token) => (
            <ColorSwatch
              key={token.cssVar}
              label={token.cssVar}
              lightValue={lightValues[token.cssVar] ?? ''}
              darkValue={darkValues[token.cssVar] ?? lightValues[token.cssVar] ?? ''}
              origin={token.origin}
            />
          ))}
        </div>
      </SectionBlock>

      <SectionBlock
        id="tailwind"
        title="Tailwind palette"
        badge="defaults + overrides"
        description={
          <>
            Ramps come from Tailwind v4 (
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
              {'@import "tailwindcss"'}
            </code>
            ), except for seven families defined in{' '}
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
              packages/core-ui/src/styles/globals.css
            </code>{' '}
            as OKLCH ramps anchored on Brand Guide hex values. Rows badged{' '}
            <span className="font-medium">brand</span> — <span className="font-medium">gold</span>,{' '}
            <span className="font-medium">night</span>, <span className="font-medium">forest</span>{' '}
            — have no stock Tailwind equivalent. Rows badged{' '}
            <span className="font-medium">override</span> —{' '}
            <span className="font-medium">amber</span> (warning),{' '}
            <span className="font-medium">red</span> (danger), and{' '}
            <span className="font-medium">pink</span> / <span className="font-medium">violet</span>{' '}
            (non-valence pairs) — replace a Tailwind ramp, so{' '}
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">bg-red-500</code>{' '}
            renders Danger rather than Tailwind red. Every unbadged family is stock Tailwind and
            off-palette. Values resolve from{' '}
            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
              {'--color-{family}-{shade}'}
            </code>
            . Pick a copy format, then click a swatch to copy it.
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <div className="bg-muted/30 flex flex-col gap-2 rounded-md border px-2.5 py-2 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-6 lg:gap-y-2">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2">
              <span className="text-muted-foreground shrink-0 text-xs font-medium">
                Copy format
              </span>
              <RadioGroup
                value={tailwindCopyFormat}
                onValueChange={(v) => setTailwindCopyFormat(v as TailwindCopyFormat)}
                className="flex flex-row flex-wrap gap-x-5 gap-y-2"
              >
                {TAILWIND_COPY_FORMATS.map((fmt) => (
                  <div key={fmt} className="flex items-center gap-2">
                    <RadioGroupItem value={fmt} id={`tailwind-copy-${fmt}`} />
                    <Label htmlFor={`tailwind-copy-${fmt}`} className="font-normal capitalize">
                      {fmt}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </div>
            <div className="border-border flex items-center gap-2 border-t pt-2 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <Checkbox
                id="tailwind-overrides-only"
                checked={tailwindOverridesOnly}
                onCheckedChange={(v) => setTailwindOverridesOnly(v === true)}
              />
              <Label
                htmlFor="tailwind-overrides-only"
                className="text-muted-foreground text-xs font-normal"
              >
                Brand + overrides only
              </Label>
            </div>
          </div>
          <div className="divide-border divide-y rounded-md border">
            {visibleTailwindFamilies.map((family) => (
              <TailwindFamilyRow key={family} family={family} copyFormat={tailwindCopyFormat} />
            ))}
          </div>
        </div>
      </SectionBlock>
    </div>
  )
}
