import * as React from 'react'
import { Button } from '@quiver/core-ui/components/ui/button'
import { ButtonGroup } from '@quiver/core-ui/components/ui/button-group'
import {
  BoldIcon,
  ChevronDownIcon,
  ItalicIcon,
  MailIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  UnderlineIcon,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@quiver/core-ui/components/ui/dropdown-menu'
import { Separator } from '@quiver/core-ui/components/ui/separator'

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-foreground scroll-mt-20 text-xl font-semibold">
      {children}
    </h2>
  )
}

function SubTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-muted-foreground text-sm font-medium uppercase tracking-wider">
      {children}
    </h3>
  )
}

function DemoRow({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {label && <SubTitle>{label}</SubTitle>}
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  )
}

function DemoGrid({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <div className="flex flex-col gap-2">
      {label && <SubTitle>{label}</SubTitle>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </div>
  )
}

export function ButtonsSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoRow label="Variants">
        <Button variant="default">Default</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">Destructive</Button>
        <Button variant="link">Link</Button>
      </DemoRow>

      <DemoRow label="Sizes">
        <Button size="xs">XSmall</Button>
        <Button size="sm">Small</Button>
        <Button>Default</Button>
        <Button size="lg">Large</Button>
      </DemoRow>

      <DemoRow label="Icon Sizes">
        <Button size="icon-xs" variant="outline">
          <SearchIcon />
        </Button>
        <Button size="icon-sm" variant="outline">
          <SearchIcon />
        </Button>
        <Button size="icon" variant="outline">
          <SearchIcon />
        </Button>
        <Button size="icon-lg" variant="outline">
          <SearchIcon />
        </Button>
      </DemoRow>

      <DemoRow label="With Icons">
        <Button>
          <MailIcon data-icon="inline-start" />
          Send Email
        </Button>
        <Button variant="outline">
          Export <ChevronDownIcon data-icon="inline-end" />
        </Button>
        <Button variant="secondary">
          <PlusIcon data-icon="inline-start" />
          Add Item
        </Button>
        <Button variant="destructive">
          <Trash2Icon data-icon="inline-start" />
          Delete
        </Button>
      </DemoRow>

      <DemoRow label="Loading / Disabled">
        <Button disabled>
          <span className="mr-1 inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          Loading…
        </Button>
        <Button disabled>Disabled</Button>
        <Button variant="outline" disabled>
          Outline disabled
        </Button>
      </DemoRow>
    </div>
  )
}

export function ButtonGroupsSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoRow label="Horizontal">
        <ButtonGroup>
          <Button variant="outline">Left</Button>
          <Button variant="outline">Center</Button>
          <Button variant="outline">Right</Button>
        </ButtonGroup>
      </DemoRow>

      <DemoRow label="With Icons">
        <ButtonGroup>
          <Button variant="outline">
            <BoldIcon />
          </Button>
          <Button variant="outline">
            <ItalicIcon />
          </Button>
          <Button variant="outline">
            <UnderlineIcon />
          </Button>
        </ButtonGroup>
      </DemoRow>

      <DemoRow label="Split Button">
        <div className="flex">
          <Button className="rounded-r-none">Publish</Button>
          <Separator orientation="vertical" className="h-auto" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="rounded-l-none px-2" aria-label="More options">
                <ChevronDownIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem>Save as Draft</DropdownMenuItem>
              <DropdownMenuItem>Schedule</DropdownMenuItem>
              <DropdownMenuItem variant="destructive">Discard</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </DemoRow>
    </div>
  )
}

export { DemoRow, DemoGrid, SectionTitle, SubTitle }
