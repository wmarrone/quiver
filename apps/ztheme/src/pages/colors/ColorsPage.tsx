import * as React from "react";
import { formatHex, formatHsl, parse, toGamut } from "culori";
import { Badge } from "@quiver/core-ui/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@quiver/core-ui/components/ui/card";
import { PageHeader } from "../../components/PageHeader";

interface SectionBlockProps {
  id: string;
  title: string;
  badge?: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}

function SectionBlock({ id, title, badge, description, children }: SectionBlockProps) {
  return (
    <Card>
      <CardHeader className="border-b">
        <div className="flex items-center gap-3">
          <h2 id={id} className="scroll-mt-20 text-lg font-semibold">
            {title}
          </h2>
          {badge && <Badge variant="outline">{badge}</Badge>}
        </div>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </CardHeader>
      <CardContent className="pt-4">{children}</CardContent>
    </Card>
  );
}
import { QUIVER_PALETTE, PALETTE_FAMILIES, PALETTE_SHADES } from "./palette-data";
import { TAILWIND_DEFAULT_SWATCHES } from "./tailwind-default-swatch-classes";

type TokenOrigin = "shadcn-base" | "quiver-palette" | "override";

interface TokenEntry {
  name: string;
  cssVar: string;
  origin: TokenOrigin;
}

const SEMANTIC_TOKENS: TokenEntry[] = [
  { name: "background", cssVar: "--background", origin: "shadcn-base" },
  { name: "foreground", cssVar: "--foreground", origin: "shadcn-base" },
  { name: "card", cssVar: "--card", origin: "shadcn-base" },
  { name: "card-foreground", cssVar: "--card-foreground", origin: "shadcn-base" },
  { name: "popover", cssVar: "--popover", origin: "shadcn-base" },
  { name: "popover-foreground", cssVar: "--popover-foreground", origin: "shadcn-base" },
  { name: "primary", cssVar: "--primary", origin: "shadcn-base" },
  { name: "primary-foreground", cssVar: "--primary-foreground", origin: "shadcn-base" },
  { name: "secondary", cssVar: "--secondary", origin: "shadcn-base" },
  { name: "secondary-foreground", cssVar: "--secondary-foreground", origin: "shadcn-base" },
  { name: "muted", cssVar: "--muted", origin: "shadcn-base" },
  { name: "muted-foreground", cssVar: "--muted-foreground", origin: "shadcn-base" },
  { name: "accent", cssVar: "--accent", origin: "shadcn-base" },
  { name: "accent-foreground", cssVar: "--accent-foreground", origin: "shadcn-base" },
  { name: "destructive", cssVar: "--destructive", origin: "shadcn-base" },
  { name: "border", cssVar: "--border", origin: "shadcn-base" },
  { name: "input", cssVar: "--input", origin: "shadcn-base" },
  { name: "ring", cssVar: "--ring", origin: "shadcn-base" },
  { name: "sidebar", cssVar: "--sidebar", origin: "shadcn-base" },
  { name: "sidebar-foreground", cssVar: "--sidebar-foreground", origin: "shadcn-base" },
  { name: "sidebar-primary", cssVar: "--sidebar-primary", origin: "shadcn-base" },
  { name: "sidebar-primary-foreground", cssVar: "--sidebar-primary-foreground", origin: "shadcn-base" },
  { name: "sidebar-accent", cssVar: "--sidebar-accent", origin: "shadcn-base" },
  { name: "sidebar-accent-foreground", cssVar: "--sidebar-accent-foreground", origin: "shadcn-base" },
  { name: "sidebar-border", cssVar: "--sidebar-border", origin: "shadcn-base" },
  { name: "sidebar-ring", cssVar: "--sidebar-ring", origin: "shadcn-base" },
];

const CHART_TOKENS: TokenEntry[] = Array.from({ length: 10 }, (_, i) => ({
  name: `chart-${i + 1}`,
  cssVar: `--chart-${i + 1}`,
  origin: "shadcn-base" as const,
}));

function readCssVar(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

function toHex(raw: string): string {
  if (!raw) return "";
  try {
    const parsed = parse(raw);
    if (!parsed) return "";
    const gamutMapped = toGamut("rgb", "oklch")(parsed);
    return formatHex(gamutMapped) ?? "";
  } catch {
    return "";
  }
}

function toHslStr(raw: string): string {
  if (!raw) return "";
  try {
    const parsed = parse(raw);
    if (!parsed) return "";
    const gamutMapped = toGamut("rgb", "oklch")(parsed);
    const hsl = formatHsl(gamutMapped);
    if (!hsl) return "";
    return hsl.replace(/(\.\d{1})\d+/g, "$1");
  } catch {
    return "";
  }
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = React.useState(false);
  const handleCopy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      onClick={handleCopy}
      className="truncate max-w-[120px] rounded px-1 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground text-left"
      title={`Copy: ${value}`}
    >
      {copied ? "✓ copied" : (label ?? value)}
    </button>
  );
}

function ColorSwatch({
  label,
  lightValue,
  darkValue,
  origin,
}: {
  label: string;
  lightValue: string;
  darkValue: string;
  origin: TokenOrigin;
}) {
  const lightHex = toHex(lightValue);
  const lightHsl = toHslStr(lightValue);
  const darkHex = toHex(darkValue);

  return (
    <div className="flex items-start gap-3 rounded-lg border bg-card p-3">
      <div className="flex gap-1.5 shrink-0">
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
            {origin === "shadcn-base" ? "base" : "override"}
          </Badge>
        </div>
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1">
            <span className="w-8 shrink-0 text-[10px] text-muted-foreground">light</span>
            {lightValue && <CopyButton value={lightValue} />}
            {lightHex && <CopyButton value={lightHex} />}
            {lightHsl && <CopyButton value={lightHsl} />}
          </div>
          {darkValue && darkValue !== lightValue && (
            <div className="flex items-center gap-1">
              <span className="w-8 shrink-0 text-[10px] text-muted-foreground">dark</span>
              {darkValue && <CopyButton value={darkValue} />}
              {darkHex && <CopyButton value={darkHex} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PaletteSwatch({ family, shade }: { family: string; shade: number }) {
  const oklch = QUIVER_PALETTE[family]?.[shade] ?? "";
  const hex = React.useMemo(() => toHex(oklch), [oklch]);
  const hsl = React.useMemo(() => toHslStr(oklch), [oklch]);

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className="size-10 rounded-md border shadow-inner"
        style={{ backgroundColor: oklch || undefined }}
        title={`${family}-${shade}: ${hex}`}
      />
      <span className="text-[10px] text-muted-foreground">{shade}</span>
      {hex && <CopyButton value={hex} />}
      {hsl && <CopyButton value={hsl} label="hsl" />}
    </div>
  );
}

function PaletteCard({ family }: { family: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="capitalize">{family}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-3">
          {PALETTE_SHADES.map((shade) => (
            <PaletteSwatch key={shade} family={family} shade={shade} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function TailwindDefaultSwatch({ cls, shade }: { cls: string; shade: number }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div className={`size-10 rounded-md border shadow-inner ${cls}`} title={cls} />
      <span className="text-[10px] text-muted-foreground">{shade}</span>
    </div>
  );
}

function TailwindFamilyCard({ family }: { family: string }) {
  const rows = TAILWIND_DEFAULT_SWATCHES[family] ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="capitalize">{family}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-3">
          {rows.map(({ shade, cls }) => (
            <TailwindDefaultSwatch key={shade} cls={cls} shade={shade} />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function ColorsPage() {
  const [lightValues, setLightValues] = React.useState<Record<string, string>>({});
  const [darkValues, setDarkValues] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    const root = document.documentElement;
    const allTokens = [...SEMANTIC_TOKENS, ...CHART_TOKENS];

    const light: Record<string, string> = {};
    for (const token of allTokens) {
      light[token.cssVar] = readCssVar(root, token.cssVar);
    }
    setLightValues(light);

    const probeEl = document.createElement("div");
    probeEl.classList.add("dark");
    probeEl.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
    document.body.appendChild(probeEl);
    const dark: Record<string, string> = {};
    for (const token of allTokens) {
      dark[token.cssVar] = readCssVar(probeEl, token.cssVar) || light[token.cssVar];
    }
    document.body.removeChild(probeEl);
    setDarkValues(dark);
  }, []);

  return (
    <div className="flex flex-col gap-10 p-4 lg:p-6">
      <PageHeader
        title="Colors"
        description="All design tokens and palettes. Semantic and chart swatches show light (left) and dark (right) values. Click any value to copy."
      />

      <SectionBlock id="semantic" title="Semantic Tokens" badge="shadcn base">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {SEMANTIC_TOKENS.map((token) => (
            <ColorSwatch
              key={token.cssVar}
              label={token.cssVar}
              lightValue={lightValues[token.cssVar] ?? ""}
              darkValue={darkValues[token.cssVar] ?? lightValues[token.cssVar] ?? ""}
              origin={token.origin}
            />
          ))}
        </div>
      </SectionBlock>

      <SectionBlock
        id="chart"
        title="Chart Colors"
        badge="quiver extended"
        description={
          <>
            Ten chart tokens mapped via{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">--chart-1</code>
            –
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">--chart-10</code>
            . Used by Recharts via{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">--color-chart-*</code>{" "}
            utilities.
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {CHART_TOKENS.map((token) => (
            <ColorSwatch
              key={token.cssVar}
              label={token.cssVar}
              lightValue={lightValues[token.cssVar] ?? ""}
              darkValue={darkValues[token.cssVar] ?? lightValues[token.cssVar] ?? ""}
              origin={token.origin}
            />
          ))}
        </div>
      </SectionBlock>

      <SectionBlock
        id="palette"
        title="Quiver Palette"
        badge="quiver extended"
        description={
          <>
            Custom color ramps defined in{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
              packages/core-ui/src/styles/globals.css
            </code>
            . These override Tailwind's defaults for these family names.
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {PALETTE_FAMILIES.map((family) => (
            <PaletteCard key={family} family={family} />
          ))}
        </div>
      </SectionBlock>

      <SectionBlock
        id="tailwind"
        title="Tailwind Default Colors"
        badge="tailwind base"
        description={
          <>
            Stock Tailwind v4 hues — unmodified by this project's{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">@theme</code> block.
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {Object.keys(TAILWIND_DEFAULT_SWATCHES).map((family) => (
            <TailwindFamilyCard key={family} family={family} />
          ))}
        </div>
      </SectionBlock>
    </div>
  );
}
