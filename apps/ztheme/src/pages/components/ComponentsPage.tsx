import * as React from 'react'
import { Card, CardContent, CardHeader } from '@quiver/core-ui/components/ui/card'
import { PageHeader } from '../../components/PageHeader'
import { useSectionScrollSpy } from '../../hooks/useSectionScrollSpy'
import { SectionTitle } from '../../showcase/sections/ButtonsSection'
import { ButtonsSection, ButtonGroupsSection } from '../../showcase/sections/ButtonsSection'
import { BadgesSection } from '../../showcase/sections/BadgesSection'
import { CardsSection } from '../../showcase/sections/CardsSection'
import { AlertsSection } from '../../showcase/sections/AlertsSection'
import { CalloutsSection } from '../../showcase/sections/CalloutsSection'
import { InputsSection } from '../../showcase/sections/InputsSection'
import { SelectionSection } from '../../showcase/sections/SelectionSection'
import { OverlaysSection } from '../../showcase/sections/OverlaysSection'
import { NavigationSection } from '../../showcase/sections/NavigationSection'
import { DataDisplaySection } from '../../showcase/sections/DataDisplaySection'
import { LayoutSection } from '../../showcase/sections/LayoutSection'
import { TreeSection } from '../../showcase/sections/TreeSection'
import { FeedbackSection } from '../../showcase/sections/FeedbackSection'

/** Section heading ids in document order (must match SectionBlock `id`s). */
const COMPONENT_SECTIONS = [
  'buttons',
  'button-groups',
  'badges',
  'cards',
  'alerts',
  'callouts',
  'inputs',
  'selection',
  'overlays',
  'navigation',
  'data-display',
  'layout',
  'tree',
  'feedback',
] as const

/** Sidebar only has “Buttons & Groups” → #buttons; keep that hash while in button-groups. */
function hashForSection(sectionId: string): string {
  return sectionId === 'button-groups' ? 'buttons' : sectionId
}

interface SectionBlockProps {
  id: string
  title: string
  children: React.ReactNode
}

function SectionBlock({ id, title, children }: SectionBlockProps) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader className="border-b">
        <SectionTitle>{title}</SectionTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pt-0">{children}</CardContent>
    </Card>
  )
}

export function ComponentsPage() {
  useSectionScrollSpy(COMPONENT_SECTIONS, { hashForSection })

  return (
    <div className="flex flex-col gap-10 p-4 lg:p-6">
      <PageHeader
        title="Components"
        description="Kitchen-sink reference showing all available UI primitives with their variants."
      />

      <SectionBlock id="buttons" title="Buttons">
        <ButtonsSection />
      </SectionBlock>

      <SectionBlock id="button-groups" title="Button Groups">
        <ButtonGroupsSection />
      </SectionBlock>

      <SectionBlock id="badges" title="Badges">
        <BadgesSection />
      </SectionBlock>

      <SectionBlock id="cards" title="Cards">
        <CardsSection />
      </SectionBlock>

      <SectionBlock id="alerts" title="Alerts">
        <AlertsSection />
      </SectionBlock>

      <SectionBlock id="callouts" title="Callouts">
        <CalloutsSection />
      </SectionBlock>

      <SectionBlock id="inputs" title="Inputs">
        <InputsSection />
      </SectionBlock>

      <SectionBlock id="selection" title="Selection Controls">
        <SelectionSection />
      </SectionBlock>

      <SectionBlock id="overlays" title="Overlays">
        <OverlaysSection />
      </SectionBlock>

      <SectionBlock id="navigation" title="Navigation">
        <NavigationSection />
      </SectionBlock>

      <SectionBlock id="data-display" title="Data Display">
        <DataDisplaySection />
      </SectionBlock>

      <SectionBlock id="layout" title="Layout">
        <LayoutSection />
      </SectionBlock>

      <SectionBlock id="tree" title="Tree">
        <TreeSection />
      </SectionBlock>

      <SectionBlock id="feedback" title="Feedback">
        <FeedbackSection />
      </SectionBlock>
    </div>
  )
}
