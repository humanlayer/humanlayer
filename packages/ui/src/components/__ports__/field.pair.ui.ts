import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSeparator, FieldSet, FieldTitle } from '../field.ui'
import { Input } from '../input.ui'

export const FieldPairDemo = Html.component({
  name: 'FieldPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('w-[420px] p-4').children(
      FieldSet(h).children(
        FieldLegend(h).children('Profile'),
        FieldDescription(h).children('Tell us about yourself.'),
        FieldGroup(h).children(
          Field(h).children(
            FieldLabel(h).attr('for', 'pair-name').children('Name'),
            Input(h).attr('id', 'pair-name').attr('placeholder', 'Ada'),
            FieldDescription(h).children('Your public name.'),
          ),
          FieldSeparator(h),
          FieldSeparator(h, { children: ['Or'] }),
          Field(h, { orientation: 'horizontal' }).children(
            FieldContent(h).children(FieldTitle(h).children('Email'), FieldDescription(h).children('Used for sign in.')),
          ),
          Field(h).attr('data-invalid', 'true').children(
            FieldLabel(h).attr('for', 'pair-email').children('Email'),
            Input(h).attr('id', 'pair-email').attr('aria-invalid', 'true'),
            FieldError(h, { errors: [{ message: 'Required' }, { message: 'Required' }] }),
          ),
          Field(h).children(
            FieldError(h, { errors: [{ message: 'Too short' }, { message: 'Needs a digit' }] }),
            FieldError(h, { children: ['Custom error'] }),
            FieldError(h, { errors: [] }),
          ),
        ),
      ),
    ),
})
