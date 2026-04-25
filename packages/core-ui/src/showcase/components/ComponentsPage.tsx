import * as React from "react";
import { Card, CardContent, CardHeader } from "../../components/ui/card";
import { SectionTitle } from "./sections/ButtonsSection";
import { ButtonsSection, ButtonGroupsSection } from "./sections/ButtonsSection";
import { BadgesSection } from "./sections/BadgesSection";
import { CardsSection } from "./sections/CardsSection";
import { AlertsSection } from "./sections/AlertsSection";
import { InputsSection } from "./sections/InputsSection";
import { SelectionSection } from "./sections/SelectionSection";
import { OverlaysSection } from "./sections/OverlaysSection";
import { NavigationSection } from "./sections/NavigationSection";
import { DataDisplaySection } from "./sections/DataDisplaySection";
import { FeedbackSection } from "./sections/FeedbackSection";

interface SectionBlockProps {
  id: string;
  title: string;
  children: React.ReactNode;
}

function SectionBlock({ id, title, children }: SectionBlockProps) {
  return (
    <Card>
      <CardHeader className="border-b">
        <SectionTitle id={id}>{title}</SectionTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pt-0">{children}</CardContent>
    </Card>
  );
}

export function ComponentsPage() {
  return (
    <div className="flex flex-col gap-10 p-4 lg:p-6">
      <div>
        <h1 className="text-2xl font-bold">Components</h1>
        <p className="text-sm text-muted-foreground">
          Kitchen-sink reference showing all available UI primitives with their variants.
        </p>
      </div>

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

      <SectionBlock id="feedback" title="Feedback">
        <FeedbackSection />
      </SectionBlock>
    </div>
  );
}
