import * as React from 'react'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
} from '@quiver/core-ui/components/ui/input-group'
import { Button } from '@quiver/core-ui/components/ui/button'
import { SearchIcon, DollarSignIcon, EyeIcon, EyeOffIcon } from 'lucide-react'
import { DemoGrid } from './ButtonsSection'

export function InputsSection() {
  const [showPwd, setShowPwd] = React.useState(false)
  const [search, setSearch] = React.useState('')

  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Text Inputs">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="inp-default">Default</FieldLabel>
            <Input id="inp-default" placeholder="Placeholder text" />
          </Field>
          <Field>
            <FieldLabel htmlFor="inp-disabled">Disabled</FieldLabel>
            <Input id="inp-disabled" placeholder="Disabled" disabled />
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="inp-error">With Error</FieldLabel>
            <Input id="inp-error" aria-invalid placeholder="Invalid value" />
            <FieldDescription>This field is required.</FieldDescription>
          </Field>
        </FieldGroup>

        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="inp-pwd">Password</FieldLabel>
            <div className="relative">
              <Input
                id="inp-pwd"
                type={showPwd ? 'text' : 'password'}
                placeholder="••••••••"
                className="pr-9"
              />
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-2 flex items-center"
                onClick={() => setShowPwd(!showPwd)}
                tabIndex={-1}
              >
                {showPwd ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
              </button>
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="inp-search">Search</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <SearchIcon className="text-muted-foreground size-4" />
              </InputGroupAddon>
              <InputGroupInput
                id="inp-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search…"
              />
            </InputGroup>
          </Field>
          <Field>
            <FieldLabel htmlFor="inp-price">Price</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <DollarSignIcon className="text-muted-foreground size-4" />
              </InputGroupAddon>
              <InputGroupInput id="inp-price" placeholder="0.00" type="number" />
              <InputGroupAddon>USD</InputGroupAddon>
            </InputGroup>
          </Field>
        </FieldGroup>

        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="inp-textarea">Textarea</FieldLabel>
            <Textarea id="inp-textarea" placeholder="Write something…" rows={4} />
            <FieldDescription>Up to 500 characters.</FieldDescription>
          </Field>
        </FieldGroup>
      </DemoGrid>

      <DemoGrid label="Input + Button">
        <div className="flex gap-2">
          <Input placeholder="Enter invite email" className="flex-1" />
          <Button>Invite</Button>
        </div>
      </DemoGrid>
    </div>
  )
}
