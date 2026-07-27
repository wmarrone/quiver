export interface BrandSwatchToken {
  name: string
  cssVar: string
  /** Reference hex from Brand Guide v2.0 for documentation */
  referenceHex: string
  role: string
}

export interface BrandSwatchGroup {
  id: string
  label: string
  description: string
  tokens: BrandSwatchToken[]
}

export const BRAND_SWATCH_GROUPS: BrandSwatchGroup[] = [
  {
    id: 'gold',
    label: 'Golden Treasure',
    description: 'Brand primary — KPIs, CTAs, mark arrows. One dominant gold element per view.',
    tokens: [
      {
        name: 'gold',
        cssVar: '--gold',
        referenceHex: '#ffbd27',
        role: 'Golden Treasure (primary)',
      },
      {
        name: 'gold-deep',
        cssVar: '--gold-deep',
        referenceHex: '#e6a61e',
        role: 'Deep Gold (hover / pressed)',
      },
      {
        name: 'gold-tint',
        cssVar: '--gold-tint',
        referenceHex: '#fff3c4',
        role: 'Gold Tint (highlights)',
      },
      {
        name: 'gold-border',
        cssVar: '--gold-border',
        referenceHex: '#f5d97a',
        role: 'Gold Border',
      },
      {
        name: 'gold-text',
        cssVar: '--gold-text',
        referenceHex: '#a87800',
        role: 'Legible text on tint',
      },
    ],
  },
  {
    id: 'night',
    label: 'Nightfall',
    description: 'Grounds the palette — nav, dark hero surfaces, secondary data.',
    tokens: [
      {
        name: 'night',
        cssVar: '--night',
        referenceHex: '#2a364e',
        role: 'Nightfall (Valspar 8003-46G) — primary, shared with Hub',
      },
      {
        name: 'night-steel',
        cssVar: '--night-steel',
        referenceHex: '#4a5a78',
        role: 'Nightfall Steel (info / tertiary)',
      },
      {
        name: 'night-mist',
        cssVar: '--night-mist',
        referenceHex: '#e8ecf4',
        role: 'Nightfall Mist (tint)',
      },
      {
        name: 'night-mist-border',
        cssVar: '--night-mist-border',
        referenceHex: '#c8d0e0',
        role: 'Nightfall Mist Border',
      },
    ],
  },
  {
    id: 'forest',
    label: 'Green Suede',
    description: 'Clinical credibility and positive outcomes — closed deals, on-target status.',
    tokens: [
      {
        name: 'forest',
        cssVar: '--forest',
        referenceHex: '#016c51',
        role: 'Green Suede (success / positive)',
      },
      {
        name: 'forest-deep',
        cssVar: '--forest-deep',
        referenceHex: '#014d3a',
        role: 'Deep Forest (pressed)',
      },
      {
        name: 'forest-tint',
        cssVar: '--forest-tint',
        referenceHex: '#e0f5ee',
        role: 'Forest Tint (success bg)',
      },
      {
        name: 'forest-border',
        cssVar: '--forest-border',
        referenceHex: '#9fdece',
        role: 'Forest Border',
      },
    ],
  },
  {
    id: 'semantic',
    label: 'Semantic states',
    description: 'Meaning-carrying colors — never use Golden Treasure for warnings.',
    tokens: [
      {
        name: 'destructive',
        cssVar: '--destructive',
        referenceHex: '#c0392b',
        role: 'Danger / destructive',
      },
      {
        name: 'destructive-tint',
        cssVar: '--destructive-tint',
        referenceHex: '#fceeed',
        role: 'Danger Tint',
      },
      {
        name: 'destructive-border',
        cssVar: '--destructive-border',
        referenceHex: '#f7c1c1',
        role: 'Danger Border',
      },
      { name: 'warning', cssVar: '--warning', referenceHex: '#d97706', role: 'Warning amber' },
      {
        name: 'warning-tint',
        cssVar: '--warning-tint',
        referenceHex: '#fef3c7',
        role: 'Warning Tint',
      },
      {
        name: 'warning-border',
        cssVar: '--warning-border',
        referenceHex: '#fcd34d',
        role: 'Warning Border',
      },
      { name: 'info', cssVar: '--info', referenceHex: '#4a5a78', role: 'Info (Nightfall Steel)' },
      { name: 'info-tint', cssVar: '--info-tint', referenceHex: '#e8ecf4', role: 'Info Tint' },
      {
        name: 'info-border',
        cssVar: '--info-border',
        referenceHex: '#c8d0e0',
        role: 'Info Border',
      },
      {
        name: 'success',
        cssVar: '--success',
        referenceHex: '#016c51',
        role: 'Success (Green Suede)',
      },
      {
        name: 'success-tint',
        cssVar: '--success-tint',
        referenceHex: '#e0f5ee',
        role: 'Success Tint',
      },
      {
        name: 'success-border',
        cssVar: '--success-border',
        referenceHex: '#9fdece',
        role: 'Success Border',
      },
    ],
  },
  {
    id: 'text',
    label: 'Text',
    description:
      'Guide 03 · Neutrals. Gold fails AA for small text on white — never set body copy in gold.',
    tokens: [
      {
        name: 'foreground',
        cssVar: '--foreground',
        referenceHex: '#2a364e',
        role: 'Text primary (Nightfall)',
      },
      {
        name: 'muted-foreground',
        cssVar: '--muted-foreground',
        referenceHex: '#8892a4',
        role: 'Text secondary',
      },
      {
        name: 'subtle-foreground',
        cssVar: '--subtle-foreground',
        referenceHex: '#b4b2a9',
        role: 'Text muted (placeholders, captions, metadata)',
      },
    ],
  },
  {
    id: 'surfaces',
    label: 'Surfaces & neutrals',
    description: 'Warm neutrals keep large surfaces from feeling sterile.',
    tokens: [
      {
        name: 'background',
        cssVar: '--background',
        referenceHex: '#faf9f5',
        role: 'Warm page background',
      },
      {
        name: 'surface-subtle',
        cssVar: '--surface-subtle',
        referenceHex: '#f4f2ed',
        role: 'Subtle (stripes, code blocks)',
      },
      { name: 'muted', cssVar: '--muted', referenceHex: '#f3f0e8', role: 'Muted (chart tracks)' },
      { name: 'card', cssVar: '--card', referenceHex: '#ffffff', role: 'White cards' },
      { name: 'border', cssVar: '--border', referenceHex: '#e8e4dc', role: 'Warm border' },
      { name: 'input', cssVar: '--input', referenceHex: '#c8c4bc', role: 'Input border' },
    ],
  },
]

export const BRAND_SWATCH_CSS_VARS = BRAND_SWATCH_GROUPS.flatMap((g) =>
  g.tokens.map((t) => t.cssVar),
)
