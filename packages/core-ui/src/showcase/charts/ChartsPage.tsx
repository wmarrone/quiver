import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "../../components/ui/chart";

const monthlyData = [
  { month: "Jan", desktop: 186, mobile: 80, tablet: 120 },
  { month: "Feb", desktop: 305, mobile: 200, tablet: 150 },
  { month: "Mar", desktop: 237, mobile: 120, tablet: 180 },
  { month: "Apr", desktop: 273, mobile: 190, tablet: 210 },
  { month: "May", desktop: 209, mobile: 130, tablet: 160 },
  { month: "Jun", desktop: 314, mobile: 240, tablet: 200 },
  { month: "Jul", desktop: 267, mobile: 180, tablet: 140 },
  { month: "Aug", desktop: 390, mobile: 290, tablet: 230 },
  { month: "Sep", desktop: 180, mobile: 110, tablet: 95 },
  { month: "Oct", desktop: 420, mobile: 310, tablet: 250 },
  { month: "Nov", desktop: 350, mobile: 260, tablet: 200 },
  { month: "Dec", desktop: 480, mobile: 370, tablet: 290 },
];

const singleConfig = {
  desktop: { label: "Desktop", color: "var(--primary)" },
} satisfies ChartConfig;

const dualConfig = {
  desktop: { label: "Desktop", color: "var(--chart-1)" },
  mobile: { label: "Mobile", color: "var(--chart-2)" },
} satisfies ChartConfig;

const tripleConfig = {
  desktop: { label: "Desktop", color: "var(--chart-1)" },
  mobile: { label: "Mobile", color: "var(--chart-2)" },
  tablet: { label: "Tablet", color: "var(--chart-3)" },
} satisfies ChartConfig;

function ChartSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-4 text-base font-semibold text-foreground">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {children}
      </div>
    </div>
  );
}

export function ChartsPage() {
  return (
    <div className="flex flex-col gap-8 p-4 lg:p-6">
      <div>
        <h1 className="text-2xl font-bold">Charts</h1>
        <p className="text-sm text-muted-foreground">Area chart variants using Recharts + shadcn chart tokens.</p>
      </div>

      <ChartSection title="Area Charts — Single Series">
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
                <Area dataKey="desktop" type="natural" fill="url(#g1)" stroke="var(--color-desktop)" />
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
                <Area dataKey="desktop" type="linear" fill="url(#g2)" stroke="var(--color-desktop)" />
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

      <ChartSection title="Area Charts — Multi Series">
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
                <Area dataKey="mobile" type="natural" fill="url(#gs2)" stroke="var(--color-mobile)" stackId="a" />
                <Area dataKey="desktop" type="natural" fill="url(#gs1)" stroke="var(--color-desktop)" stackId="a" />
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
                <YAxis tickFormatter={(v) => `${(v * 100).toFixed(0)}%`} tickLine={false} axisLine={false} width={40} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area dataKey="mobile" type="natural" fill="var(--color-mobile)" stroke="var(--color-mobile)" fillOpacity={0.6} stackId="a" />
                <Area dataKey="desktop" type="natural" fill="var(--color-desktop)" stroke="var(--color-desktop)" fillOpacity={0.6} stackId="a" />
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
                <Area dataKey="tablet" type="natural" fill="url(#gt3)" stroke="var(--color-tablet)" />
                <Area dataKey="mobile" type="natural" fill="url(#gt2)" stroke="var(--color-mobile)" />
                <Area dataKey="desktop" type="natural" fill="url(#gt1)" stroke="var(--color-desktop)" />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </ChartSection>
    </div>
  );
}
