import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  Empty,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
} from '@quiver/core-ui/components/ui/empty'
import { Button } from '@quiver/core-ui/components/ui/button'
import { toast } from 'sonner'
import { Toaster } from '@quiver/core-ui/components/ui/sonner'
import { InboxIcon, PlusIcon } from 'lucide-react'
import { DemoGrid, DemoRow } from './ButtonsSection'

export function FeedbackSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Skeleton Loaders">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <Skeleton className="h-32 w-full rounded-lg" />
          <div className="flex gap-2">
            <Skeleton className="h-8 flex-1" />
            <Skeleton className="h-8 w-16" />
          </div>
        </div>
      </DemoGrid>

      <DemoRow label="Spinners">
        <Spinner className="size-4" />
        <Spinner className="size-6" />
        <Spinner className="size-8" />
        <Button disabled>
          <Spinner className="mr-2 size-4" />
          Saving…
        </Button>
      </DemoRow>

      <DemoGrid label="Empty States">
        <Empty>
          <EmptyMedia>
            <InboxIcon className="text-muted-foreground size-8" />
          </EmptyMedia>
          <EmptyTitle>No messages</EmptyTitle>
          <EmptyDescription>When you receive messages, they'll appear here.</EmptyDescription>
        </Empty>

        <Empty>
          <EmptyMedia>
            <InboxIcon className="text-muted-foreground size-8" />
          </EmptyMedia>
          <EmptyTitle>No projects yet</EmptyTitle>
          <EmptyDescription>Create your first project to get started.</EmptyDescription>
          <Button size="sm">
            <PlusIcon data-icon="inline-start" />
            New Project
          </Button>
        </Empty>
      </DemoGrid>

      <DemoRow label="Toast (Sonner)">
        <Button
          variant="outline"
          onClick={() =>
            toast('Event created', { description: 'Your event has been created for Mon, Jan 6.' })
          }
        >
          Default Toast
        </Button>
        <Button variant="outline" onClick={() => toast.success('Saved successfully!')}>
          Success Toast
        </Button>
        <Button variant="outline" onClick={() => toast.error('Something went wrong.')}>
          Error Toast
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            toast.promise(new Promise((r) => setTimeout(r, 1500)), {
              loading: 'Saving…',
              success: 'Saved!',
              error: 'Failed.',
            })
          }
        >
          Promise Toast
        </Button>
        <Toaster />
      </DemoRow>
    </div>
  )
}
