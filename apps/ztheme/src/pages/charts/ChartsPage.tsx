import * as React from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  PieChart,
  Pie,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  RadialBar,
  RadialBarChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@quiver/core-ui/components/ui/chart'
import { PageHeader } from '../../components/PageHeader'
import { useSectionScrollSpy } from '../../hooks/useSectionScrollSpy'

/** Section heading ids in document order (must match ChartSection `id`s). */
const CHART_SECTIONS = [
  'area',
  'area-multi',
  'bar',
  'line',
  'pie',
  'radar',
  'radial',
  'families',
] as const

/** Sidebar only has “Area Charts” → #area; keep that hash for the multi-series block. */
function hashForChartSection(sectionId: string): string {
  return sectionId === 'area-multi' ? 'area' : sectionId
}

// ── Shared data ───────────────────────────────────────────────────────────────

const monthlyData = [
  { month: 'Jan', desktop: 186, mobile: 80, tablet: 120, tv: 95, watch: 45 },
  { month: 'Feb', desktop: 305, mobile: 200, tablet: 150, tv: 130, watch: 60 },
  { month: 'Mar', desktop: 237, mobile: 120, tablet: 180, tv: 110, watch: 55 },
  { month: 'Apr', desktop: 273, mobile: 190, tablet: 210, tv: 160, watch: 70 },
  { month: 'May', desktop: 209, mobile: 130, tablet: 160, tv: 140, watch: 65 },
  { month: 'Jun', desktop: 314, mobile: 240, tablet: 200, tv: 180, watch: 85 },
  { month: 'Jul', desktop: 267, mobile: 180, tablet: 140, tv: 155, watch: 75 },
  { month: 'Aug', desktop: 390, mobile: 290, tablet: 230, tv: 210, watch: 95 },
  { month: 'Sep', desktop: 180, mobile: 110, tablet: 95, tv: 85, watch: 40 },
  { month: 'Oct', desktop: 420, mobile: 310, tablet: 250, tv: 220, watch: 100 },
  { month: 'Nov', desktop: 350, mobile: 260, tablet: 200, tv: 185, watch: 88 },
  { month: 'Dec', desktop: 480, mobile: 370, tablet: 290, tv: 260, watch: 115 },
]

const singleConfig = {
  desktop: { label: 'Desktop', color: 'var(--primary)' },
} satisfies ChartConfig

const dualConfig = {
  desktop: { label: 'Desktop', color: 'var(--chart-1)' },
  mobile: { label: 'Mobile', color: 'var(--chart-2)' },
} satisfies ChartConfig

const tripleConfig = {
  desktop: { label: 'Desktop', color: 'var(--chart-1)' },
  mobile: { label: 'Mobile', color: 'var(--chart-2)' },
  tablet: { label: 'Tablet', color: 'var(--chart-3)' },
} satisfies ChartConfig

// chart-1..5 (warm: amber → orange → yellow → gold → dark-amber)
const fiveWarmConfig = {
  desktop: { label: 'Desktop', color: 'var(--chart-1)' },
  mobile: { label: 'Mobile', color: 'var(--chart-2)' },
  tablet: { label: 'Tablet', color: 'var(--chart-3)' },
  tv: { label: 'TV', color: 'var(--chart-4)' },
  watch: { label: 'Watch', color: 'var(--chart-5)' },
} satisfies ChartConfig

// chart-6..10 (cool: teal, fuchsia, green, sky, purple)
const fiveCoolConfig = {
  desktop: { label: 'Desktop', color: 'var(--chart-6)' },
  mobile: { label: 'Mobile', color: 'var(--chart-7)' },
  tablet: { label: 'Tablet', color: 'var(--chart-8)' },
  tv: { label: 'TV', color: 'var(--chart-9)' },
  watch: { label: 'Watch', color: 'var(--chart-10)' },
} satisfies ChartConfig

const ALL_CHART_COLORS = Array.from({ length: 10 }, (_, i) => `var(--chart-${i + 1})`)

// ── Palette-family monochromatic configs ──────────────────────────────────────
// Each uses 5 shades of a single palette family (light → dark).
// Keys reuse desktop/mobile/tablet/tv/watch so they share monthlyData.
const FAMILY_SHADES = [300, 400, 500, 700, 900] as const

function familyConfig(family: string): ChartConfig {
  return {
    desktop: {
      label: `${family} ${FAMILY_SHADES[0]}`,
      color: `var(--color-${family}-${FAMILY_SHADES[0]})`,
    },
    mobile: {
      label: `${family} ${FAMILY_SHADES[1]}`,
      color: `var(--color-${family}-${FAMILY_SHADES[1]})`,
    },
    tablet: {
      label: `${family} ${FAMILY_SHADES[2]}`,
      color: `var(--color-${family}-${FAMILY_SHADES[2]})`,
    },
    tv: {
      label: `${family} ${FAMILY_SHADES[3]}`,
      color: `var(--color-${family}-${FAMILY_SHADES[3]})`,
    },
    watch: {
      label: `${family} ${FAMILY_SHADES[4]}`,
      color: `var(--color-${family}-${FAMILY_SHADES[4]})`,
    },
  }
}

const tealConfig = familyConfig('teal')
const greenConfig = familyConfig('green')
const skyConfig = familyConfig('sky')
const purpleConfig = familyConfig('purple')
const fuchsiaConfig = familyConfig('fuchsia')
const redConfig = familyConfig('red')
const orangeConfig = familyConfig('orange')
const blueConfig = familyConfig('blue')

// ── Bar chart data ────────────────────────────────────────────────────────────

const barNegativeData = [
  { month: 'Jan', value: 186 },
  { month: 'Feb', value: -120 },
  { month: 'Mar', value: 237 },
  { month: 'Apr', value: -80 },
  { month: 'May', value: 209 },
  { month: 'Jun', value: -60 },
  { month: 'Jul', value: 267 },
  { month: 'Aug', value: -150 },
  { month: 'Sep', value: 180 },
  { month: 'Oct', value: -90 },
  { month: 'Nov', value: 350 },
  { month: 'Dec', value: 480 },
]

const negativeConfig = {
  value: { label: 'Value', color: 'var(--chart-1)' },
} satisfies ChartConfig

// ── Pie chart data ────────────────────────────────────────────────────────────

const browserData = [
  { browser: 'Chrome', visitors: 275 },
  { browser: 'Safari', visitors: 200 },
  { browser: 'Firefox', visitors: 187 },
  { browser: 'Edge', visitors: 173 },
  { browser: 'Other', visitors: 90 },
]

const browserConfig = {
  Chrome: { label: 'Chrome', color: 'var(--chart-1)' },
  Safari: { label: 'Safari', color: 'var(--chart-2)' },
  Firefox: { label: 'Firefox', color: 'var(--chart-3)' },
  Edge: { label: 'Edge', color: 'var(--chart-4)' },
  Other: { label: 'Other', color: 'var(--chart-5)' },
} satisfies ChartConfig

// Same 5 browsers re-coloured with cool palette (chart-6..10)
const coolBrowserConfig = {
  Chrome: { label: 'Chrome', color: 'var(--chart-6)' },
  Safari: { label: 'Safari', color: 'var(--chart-7)' },
  Firefox: { label: 'Firefox', color: 'var(--chart-8)' },
  Edge: { label: 'Edge', color: 'var(--chart-9)' },
  Other: { label: 'Other', color: 'var(--chart-10)' },
} satisfies ChartConfig

const PIE_COLORS = Array.from({ length: 5 }, (_, i) => `var(--chart-${i + 1})`)
const PIE_COOL_COLORS = Array.from({ length: 5 }, (_, i) => `var(--chart-${i + 6})`)
const PIE_ALL_COLORS = Array.from({ length: 10 }, (_, i) => `var(--chart-${i + 1})`)

const tenSegmentData = [
  { browser: 'Chrome', visitors: 275 },
  { browser: 'Safari', visitors: 200 },
  { browser: 'Firefox', visitors: 187 },
  { browser: 'Edge', visitors: 173 },
  { browser: 'Opera', visitors: 120 },
  { browser: 'Brave', visitors: 105 },
  { browser: 'Samsung', visitors: 90 },
  { browser: 'UC', visitors: 60 },
  { browser: 'Vivaldi', visitors: 45 },
  { browser: 'Other', visitors: 30 },
]

const tenSegmentConfig = Object.fromEntries(
  tenSegmentData.map((d, i) => [d.browser, { label: d.browser, color: `var(--chart-${i + 1})` }]),
) as ChartConfig

// ── Radar chart data ──────────────────────────────────────────────────────────

const radarData = [
  { skill: 'Speed', desktop: 80, mobile: 65 },
  { skill: 'Power', desktop: 98, mobile: 72 },
  { skill: 'Range', desktop: 86, mobile: 90 },
  { skill: 'Precision', desktop: 99, mobile: 55 },
  { skill: 'Weight', desktop: 40, mobile: 85 },
  { skill: 'Efficiency', desktop: 74, mobile: 88 },
]

// ── Radial chart data ─────────────────────────────────────────────────────────

const radialData = [
  { name: 'Chrome', visitors: 275, fill: 'var(--chart-1)' },
  { name: 'Safari', visitors: 200, fill: 'var(--chart-2)' },
  { name: 'Firefox', visitors: 187, fill: 'var(--chart-3)' },
  { name: 'Edge', visitors: 173, fill: 'var(--chart-4)' },
  { name: 'Other', visitors: 90, fill: 'var(--chart-5)' },
]

const radialConfig = {
  visitors: { label: 'Visitors' },
  Chrome: { label: 'Chrome', color: 'var(--chart-1)' },
  Safari: { label: 'Safari', color: 'var(--chart-2)' },
  Firefox: { label: 'Firefox', color: 'var(--chart-3)' },
  Edge: { label: 'Edge', color: 'var(--chart-4)' },
  Other: { label: 'Other', color: 'var(--chart-5)' },
} satisfies ChartConfig

const tenRadialData = tenSegmentData.map((d, i) => ({
  name: d.browser,
  visitors: d.visitors,
  fill: `var(--chart-${i + 1})`,
}))

const tenRadialConfig = {
  visitors: { label: 'Visitors' },
  ...Object.fromEntries(
    tenSegmentData.map((d, i) => [d.browser, { label: d.browser, color: `var(--chart-${i + 1})` }]),
  ),
} as ChartConfig

// ── Layout helpers ────────────────────────────────────────────────────────────

function ChartSection({
  id,
  title,
  children,
}: {
  id?: string
  title: string
  children: React.ReactNode
}) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader className="border-b">
        <h2 className="text-lg font-semibold">{title}</h2>
      </CardHeader>
      <CardContent className="pt-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
      </CardContent>
    </Card>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function ChartsPage() {
  useSectionScrollSpy(CHART_SECTIONS, { hashForSection: hashForChartSection })

  return (
    <div className="flex flex-col gap-10 p-4 lg:p-6">
      <PageHeader
        title="Charts"
        description="Chart variants using Recharts + shadcn chart tokens."
      />

      {/* ── AREA CHARTS ──────────────────────────────────────────────────── */}
      <ChartSection id="area" title="Area Charts — Single Series">
        {/* Default (natural) */}
        <Card>
          <CardHeader>
            <CardTitle>Default</CardTitle>
            <CardDescription>Natural curve, gradient fill</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData}>
                <defs>
                  <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-desktop)" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="var(--color-desktop)" stopOpacity={0.1} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  dataKey="desktop"
                  type="natural"
                  fill="url(#g1)"
                  stroke="var(--color-desktop)"
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Linear */}
        <Card>
          <CardHeader>
            <CardTitle>Linear</CardTitle>
            <CardDescription>Linear interpolation</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData}>
                <defs>
                  <linearGradient id="g2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-desktop)" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="var(--color-desktop)" stopOpacity={0.1} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  dataKey="desktop"
                  type="linear"
                  fill="url(#g2)"
                  stroke="var(--color-desktop)"
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Step */}
        <Card>
          <CardHeader>
            <CardTitle>Step</CardTitle>
            <CardDescription>Step interpolation</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData}>
                <defs>
                  <linearGradient id="g3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-desktop)" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="var(--color-desktop)" stopOpacity={0.1} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area dataKey="desktop" type="step" fill="url(#g3)" stroke="var(--color-desktop)" />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>

      <ChartSection id="area-multi" title="Area Charts — Multi Series">
        {/* Stacked */}
        <Card>
          <CardHeader>
            <CardTitle>Stacked</CardTitle>
            <CardDescription>Two series stacked</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={dualConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData}>
                <defs>
                  <linearGradient id="gs1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-desktop)" stopOpacity={0.6} />
                    <stop offset="95%" stopColor="var(--color-desktop)" stopOpacity={0.1} />
                  </linearGradient>
                  <linearGradient id="gs2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-mobile)" stopOpacity={0.6} />
                    <stop offset="95%" stopColor="var(--color-mobile)" stopOpacity={0.1} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  dataKey="mobile"
                  type="natural"
                  fill="url(#gs2)"
                  stroke="var(--color-mobile)"
                  stackId="a"
                />
                <Area
                  dataKey="desktop"
                  type="natural"
                  fill="url(#gs1)"
                  stroke="var(--color-desktop)"
                  stackId="a"
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Stacked Expanded (100%) */}
        <Card>
          <CardHeader>
            <CardTitle>Stacked Expanded</CardTitle>
            <CardDescription>100% stacked (expand)</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={dualConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData} stackOffset="expand">
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis
                  tickFormatter={(v) => `${(v * 100).toFixed(0)}%`}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  dataKey="mobile"
                  type="natural"
                  fill="var(--color-mobile)"
                  stroke="var(--color-mobile)"
                  fillOpacity={0.6}
                  stackId="a"
                />
                <Area
                  dataKey="desktop"
                  type="natural"
                  fill="var(--color-desktop)"
                  stroke="var(--color-desktop)"
                  fillOpacity={0.6}
                  stackId="a"
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Three series */}
        <Card>
          <CardHeader>
            <CardTitle>Three Series</CardTitle>
            <CardDescription>Desktop, mobile, tablet</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={tripleConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData}>
                <defs>
                  <linearGradient id="gt1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-desktop)" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="var(--color-desktop)" stopOpacity={0.05} />
                  </linearGradient>
                  <linearGradient id="gt2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-mobile)" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="var(--color-mobile)" stopOpacity={0.05} />
                  </linearGradient>
                  <linearGradient id="gt3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-tablet)" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="var(--color-tablet)" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  dataKey="tablet"
                  type="natural"
                  fill="url(#gt3)"
                  stroke="var(--color-tablet)"
                />
                <Area
                  dataKey="mobile"
                  type="natural"
                  fill="url(#gt2)"
                  stroke="var(--color-mobile)"
                />
                <Area
                  dataKey="desktop"
                  type="natural"
                  fill="url(#gt1)"
                  stroke="var(--color-desktop)"
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Five Warm — chart-1..5 stacked */}
        <Card>
          <CardHeader>
            <CardTitle>Five Warm</CardTitle>
            <CardDescription>Stacked — chart-1 through chart-5</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={fiveWarmConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Area
                  dataKey="watch"
                  type="natural"
                  fill="var(--color-watch)"
                  stroke="var(--color-watch)"
                  fillOpacity={0.5}
                  stackId="a"
                />
                <Area
                  dataKey="tv"
                  type="natural"
                  fill="var(--color-tv)"
                  stroke="var(--color-tv)"
                  fillOpacity={0.5}
                  stackId="a"
                />
                <Area
                  dataKey="tablet"
                  type="natural"
                  fill="var(--color-tablet)"
                  stroke="var(--color-tablet)"
                  fillOpacity={0.5}
                  stackId="a"
                />
                <Area
                  dataKey="mobile"
                  type="natural"
                  fill="var(--color-mobile)"
                  stroke="var(--color-mobile)"
                  fillOpacity={0.5}
                  stackId="a"
                />
                <Area
                  dataKey="desktop"
                  type="natural"
                  fill="var(--color-desktop)"
                  stroke="var(--color-desktop)"
                  fillOpacity={0.5}
                  stackId="a"
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Five Cool — chart-6..10 overlapping */}
        <Card>
          <CardHeader>
            <CardTitle>Five Cool</CardTitle>
            <CardDescription>Overlapping — chart-6 through chart-10</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={fiveCoolConfig} className="h-[200px] w-full">
              <AreaChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Area
                  dataKey="watch"
                  type="natural"
                  fill="var(--color-watch)"
                  stroke="var(--color-watch)"
                  fillOpacity={0.25}
                />
                <Area
                  dataKey="tv"
                  type="natural"
                  fill="var(--color-tv)"
                  stroke="var(--color-tv)"
                  fillOpacity={0.25}
                />
                <Area
                  dataKey="tablet"
                  type="natural"
                  fill="var(--color-tablet)"
                  stroke="var(--color-tablet)"
                  fillOpacity={0.25}
                />
                <Area
                  dataKey="mobile"
                  type="natural"
                  fill="var(--color-mobile)"
                  stroke="var(--color-mobile)"
                  fillOpacity={0.25}
                />
                <Area
                  dataKey="desktop"
                  type="natural"
                  fill="var(--color-desktop)"
                  stroke="var(--color-desktop)"
                  fillOpacity={0.25}
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>

      {/* ── BAR CHARTS ───────────────────────────────────────────────────── */}
      <ChartSection id="bar" title="Bar Charts">
        {/* Default */}
        <Card>
          <CardHeader>
            <CardTitle>Default</CardTitle>
            <CardDescription>Vertical bars, single series</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <BarChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="desktop" fill="var(--color-desktop)" radius={4} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Horizontal */}
        <Card>
          <CardHeader>
            <CardTitle>Horizontal</CardTitle>
            <CardDescription>Horizontal bar layout</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <BarChart data={monthlyData.slice(0, 6)} layout="vertical">
                <CartesianGrid horizontal={false} />
                <XAxis type="number" tickLine={false} axisLine={false} />
                <YAxis
                  dataKey="month"
                  type="category"
                  tickLine={false}
                  axisLine={false}
                  width={30}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="desktop" fill="var(--color-desktop)" radius={4} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Multiple */}
        <Card>
          <CardHeader>
            <CardTitle>Multiple</CardTitle>
            <CardDescription>Two series side-by-side</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={dualConfig} className="h-[200px] w-full">
              <BarChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="desktop" fill="var(--color-desktop)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="mobile" fill="var(--color-mobile)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Stacked */}
        <Card>
          <CardHeader>
            <CardTitle>Stacked</CardTitle>
            <CardDescription>Two series stacked</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={dualConfig} className="h-[200px] w-full">
              <BarChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="mobile" fill="var(--color-mobile)" stackId="a" />
                <Bar
                  dataKey="desktop"
                  fill="var(--color-desktop)"
                  stackId="a"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Negative */}
        <Card>
          <CardHeader>
            <CardTitle>Negative</CardTitle>
            <CardDescription>Bars with negative values</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={negativeConfig} className="h-[200px] w-full">
              <BarChart data={barNegativeData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ReferenceLine y={0} stroke="var(--border)" />
                <Bar dataKey="value" radius={4} fill="var(--color-value)" fillOpacity={0.8} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Rainbow — each bar gets a successive chart color */}
        <Card>
          <CardHeader>
            <CardTitle>Rainbow</CardTitle>
            <CardDescription>Each bar cycles through all 10 chart colors</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={{ desktop: { label: 'Desktop' } }} className="h-[200px] w-full">
              <BarChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="desktop" radius={4}>
                  {monthlyData.map((_, i) => (
                    <Cell key={i} fill={ALL_CHART_COLORS[i % ALL_CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Five Warm grouped */}
        <Card>
          <CardHeader>
            <CardTitle>Five Warm</CardTitle>
            <CardDescription>Grouped — chart-1 through chart-5</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={fiveWarmConfig} className="h-[200px] w-full">
              <BarChart data={monthlyData.slice(0, 6)}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="desktop" fill="var(--color-desktop)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="mobile" fill="var(--color-mobile)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="tablet" fill="var(--color-tablet)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="tv" fill="var(--color-tv)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="watch" fill="var(--color-watch)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Five Cool grouped */}
        <Card>
          <CardHeader>
            <CardTitle>Five Cool</CardTitle>
            <CardDescription>Grouped — chart-6 through chart-10</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={fiveCoolConfig} className="h-[200px] w-full">
              <BarChart data={monthlyData.slice(0, 6)}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="desktop" fill="var(--color-desktop)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="mobile" fill="var(--color-mobile)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="tablet" fill="var(--color-tablet)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="tv" fill="var(--color-tv)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="watch" fill="var(--color-watch)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>

      {/* ── LINE CHARTS ──────────────────────────────────────────────────── */}
      <ChartSection id="line" title="Line Charts">
        {/* Default */}
        <Card>
          <CardHeader>
            <CardTitle>Default</CardTitle>
            <CardDescription>Natural curve with dots</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <LineChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                  dataKey="desktop"
                  type="natural"
                  stroke="var(--color-desktop)"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Linear */}
        <Card>
          <CardHeader>
            <CardTitle>Linear</CardTitle>
            <CardDescription>Linear interpolation</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <LineChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                  dataKey="desktop"
                  type="linear"
                  stroke="var(--color-desktop)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Step */}
        <Card>
          <CardHeader>
            <CardTitle>Step</CardTitle>
            <CardDescription>Step interpolation</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={singleConfig} className="h-[200px] w-full">
              <LineChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                  dataKey="desktop"
                  type="step"
                  stroke="var(--color-desktop)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Multiple */}
        <Card>
          <CardHeader>
            <CardTitle>Multiple</CardTitle>
            <CardDescription>Desktop and mobile series</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={dualConfig} className="h-[200px] w-full">
              <LineChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                  dataKey="desktop"
                  type="natural"
                  stroke="var(--color-desktop)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="mobile"
                  type="natural"
                  stroke="var(--color-mobile)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Dots only */}
        <Card>
          <CardHeader>
            <CardTitle>Dots Only</CardTitle>
            <CardDescription>Points without connecting line</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={dualConfig} className="h-[200px] w-full">
              <LineChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                  dataKey="desktop"
                  type="natural"
                  stroke="var(--color-desktop)"
                  strokeWidth={0}
                  dot={{ r: 4, fill: 'var(--color-desktop)' }}
                  activeDot={{ r: 6 }}
                />
                <Line
                  dataKey="mobile"
                  type="natural"
                  stroke="var(--color-mobile)"
                  strokeWidth={0}
                  dot={{ r: 4, fill: 'var(--color-mobile)' }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Five Warm lines */}
        <Card>
          <CardHeader>
            <CardTitle>Five Warm</CardTitle>
            <CardDescription>Lines — chart-1 through chart-5</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={fiveWarmConfig} className="h-[200px] w-full">
              <LineChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Line
                  dataKey="desktop"
                  type="natural"
                  stroke="var(--color-desktop)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="mobile"
                  type="natural"
                  stroke="var(--color-mobile)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="tablet"
                  type="natural"
                  stroke="var(--color-tablet)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="tv"
                  type="natural"
                  stroke="var(--color-tv)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="watch"
                  type="natural"
                  stroke="var(--color-watch)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Five Cool lines */}
        <Card>
          <CardHeader>
            <CardTitle>Five Cool</CardTitle>
            <CardDescription>Lines — chart-6 through chart-10</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={fiveCoolConfig} className="h-[200px] w-full">
              <LineChart data={monthlyData}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Line
                  dataKey="desktop"
                  type="natural"
                  stroke="var(--color-desktop)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="mobile"
                  type="natural"
                  stroke="var(--color-mobile)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="tablet"
                  type="natural"
                  stroke="var(--color-tablet)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="tv"
                  type="natural"
                  stroke="var(--color-tv)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  dataKey="watch"
                  type="natural"
                  stroke="var(--color-watch)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>

      {/* ── PIE CHARTS ───────────────────────────────────────────────────── */}
      <ChartSection id="pie" title="Pie Charts">
        {/* Donut */}
        <Card>
          <CardHeader>
            <CardTitle>Donut</CardTitle>
            <CardDescription>Inner radius cutout</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={browserConfig} className="h-[200px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="browser" />} />
                <Pie
                  data={browserData}
                  dataKey="visitors"
                  nameKey="browser"
                  innerRadius={50}
                  outerRadius={80}
                >
                  {browserData.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Simple (filled) */}
        <Card>
          <CardHeader>
            <CardTitle>Simple</CardTitle>
            <CardDescription>Filled pie, no cutout</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={browserConfig} className="h-[200px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="browser" />} />
                <Pie data={browserData} dataKey="visitors" nameKey="browser" outerRadius={80}>
                  {browserData.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Label */}
        <Card>
          <CardHeader>
            <CardTitle>Label</CardTitle>
            <CardDescription>Percentage labels on slices</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={browserConfig} className="h-[200px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="browser" />} />
                <Pie
                  data={browserData}
                  dataKey="visitors"
                  nameKey="browser"
                  innerRadius={45}
                  outerRadius={75}
                  label={({ percent }) => `${((percent ?? 0) * 100).toFixed(0)}%`}
                  labelLine={false}
                >
                  {browserData.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Legend */}
        <Card>
          <CardHeader>
            <CardTitle>Legend</CardTitle>
            <CardDescription>Donut with chart legend</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={browserConfig} className="h-[220px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="browser" />} />
                <Pie
                  data={browserData}
                  dataKey="visitors"
                  nameKey="browser"
                  innerRadius={45}
                  outerRadius={70}
                >
                  {browserData.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <ChartLegend content={<ChartLegendContent nameKey="browser" />} />
              </PieChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Cool palette donut */}
        <Card>
          <CardHeader>
            <CardTitle>Cool Palette</CardTitle>
            <CardDescription>Donut — chart-6 through chart-10</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={coolBrowserConfig} className="h-[220px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="browser" />} />
                <Pie
                  data={browserData}
                  dataKey="visitors"
                  nameKey="browser"
                  innerRadius={45}
                  outerRadius={70}
                >
                  {browserData.map((_, i) => (
                    <Cell key={i} fill={PIE_COOL_COLORS[i % PIE_COOL_COLORS.length]} />
                  ))}
                </Pie>
                <ChartLegend content={<ChartLegendContent nameKey="browser" />} />
              </PieChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Full spectrum — all 10 */}
        <Card>
          <CardHeader>
            <CardTitle>Full Spectrum</CardTitle>
            <CardDescription>10 segments — all chart colors</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={tenSegmentConfig} className="h-[220px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="browser" />} />
                <Pie
                  data={tenSegmentData}
                  dataKey="visitors"
                  nameKey="browser"
                  innerRadius={45}
                  outerRadius={70}
                >
                  {tenSegmentData.map((_, i) => (
                    <Cell key={i} fill={PIE_ALL_COLORS[i % PIE_ALL_COLORS.length]} />
                  ))}
                </Pie>
                <ChartLegend content={<ChartLegendContent nameKey="browser" />} />
              </PieChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>

      {/* ── RADAR CHARTS ─────────────────────────────────────────────────── */}
      <ChartSection id="radar" title="Radar Charts">
        {/* Default */}
        <Card>
          <CardHeader>
            <CardTitle>Default</CardTitle>
            <CardDescription>Single series radar</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={singleConfig} className="h-[250px] w-full">
              <RadarChart data={radarData}>
                <PolarGrid />
                <PolarAngleAxis dataKey="skill" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Radar
                  dataKey="desktop"
                  stroke="var(--color-desktop)"
                  fill="var(--color-desktop)"
                  fillOpacity={0.3}
                />
              </RadarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Multiple */}
        <Card>
          <CardHeader>
            <CardTitle>Multiple</CardTitle>
            <CardDescription>Two overlapping series</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={dualConfig} className="h-[250px] w-full">
              <RadarChart data={radarData}>
                <PolarGrid />
                <PolarAngleAxis dataKey="skill" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Radar
                  dataKey="desktop"
                  stroke="var(--color-desktop)"
                  fill="var(--color-desktop)"
                  fillOpacity={0.3}
                />
                <Radar
                  dataKey="mobile"
                  stroke="var(--color-mobile)"
                  fill="var(--color-mobile)"
                  fillOpacity={0.3}
                />
              </RadarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Cool palette */}
        <Card>
          <CardHeader>
            <CardTitle>Cool Palette</CardTitle>
            <CardDescription>Two series — chart-6 and chart-7</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={fiveCoolConfig} className="h-[250px] w-full">
              <RadarChart data={radarData}>
                <PolarGrid />
                <PolarAngleAxis dataKey="skill" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Radar
                  dataKey="desktop"
                  stroke="var(--color-desktop)"
                  fill="var(--color-desktop)"
                  fillOpacity={0.3}
                />
                <Radar
                  dataKey="mobile"
                  stroke="var(--color-mobile)"
                  fill="var(--color-mobile)"
                  fillOpacity={0.3}
                />
              </RadarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Five Warm */}
        <Card>
          <CardHeader>
            <CardTitle>Five Warm</CardTitle>
            <CardDescription>Five overlapping series — chart-1..5</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={fiveWarmConfig} className="h-[250px] w-full">
              <RadarChart data={radarData}>
                <PolarGrid />
                <PolarAngleAxis dataKey="skill" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Radar
                  dataKey="desktop"
                  stroke="var(--color-desktop)"
                  fill="var(--color-desktop)"
                  fillOpacity={0.2}
                />
                <Radar
                  dataKey="mobile"
                  stroke="var(--color-mobile)"
                  fill="var(--color-mobile)"
                  fillOpacity={0.2}
                />
                <Radar
                  dataKey="tablet"
                  stroke="var(--color-tablet)"
                  fill="var(--color-tablet)"
                  fillOpacity={0.2}
                />
                <Radar
                  dataKey="tv"
                  stroke="var(--color-tv)"
                  fill="var(--color-tv)"
                  fillOpacity={0.2}
                />
                <Radar
                  dataKey="watch"
                  stroke="var(--color-watch)"
                  fill="var(--color-watch)"
                  fillOpacity={0.2}
                />
              </RadarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>

      {/* ── RADIAL CHARTS ────────────────────────────────────────────────── */}
      <ChartSection id="radial" title="Radial Charts">
        {/* Default */}
        <Card>
          <CardHeader>
            <CardTitle>Default</CardTitle>
            <CardDescription>Single radial bar</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={radialConfig} className="h-[250px] w-full">
              <RadialBarChart
                data={radialData}
                innerRadius={30}
                outerRadius={110}
                startAngle={-90}
                endAngle={270}
              >
                <ChartTooltip content={<ChartTooltipContent nameKey="name" />} />
                <RadialBar dataKey="visitors" background />
              </RadialBarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Stacked / legend */}
        <Card>
          <CardHeader>
            <CardTitle>Stacked</CardTitle>
            <CardDescription>Multiple bars with legend</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={radialConfig} className="h-[250px] w-full">
              <RadialBarChart data={radialData} innerRadius={30} outerRadius={110}>
                <ChartTooltip content={<ChartTooltipContent nameKey="name" />} />
                <RadialBar dataKey="visitors" background />
                <ChartLegend content={<ChartLegendContent nameKey="name" />} />
              </RadialBarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Full Spectrum — all 10 chart colors */}
        <Card>
          <CardHeader>
            <CardTitle>Full Spectrum</CardTitle>
            <CardDescription>10 bars — all chart colors</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-center">
            <ChartContainer config={tenRadialConfig} className="h-[250px] w-full">
              <RadialBarChart data={tenRadialData} innerRadius={20} outerRadius={110}>
                <ChartTooltip content={<ChartTooltipContent nameKey="name" />} />
                <RadialBar dataKey="visitors" background />
                <ChartLegend content={<ChartLegendContent nameKey="name" />} />
              </RadialBarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>

      {/* ── COLOR FAMILIES ───────────────────────────────────────────────── */}
      <ChartSection id="families" title="Color Families">
        {(
          [
            { label: 'Teal', config: tealConfig },
            { label: 'Green', config: greenConfig },
            { label: 'Sky', config: skyConfig },
            { label: 'Blue', config: blueConfig },
            { label: 'Purple', config: purpleConfig },
            { label: 'Fuchsia', config: fuchsiaConfig },
            { label: 'Red', config: redConfig },
            { label: 'Orange', config: orangeConfig },
          ] as const
        ).map(({ label, config }) => (
          <Card key={label}>
            <CardHeader>
              <CardTitle>{label}</CardTitle>
              <CardDescription>Five shades — 300 · 400 · 500 · 700 · 900</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={config} className="h-[200px] w-full">
                <LineChart data={monthlyData}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Line
                    dataKey="desktop"
                    type="natural"
                    stroke="var(--color-desktop)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    dataKey="mobile"
                    type="natural"
                    stroke="var(--color-mobile)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    dataKey="tablet"
                    type="natural"
                    stroke="var(--color-tablet)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    dataKey="tv"
                    type="natural"
                    stroke="var(--color-tv)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    dataKey="watch"
                    type="natural"
                    stroke="var(--color-watch)"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ChartContainer>
            </CardContent>
          </Card>
        ))}
      </ChartSection>
    </div>
  )
}
