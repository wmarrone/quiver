import * as React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@quiver/core-ui/components/ui/avatar'
import {
  Table,
  TableBody,
  TableCell,
  TableGroupHead,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { groupEdge, groupSpans } from '@quiver/core-ui/lib/tableGroups'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { FormattedEditableValue } from '@quiver/core-ui/components/ui/formatted-editable-value'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@quiver/core-ui/components/ui/item'
import { Progress } from '@quiver/core-ui/components/ui/progress'
import { Separator } from '@quiver/core-ui/components/ui/separator'
import { ScrollArea } from '@quiver/core-ui/components/ui/scroll-area'
import { Kbd } from '@quiver/core-ui/components/ui/kbd'
import { BellIcon, InboxIcon } from 'lucide-react'
import { DemoGrid, DemoRow } from './ButtonsSection'

const users = [
  { name: 'Alice Johnson', email: 'alice@example.com', role: 'Admin', status: 'Active' },
  { name: 'Bob Smith', email: 'bob@example.com', role: 'Editor', status: 'Active' },
  { name: 'Carol White', email: 'carol@example.com', role: 'Viewer', status: 'Inactive' },
  { name: 'Dan Brown', email: 'dan@example.com', role: 'Editor', status: 'Pending' },
]

type GroupedCol = {
  key: string
  label: string
  group: string | null
  align?: 'left' | 'right'
}

const groupedCols: GroupedCol[] = [
  { key: 'scenario', label: 'Scenario', group: null },
  { key: 'cum', label: 'Cum. $', group: 'Revenue', align: 'right' },
  { key: 'annual', label: 'Final annual', group: 'Revenue', align: 'right' },
  { key: 'util', label: 'Util', group: 'Capacity', align: 'right' },
  { key: 'waste', label: 'Waste', group: 'Capacity', align: 'right' },
  { key: 'close', label: 'Close', group: 'Efficiency', align: 'right' },
]

const groupedRows = [
  { scenario: 'Baseline', cum: '$420k', annual: '$180k', util: '72%', waste: '4', close: '55%' },
  { scenario: 'Grow demand', cum: '$510k', annual: '$210k', util: '81%', waste: '2', close: '58%' },
  { scenario: 'Raise ATP', cum: '$490k', annual: '$205k', util: '72%', waste: '4', close: '55%' },
]

const metricCols = groupedCols.filter((c) => c.group != null)
const metricSpans = groupSpans(metricCols, (c) => c.group!)

export function DataDisplaySection() {
  const [progress] = React.useState(68)
  const [metric, setMetric] = React.useState<number | null>(128.5)

  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Avatars">
        <div className="flex flex-wrap items-center gap-3">
          <Avatar className="size-6">
            <AvatarFallback>XS</AvatarFallback>
          </Avatar>
          <Avatar className="size-8">
            <AvatarFallback>SM</AvatarFallback>
          </Avatar>
          <Avatar className="size-10">
            <AvatarImage src="" />
            <AvatarFallback>MD</AvatarFallback>
          </Avatar>
          <Avatar className="size-12">
            <AvatarFallback>LG</AvatarFallback>
          </Avatar>
          <Avatar className="size-16">
            <AvatarFallback>XL</AvatarFallback>
          </Avatar>
        </div>
        <div className="flex items-center -space-x-2">
          {['JD', 'AB', 'MK', 'RL'].map((initials) => (
            <Avatar key={initials} className="ring-background size-8 ring-2">
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
          ))}
          <span className="text-muted-foreground ml-3 text-sm">+8 more</span>
        </div>
      </DemoGrid>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-sm font-medium uppercase tracking-wider">
          Table
        </span>
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden sm:table-cell">Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.email}>
                  <TableCell className="flex items-center gap-2">
                    <Avatar className="size-7">
                      <AvatarFallback>
                        {u.name
                          .split(' ')
                          .map((n) => n[0])
                          .join('')}
                      </AvatarFallback>
                    </Avatar>
                    <span className="font-medium">{u.name}</span>
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden sm:table-cell">
                    {u.email}
                  </TableCell>
                  <TableCell>{u.role}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        u.status === 'Active'
                          ? 'default'
                          : u.status === 'Inactive'
                            ? 'secondary'
                            : 'outline'
                      }
                    >
                      {u.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-sm font-medium uppercase tracking-wider">
          Grouped table
        </span>
        <p className="text-muted-foreground text-sm">
          Two-tier headers with section rules via <code className="text-xs">TableGroupHead</code>,{' '}
          <code className="text-xs">edge</code>, and <code className="text-xs">groupSpans</code>.
        </p>
        <Table maxHeight="14rem" className="min-w-max">
          <TableHeader sticky>
            <TableRow className="hover:bg-transparent">
              <TableHead rowSpan={2} sticky="left" size="compact" className="align-bottom">
                Scenario
              </TableHead>
              {metricSpans.map((g) => (
                <TableGroupHead key={g.group} colSpan={g.span}>
                  {g.group}
                </TableGroupHead>
              ))}
            </TableRow>
            <TableRow className="hover:bg-transparent">
              {metricCols.map((col, i) => (
                <TableHead
                  key={col.key}
                  size="compact"
                  align={col.align}
                  edge={groupEdge(metricCols, i, (c) => c.group!)}
                >
                  {col.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {groupedRows.map((row) => (
              <TableRow key={row.scenario}>
                <TableCell sticky="left" size="compact" className="bg-card font-medium">
                  {row.scenario}
                </TableCell>
                {metricCols.map((col, i) => (
                  <TableCell
                    key={col.key}
                    size="compact"
                    align={col.align}
                    edge={groupEdge(metricCols, i, (c) => c.group!)}
                    className="tabular-nums"
                  >
                    {row[col.key as keyof typeof row]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <DemoGrid label="Progress">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-sm">
            <span>Storage used</span>
            <span className="font-medium">{progress}%</span>
          </div>
          <Progress value={progress} className="h-2" />
          <Progress value={25} className="h-2" />
          <Progress value={90} className="h-2" />
        </div>
      </DemoGrid>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-sm font-medium uppercase tracking-wider">
          Scroll Area
        </span>
        <ScrollArea className="h-40 w-full rounded-lg border p-4">
          {Array.from({ length: 20 }).map((_, i) => (
            <div key={i} className="border-b py-2 text-sm last:border-0">
              <span className="font-medium">Line {i + 1}</span>{' '}
              <span className="text-muted-foreground">— Scrollable content row {i + 1}</span>
            </div>
          ))}
        </ScrollArea>
      </div>

      <DemoRow label="Separator & Kbd">
        <Separator className="w-24" />
        <Separator orientation="vertical" className="h-8" />
        <div className="text-muted-foreground flex items-center gap-1 text-sm">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd> to open command palette
        </div>
        <div className="text-muted-foreground flex items-center gap-1 text-sm">
          <Kbd>Ctrl</Kbd>
          <Kbd>Shift</Kbd>
          <Kbd>P</Kbd>
        </div>
      </DemoRow>

      <DemoRow label="Formatted Editable Value">
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">Revenue / hr</span>
          <FormattedEditableValue
            value={metric}
            onValueChange={setMetric}
            formatDisplay={(v) => (v == null ? '—' : `$${v.toFixed(2)}`)}
            aria-label="Revenue per hour"
            className="w-28"
          />
        </div>
      </DemoRow>

      <DemoGrid label="Item">
        <ItemGroup className="max-w-md">
          <Item variant="outline">
            <ItemMedia variant="icon">
              <InboxIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Inbox</ItemTitle>
              <ItemDescription>12 unread messages from the last hour.</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button size="sm" variant="outline">
                Open
              </Button>
            </ItemActions>
          </Item>
          <Item variant="muted">
            <ItemMedia variant="icon">
              <BellIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>Notifications</ItemTitle>
              <ItemDescription>Digest delivery is enabled for this org.</ItemDescription>
            </ItemContent>
          </Item>
        </ItemGroup>
      </DemoGrid>
    </div>
  )
}
