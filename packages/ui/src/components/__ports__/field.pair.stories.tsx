import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
} from '../field'
import { Input } from '../input'
import { FieldPairDemo } from './field.pair.ui'

const meta = { title: 'Ports/Field', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="w-[420px] p-4">
      <FieldSet>
        <FieldLegend>Profile</FieldLegend>
        <FieldDescription>Tell us about yourself.</FieldDescription>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="pair-name">Name</FieldLabel>
            <Input id="pair-name" placeholder="Ada" />
            <FieldDescription>Your public name.</FieldDescription>
          </Field>
          <FieldSeparator />
          <FieldSeparator>Or</FieldSeparator>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>Email</FieldTitle>
              <FieldDescription>Used for sign in.</FieldDescription>
            </FieldContent>
          </Field>
          <Field data-invalid="true">
            <FieldLabel htmlFor="pair-email">Email</FieldLabel>
            <Input id="pair-email" aria-invalid="true" />
            <FieldError errors={[{ message: 'Required' }, { message: 'Required' }]} />
          </Field>
          <Field>
            <FieldError errors={[{ message: 'Too short' }, { message: 'Needs a digit' }]} />
            <FieldError>Custom error</FieldError>
            <FieldError errors={[]} />
          </Field>
        </FieldGroup>
      </FieldSet>
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={FieldPairDemo} props={{}} /> }
