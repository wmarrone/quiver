import * as React from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@quiver/core-ui/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@quiver/core-ui/components/ui/alert-dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@quiver/core-ui/components/ui/sheet'
import { Popover, PopoverContent, PopoverTrigger } from '@quiver/core-ui/components/ui/popover'
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@quiver/core-ui/components/ui/hover-card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@quiver/core-ui/components/ui/dropdown-menu'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@quiver/core-ui/components/ui/context-menu'
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from '@quiver/core-ui/components/ui/menubar'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@quiver/core-ui/components/ui/command'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { FieldGroup, Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import {
  CalendarIcon,
  ChevronDownIcon,
  MailIcon,
  PlusIcon,
  SettingsIcon,
  SmileIcon,
  Trash2Icon,
  UserIcon,
} from 'lucide-react'
import { DemoRow } from './ButtonsSection'

export function OverlaysSection() {
  const [commandOpen, setCommandOpen] = React.useState(false)

  return (
    <div className="flex flex-col gap-6">
      <DemoRow label="Dialog & Alert Dialog">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline">Open Dialog</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Profile</DialogTitle>
              <DialogDescription>
                Make changes to your profile here. Click save when done.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="dlg-name">Display Name</FieldLabel>
                <Input id="dlg-name" defaultValue="Jane Doe" />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-email">Email</FieldLabel>
                <Input id="dlg-email" defaultValue="jane@example.com" type="email" />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button>Save changes</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive">Delete Account</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This will permanently delete your account and remove
                all data from our servers.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction>Continue</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DemoRow>

      <DemoRow label="Sheet (slide-over)">
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline">Open Sheet (right)</Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Settings</SheetTitle>
              <SheetDescription>Adjust your workspace settings below.</SheetDescription>
            </SheetHeader>
            <div className="mt-4 flex flex-col gap-4">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="sh-name">Name</FieldLabel>
                  <Input id="sh-name" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="sh-email">Email</FieldLabel>
                  <Input id="sh-email" type="email" />
                </Field>
              </FieldGroup>
            </div>
          </SheetContent>
        </Sheet>
      </DemoRow>

      <DemoRow label="Popover & HoverCard">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline">
              <PlusIcon data-icon="inline-start" />
              Add Members
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="pop-email">Email address</FieldLabel>
                <Input id="pop-email" placeholder="name@example.com" />
              </Field>
              <Button size="sm" className="w-full">
                <MailIcon data-icon="inline-start" />
                Send invite
              </Button>
            </FieldGroup>
          </PopoverContent>
        </Popover>

        <HoverCard>
          <HoverCardTrigger asChild>
            <Button variant="link">@quiver/core-ui</Button>
          </HoverCardTrigger>
          <HoverCardContent className="w-64">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">@quiver/core-ui</p>
              <p className="text-muted-foreground text-xs">
                Shared component library for Quiver apps. Built on shadcn/ui + Radix.
              </p>
            </div>
          </HoverCardContent>
        </HoverCard>
      </DemoRow>

      <DemoRow label="Tooltip">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="outline" size="icon">
              <SettingsIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Open settings</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="destructive" size="icon">
              <Trash2Icon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Delete item</TooltipContent>
        </Tooltip>
      </DemoRow>

      <DemoRow label="Dropdown Menu">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              Actions <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-48">
            <DropdownMenuLabel>My Account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem>Profile</DropdownMenuItem>
              <DropdownMenuItem>Billing</DropdownMenuItem>
              <DropdownMenuItem>Settings</DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">Log out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </DemoRow>

      <DemoRow label="Context Menu">
        <ContextMenu>
          <ContextMenuTrigger className="border-muted-foreground/40 text-muted-foreground flex h-24 w-64 items-center justify-center rounded-lg border border-dashed text-sm">
            Right-click here
          </ContextMenuTrigger>
          <ContextMenuContent className="w-48">
            <ContextMenuItem>Back</ContextMenuItem>
            <ContextMenuItem>Forward</ContextMenuItem>
            <ContextMenuItem>Reload</ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive">Delete</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </DemoRow>

      <DemoRow label="Menubar">
        <Menubar>
          <MenubarMenu>
            <MenubarTrigger>File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem>
                New Tab <MenubarShortcut>⌘T</MenubarShortcut>
              </MenubarItem>
              <MenubarItem>New Window</MenubarItem>
              <MenubarSeparator />
              <MenubarItem>Share</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger>Edit</MenubarTrigger>
            <MenubarContent>
              <MenubarItem>
                Undo <MenubarShortcut>⌘Z</MenubarShortcut>
              </MenubarItem>
              <MenubarItem>Find</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          <MenubarMenu>
            <MenubarTrigger>View</MenubarTrigger>
            <MenubarContent>
              <MenubarItem>Toggle Sidebar</MenubarItem>
              <MenubarItem>Command Palette…</MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
      </DemoRow>

      <DemoRow label="Command">
        <Button variant="outline" onClick={() => setCommandOpen(true)}>
          Open Command Palette
        </Button>
        <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
          <Command>
            <CommandInput placeholder="Type a command or search…" />
            <CommandList>
              <CommandEmpty>No results found.</CommandEmpty>
              <CommandGroup heading="Suggestions">
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <CalendarIcon />
                  Calendar
                </CommandItem>
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <SmileIcon />
                  Search Emoji
                </CommandItem>
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <UserIcon />
                  Profile
                  <CommandShortcut>⌘P</CommandShortcut>
                </CommandItem>
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup heading="Settings">
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <SettingsIcon />
                  Settings
                  <CommandShortcut>⌘S</CommandShortcut>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </CommandDialog>
      </DemoRow>
    </div>
  )
}
