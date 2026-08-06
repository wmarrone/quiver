import * as React from 'react'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { Slider } from '@quiver/core-ui/components/ui/slider'
import { LabeledSlider } from '@quiver/core-ui/components/ui/labeled-slider'
import { Toggle } from '@quiver/core-ui/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@quiver/core-ui/components/ui/combobox'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from '@quiver/core-ui/components/ui/field'
import {
  AlignCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  ItalicIcon,
} from 'lucide-react'
import { DemoGrid, DemoRow } from './ButtonsSection'

type Framework = { value: string; label: string }

const FRAMEWORKS: Framework[] = [
  { value: 'react', label: 'React' },
  { value: 'vue', label: 'Vue' },
  { value: 'svelte', label: 'Svelte' },
  { value: 'solid', label: 'Solid' },
]

export function SelectionSection() {
  const [slider, setSlider] = React.useState([50])
  const [notify, setNotify] = React.useState(true)
  const [framework, setFramework] = React.useState<Framework | null>(null)
  const [volume, setVolume] = React.useState(40)
  const [bold, setBold] = React.useState(false)

  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Select">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="sel-basic">Basic Select</FieldLabel>
            <Select>
              <SelectTrigger id="sel-basic">
                <SelectValue placeholder="Select a role" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Roles</SelectLabel>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="editor">Editor</SelectItem>
                  <SelectItem value="viewer">Viewer</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="sel-framework">Framework</FieldLabel>
            <Select>
              <SelectTrigger id="sel-framework">
                <SelectValue placeholder="Select framework…" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Frameworks</SelectLabel>
                  <SelectItem value="react">React</SelectItem>
                  <SelectItem value="vue">Vue</SelectItem>
                  <SelectItem value="angular">Angular</SelectItem>
                  <SelectItem value="svelte">Svelte</SelectItem>
                  <SelectItem value="solid">Solid</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      </DemoGrid>

      <DemoGrid label="Checkboxes & Radio">
        <FieldGroup>
          <div className="flex flex-col gap-3">
            <Field>
              <div className="flex items-start gap-3">
                <Checkbox id="cb1" defaultChecked />
                <div>
                  <FieldLabel htmlFor="cb1">Accept terms</FieldLabel>
                  <FieldDescription>I agree to the terms of service.</FieldDescription>
                </div>
              </div>
            </Field>
            <Field>
              <div className="flex items-center gap-3">
                <Checkbox id="cb2" />
                <FieldLabel htmlFor="cb2">Marketing emails</FieldLabel>
              </div>
            </Field>
            <Field>
              <div className="flex items-center gap-3">
                <Checkbox id="cb3" disabled />
                <FieldLabel htmlFor="cb3" className="text-muted-foreground">
                  Disabled
                </FieldLabel>
              </div>
            </Field>
          </div>
        </FieldGroup>

        <FieldGroup>
          <FieldLabel>Notification frequency</FieldLabel>
          <RadioGroup defaultValue="daily">
            <div className="flex items-center gap-2">
              <RadioGroupItem value="realtime" id="r1" />
              <FieldLabel htmlFor="r1">Real-time</FieldLabel>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="daily" id="r2" />
              <FieldLabel htmlFor="r2">Daily digest</FieldLabel>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="weekly" id="r3" />
              <FieldLabel htmlFor="r3">Weekly summary</FieldLabel>
            </div>
          </RadioGroup>
        </FieldGroup>
      </DemoGrid>

      <DemoRow label="Switches">
        <div className="flex items-center gap-2">
          <Switch id="sw1" checked={notify} onCheckedChange={setNotify} />
          <FieldLabel htmlFor="sw1">Notifications {notify ? 'on' : 'off'}</FieldLabel>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="sw2" defaultChecked />
          <FieldLabel htmlFor="sw2">Dark mode</FieldLabel>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="sw3" disabled />
          <FieldLabel htmlFor="sw3" className="text-muted-foreground">
            Disabled
          </FieldLabel>
        </div>
      </DemoRow>

      <DemoRow label="Toggle">
        <Toggle pressed={bold} onPressedChange={setBold} aria-label="Toggle bold" variant="outline">
          <BoldIcon />
        </Toggle>
        <Toggle aria-label="Toggle italic" variant="outline">
          <ItalicIcon />
        </Toggle>
        <Toggle aria-label="Toggle disabled" disabled variant="outline">
          Off
        </Toggle>
      </DemoRow>

      <DemoRow label="Toggle Group (alignment)">
        <ToggleGroup type="single" defaultValue="left" variant="outline">
          <ToggleGroupItem value="left" aria-label="Align left">
            <AlignLeftIcon />
          </ToggleGroupItem>
          <ToggleGroupItem value="center" aria-label="Align center">
            <AlignCenterIcon />
          </ToggleGroupItem>
          <ToggleGroupItem value="right" aria-label="Align right">
            <AlignRightIcon />
          </ToggleGroupItem>
          <ToggleGroupItem value="justify" aria-label="Justify">
            <AlignJustifyIcon />
          </ToggleGroupItem>
        </ToggleGroup>
      </DemoRow>

      <DemoGrid label="Combobox">
        <Field>
          <FieldLabel htmlFor="sel-combobox">Framework</FieldLabel>
          <Combobox
            items={FRAMEWORKS}
            value={framework}
            onValueChange={setFramework}
            itemToStringLabel={(item) => item.label}
            isItemEqualToValue={(a, b) => a.value === b.value}
          >
            <ComboboxInput id="sel-combobox" placeholder="Select framework…" showClear />
            <ComboboxContent>
              <ComboboxEmpty>No framework found.</ComboboxEmpty>
              <ComboboxList>
                {(item: Framework) => (
                  <ComboboxItem key={item.value} value={item}>
                    {item.label}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </Field>
      </DemoGrid>

      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-sm font-medium uppercase tracking-wider">
          Slider — {slider[0]}%
        </span>
        <Slider
          value={slider}
          onValueChange={setSlider}
          min={0}
          max={100}
          step={1}
          className="max-w-xs"
        />
      </div>

      <DemoGrid label="Labeled Slider">
        <LabeledSlider
          label="Volume"
          value={volume}
          onValueChange={setVolume}
          min={0}
          max={100}
          step={1}
          unit="%"
          help="Demo lever with reset when changed."
          changed={volume !== 40}
          onReset={() => setVolume(40)}
          showSlider
          className="max-w-sm"
        />
      </DemoGrid>
    </div>
  )
}
