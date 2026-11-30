import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '../select.ui'

export const SelectPairVariant = Schema.Literals(['default', 'placeholder', 'small', 'disabled', 'grouped', 'second'])

const items = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
  { value: 'viewer', label: 'Viewer', disabled: true },
]

export const SelectPairDemo = Html.component({
  name: 'SelectPairDemo',
  props: Schema.Struct({ variant: SelectPairVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const variant = h.props.variant
    return Select(h, {
      props: {
        items,
        defaultValue: variant === 'placeholder' ? undefined : variant === 'second' ? 'admin' : 'member',
        placeholder: 'Select a role',
        disabled: variant === 'disabled',
      },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Picked: () => undefined,
      },
      view: (select) =>
        h.div
          .class('w-[220px]')
          .children(
            SelectContent(h, select, {
              children:
                variant === 'grouped'
                  ? [
                      SelectGroup(h, select, {
                        group: 'roles',
                        children: [
                          SelectLabel(h, select, { group: 'roles', children: ['Roles'] }),
                          SelectItem(h, select, { value: 'member', children: ['Member'] }),
                          SelectItem(h, select, { value: 'admin', children: ['Admin'] }),
                        ],
                      }),
                      SelectSeparator(h, select),
                      SelectItem(h, select, { value: 'viewer', children: ['Viewer'] }),
                    ]
                  : items.map((item) => SelectItem(h, select, { value: item.value, children: [item.label] })),
            }),
            SelectTrigger(h, select, {
              size: variant === 'small' ? 'sm' : 'default',
              class: 'w-[180px]',
              children: [SelectValue(h, select)],
            }),
          ),
    })
  },
})
