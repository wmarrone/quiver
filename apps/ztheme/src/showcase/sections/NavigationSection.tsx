import { useState } from 'react'
import { ChevronDownIcon, XIcon } from 'lucide-react'
import {
  ActionTab,
  ActionTabAction,
  ActionTabIndicator,
  ActionTabs,
  ActionTabsList,
  ActionTabsTrailing,
} from '@quiver/core-ui/components/ui/action-tabs'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@quiver/core-ui/components/ui/accordion'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@quiver/core-ui/components/ui/collapsible'
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@quiver/core-ui/components/ui/pagination'
import { DemoGrid, DemoRow } from './ButtonsSection'

type DemoScenario = { id: string; name: string; color: string }

const INITIAL_SCENARIOS: DemoScenario[] = [
  { id: 's1', name: 'Scenario A', color: 'var(--chart-1)' },
  { id: 's2', name: 'Scenario B', color: 'var(--chart-3)' },
]

function ActionTabsDemo() {
  const [activeId, setActiveId] = useState('base')
  const [scenarios, setScenarios] = useState(INITIAL_SCENARIOS)

  return (
    <div className="col-span-full flex flex-col gap-3">
      <p className="text-muted-foreground text-sm">
        Use ActionTabs when a strip needs nested actions (close) or a trailing non-tab control.
        Prefer Tabs for standard panel switching.
      </p>
      <ActionTabs value={activeId} onValueChange={setActiveId}>
        <ActionTabsList>
          <ActionTab value="base">
            <ActionTabIndicator className="bg-foreground" />
            Baseline
          </ActionTab>
          {scenarios.map((s) => (
            <ActionTab key={s.id} value={s.id}>
              <ActionTabIndicator style={{ backgroundColor: s.color }} />
              {s.name}
              <ActionTabAction
                aria-label={`Remove ${s.name}`}
                onClick={() => {
                  setScenarios((prev) => prev.filter((x) => x.id !== s.id))
                  if (activeId === s.id) setActiveId('base')
                }}
              >
                <XIcon className="size-3" />
              </ActionTabAction>
            </ActionTab>
          ))}
          <ActionTabsTrailing>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-dashed"
              onClick={() => {
                const n = scenarios.length + 1
                const id = `s${Date.now()}`
                setScenarios((prev) => [
                  ...prev,
                  {
                    id,
                    name: `Scenario ${String.fromCharCode(64 + n)}`,
                    color: `var(--chart-${((n - 1) % 10) + 1})`,
                  },
                ])
                setActiveId(id)
              }}
            >
              + Add scenario
            </Button>
          </ActionTabsTrailing>
        </ActionTabsList>
      </ActionTabs>
      <p className="text-sm">
        Active: <span className="font-medium">{activeId}</span>
      </p>
    </div>
  )
}

export function NavigationSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Tabs">
        <div className="col-span-full">
          <Tabs defaultValue="account">
            <TabsList>
              <TabsTrigger value="account">Account</TabsTrigger>
              <TabsTrigger value="password">Password</TabsTrigger>
              <TabsTrigger value="notifications">Notifications</TabsTrigger>
            </TabsList>
            <TabsContent value="account">
              <p className="text-muted-foreground mt-2 text-sm">
                Manage your account settings and preferences.
              </p>
            </TabsContent>
            <TabsContent value="password">
              <p className="text-muted-foreground mt-2 text-sm">
                Change your password here. After saving, you'll be logged out.
              </p>
            </TabsContent>
            <TabsContent value="notifications">
              <p className="text-muted-foreground mt-2 text-sm">
                Configure how you receive notifications.
              </p>
            </TabsContent>
          </Tabs>
        </div>
      </DemoGrid>

      <DemoGrid label="ActionTabs">
        <ActionTabsDemo />
      </DemoGrid>

      <DemoGrid label="Accordion">
        <div className="col-span-full">
          <Accordion type="single" collapsible defaultValue="item-1">
            <AccordionItem value="item-1">
              <AccordionTrigger>What is Quiver?</AccordionTrigger>
              <AccordionContent>
                Quiver is a TypeScript monorepo — Express API, React web app, and shared component
                library.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="item-2">
              <AccordionTrigger>How do I add a component?</AccordionTrigger>
              <AccordionContent>
                Run{' '}
                <code className="bg-muted rounded px-1 py-0.5 text-xs">
                  pnpm dlx shadcn@latest add [component]
                </code>{' '}
                from <code className="bg-muted rounded px-1 py-0.5 text-xs">packages/core-ui</code>.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="item-3">
              <AccordionTrigger>Is this HIPAA-compliant?</AccordionTrigger>
              <AccordionContent>
                All AWS infrastructure is configured per HIPAA guidelines in us-east-2 or us-west-2
                with CMK encryption.
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </DemoGrid>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-sm font-medium uppercase tracking-wider">
          Breadcrumb
        </span>
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="#">Home</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink href="#">Components</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Navigation</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-sm font-medium uppercase tracking-wider">
          Pagination
        </span>
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious href="#" />
            </PaginationItem>
            <PaginationItem>
              <PaginationLink href="#">1</PaginationLink>
            </PaginationItem>
            <PaginationItem>
              <PaginationLink href="#" isActive>
                2
              </PaginationLink>
            </PaginationItem>
            <PaginationItem>
              <PaginationLink href="#">3</PaginationLink>
            </PaginationItem>
            <PaginationItem>
              <PaginationEllipsis />
            </PaginationItem>
            <PaginationItem>
              <PaginationNext href="#" />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>

      <DemoRow label="Collapsible">
        <Collapsible className="w-full max-w-sm rounded-lg border px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Advanced options</span>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Toggle advanced options">
                <ChevronDownIcon className="size-4" />
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent className="text-muted-foreground pt-2 text-sm">
            Extra settings live here — retries, timeouts, and debug flags.
          </CollapsibleContent>
        </Collapsible>
      </DemoRow>
    </div>
  )
}
