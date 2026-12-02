import { UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Fiber, Layer, Schema } from 'effect'
import { afterEach, expect, test } from 'vitest'

import { RadioGroup, RadioGroupItem, RadioGroupRoot } from './radio-group.ui'

const Group = Html.component({
  name: 'RadioGroupTestHost',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({ Picked: {} }),
}).make({
  init: () => ({}),
  update: { Picked: ($) => $.model },
  view: (h) =>
    h.div.children(
      h.button.attrs({ id: 'before' }).children('Before'),
      RadioGroup(h, {
        props: { defaultValue: 'b', items: [{ value: 'a' }, { value: 'b' }, { value: 'c' }] },
        view: (radioGroup) =>
          RadioGroupRoot(h, radioGroup).children(
            ['a', 'b', 'c'].map((value) => RadioGroupItem(h, radioGroup, { value, id: `radio-${value}` })),
          ),
      }),
    ),
})

const host = document.createElement('div')
afterEach(() => host.replaceChildren())

const until = async (check: () => boolean) => {
  for (let tries = 0; tries < 200 && !check(); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const element = (selector: string) => {
  const found = host.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`no ${selector}`)
  return found
}

test('Shift+Tab from a radio takes the group root out of the tab order until focus leaves the group', async () => {
  document.body.append(host)
  const fiber = Layer.launch(BrowserHost.mount(Group, {}, host, { head: false })).pipe(Effect.runFork)
  await until(() => host.querySelector('[role=radiogroup]') !== null)
  // Mounts attach after the commit that drew the element.
  await new Promise((resolve) => setTimeout(resolve, 50))
  const root = element('[role=radiogroup]')
  const checked = element('#radio-b')
  expect(root.getAttribute('tabindex')).toBe('0')

  checked.focus()
  checked.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
  // The browser reads the tab order right after the keydown, so the root is already out of it.
  expect(root.getAttribute('tabindex')).toBe('-1')

  // Moving between radios keeps it out; leaving the group puts it back.
  element('#radio-a').focus()
  expect(root.getAttribute('tabindex')).toBe('-1')
  element('#before').focus()
  expect(root.getAttribute('tabindex')).toBe('0')

  // A plain Tab leaves it in.
  checked.focus()
  checked.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  expect(root.getAttribute('tabindex')).toBe('0')
  await Effect.runPromise(Fiber.interrupt(fiber))
})
