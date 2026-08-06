'use client'

import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Tabs as TabsPrimitive } from 'radix-ui'

import { cn } from '@quiver/core-ui/lib/utils'

function Tabs({
  className,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        'group/tabs border-border bg-card text-card-foreground flex gap-0 overflow-hidden rounded-lg border shadow-sm',
        'data-[orientation=horizontal]:flex-col',
        'data-[orientation=vertical]:flex-row data-[orientation=vertical]:items-stretch',
        className,
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  [
    'group/tabs-list inline-flex text-muted-foreground',
    'group-data-[orientation=horizontal]/tabs:w-full group-data-[orientation=horizontal]/tabs:items-end group-data-[orientation=horizontal]/tabs:justify-start',
    'group-data-[orientation=horizontal]/tabs:border-b group-data-[orientation=horizontal]/tabs:border-border',
    'group-data-[orientation=vertical]/tabs:h-auto group-data-[orientation=vertical]/tabs:w-fit group-data-[orientation=vertical]/tabs:flex-col group-data-[orientation=vertical]/tabs:items-stretch group-data-[orientation=vertical]/tabs:justify-start',
    'group-data-[orientation=vertical]/tabs:border-r group-data-[orientation=vertical]/tabs:border-border',
    'rounded-none',
  ],
  {
    variants: {
      variant: {
        default:
          'gap-0.5 bg-muted/60 p-1 group-data-[orientation=horizontal]/tabs:min-h-10 group-data-[orientation=vertical]/tabs:min-w-0 group-data-[orientation=vertical]/tabs:py-1',
        line: 'gap-0 bg-muted/40 px-2 pt-2 pb-0 dark:bg-muted/25 group-data-[orientation=horizontal]/tabs:min-h-10 group-data-[orientation=vertical]/tabs:px-2 group-data-[orientation=vertical]/tabs:py-2',
      },
    },
    defaultVariants: {
      variant: 'line',
    },
  },
)

function TabsList({
  className,
  variant = 'line',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "text-foreground/60 hover:text-foreground focus-visible:border-ring focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:outline-ring has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 dark:text-muted-foreground dark:hover:text-foreground relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium transition-all focus-visible:outline-1 focus-visible:ring-[3px] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start group-data-[variant=default]/tabs-list:data-[state=active]:shadow-sm group-data-[variant=line]/tabs-list:data-[state=active]:shadow-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        'group-data-[variant=line]/tabs-list:flex-none group-data-[variant=line]/tabs-list:shrink-0 group-data-[variant=line]/tabs-list:bg-transparent',
        'data-[state=active]:bg-background data-[state=active]:text-foreground dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 dark:data-[state=active]:text-foreground',
        'after:bg-foreground after:absolute after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=horizontal]/tabs:after:bottom-[-5px] group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100',
        // Horizontal + line: selected tab joins the content panel (folder tab)
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:after:hidden',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:z-10',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:-mb-px',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:rounded-b-none group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:rounded-t-md',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:border-border',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:border-b-card',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:bg-card',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:px-3',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:pb-2',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:pt-1.5',
        'group-data-[orientation=horizontal]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:text-foreground',
        // Vertical + line: selected tab joins content to the right
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:after:hidden',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:z-10',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:-mr-px',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:rounded-l-md group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:rounded-r-none',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:border-border',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:border-r-card',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:border-y',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:border-l-0',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:bg-card',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:py-2',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:pl-2',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:pr-3',
        'group-data-[orientation=vertical]/tabs:group-data-[variant=line]/tabs-list:data-[state=active]:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(
        'text-card-foreground min-h-0 min-w-0 flex-1 bg-transparent p-4 text-sm outline-none',
        'rounded-none border-0 shadow-none',
        className,
      )}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
