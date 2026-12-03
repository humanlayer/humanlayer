import { Component, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { CircleAlert, LoaderCircle } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { Button } from './button.ui'

export interface SlashCommand {
  name: string
  source: 'local' | 'global' | 'bundled'
  description?: string
  /** Text to insert when selected (defaults to name). Used for aliases. */
  insertText?: string
  /**
   * Only offer this command when the slash is the first character of the message.
   * Set it for commands the agent reads itself rather than as prompt text, such as
   * `/compact` and `/clear`: those are parsed at the start of a message only, so
   * offering them mid-sentence would insert something that quietly does nothing.
   */
  startOfMessageOnly?: boolean
}

const Item = Html.ref('SlashCommandList.item', 'button')

const silent = () => Component.noop

// What the `ref.onKeyDown({ event })` handle became: the caller sets a new `id` for each key it forwards and the list acts on it once.
// The list ignores the request it mounts with.
export const SlashCommandListKeyPress = Schema.Struct({
  id: Schema.Number,
  key: Schema.String,
  shift: Schema.Boolean,
})

export const SlashCommandListProps = Schema.Struct({
  commands: opaque<readonly SlashCommand[]>(),
  isLoading: Schema.optional(Schema.Boolean),
  error: Schema.optional(Schema.NullOr(Schema.String)),
  showSkillsHint: Schema.optional(Schema.Boolean),
  keyPress: Schema.optional(SlashCommandListKeyPress),
})

export const SlashCommandListEvents = UiSchema.TaggedEnum({
  Selected: { command: opaque<SlashCommand>() },
})

const SlashCommandListMessage = UiSchema.TaggedEnum({
  PressedKey: { id: Schema.Number, key: Schema.String, shift: Schema.Boolean },
  ChangedCommandCount: {},
  EnteredItem: { index: Schema.Number },
  MovedPointer: {},
  ClickedItem: { index: Schema.Number },
})

// The return value `onKeyDown` gave: whether the list takes the key. The caller prevents the default of a key it forwards.
export const slashCommandListHandlesKey = (commandCount: number, key: string): boolean =>
  commandCount > 0 && (key === 'ArrowUp' || key === 'ArrowDown' || key === 'Tab' || key === 'Enter')

const stepIndex = (index: number, count: number, backwards: boolean): number => {
  if (backwards) {
    return index - 1 < 0 ? count - 1 : index - 1
  }
  return index + 1 >= count ? 0 : index + 1
}

const rowClass = (selected: boolean) =>
  `col-span-full grid grid-cols-subgrid items-center gap-x-3 px-2 py-1 normal-case focus-visible:ring-0 focus-visible:border-transparent focus:ring-0 focus:outline-none hover:bg-transparent ${
    selected ? 'bg-accent/20 ring-1 ring-inset ring-accent' : ''
  }`

// Draw it as `SlashCommandList(h, { props: { commands, isLoading?, error?, showSkillsHint?, keyPress? }, onEmit: { Selected: ({ command }) => msg } })`.
export const SlashCommandList = Html.component({
  name: 'SlashCommandList',
  props: SlashCommandListProps,
  model: Schema.Struct({
    selectedIndex: Schema.Number,
    mouseEnabled: Schema.Boolean,
    mounted: Schema.Boolean,
    handledKeyId: Schema.Number,
  }),
  message: SlashCommandListMessage,
  events: SlashCommandListEvents,
}).make({
  init: ($) => ({
    selectedIndex: 0,
    mouseEnabled: true,
    mounted: false,
    handledKeyId: $.props.keyPress?.id ?? -1,
  }),
  update: {
    PressedKey: ($, { id, key, shift }) => {
      const commands = $.props.commands
      if (id === $.model.handledKeyId) {
        return $.model
      }
      const handled = $.evolve({ handledKeyId: id })
      if (commands.length === 0) {
        return handled
      }
      if (key === 'Enter') {
        // Enter does not set mouseEnabled: only the moving keys do.
        const command = commands[Math.min($.model.selectedIndex, commands.length - 1)]
        return command === undefined ? handled : handled.emit(SlashCommandListEvents.Selected({ command }))
      }
      if (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'Tab') {
        return handled
      }
      const backwards = key === 'ArrowUp' || (key === 'Tab' && shift)
      const selectedIndex = stepIndex($.model.selectedIndex, commands.length, backwards)
      const moved = handled.evolve({ selectedIndex, mouseEnabled: false })
      return selectedIndex === $.model.selectedIndex
        ? moved
        : moved.run(HtmlCommand.scrollIntoView(Item.at(selectedIndex), silent, { block: 'nearest', behavior: 'auto' }))
    },
    // Runs on mount and whenever the number of results changes.
    ChangedCommandCount: ($) => {
      const reset = $.evolve({ selectedIndex: 0, mounted: true })
      return !$.model.mounted || $.model.selectedIndex !== 0
        ? reset.run(HtmlCommand.scrollIntoView(Item.at(0), silent, { block: 'nearest', behavior: 'auto' }))
        : reset
    },
    EnteredItem: ($, { index }) => {
      if (!$.model.mouseEnabled || index === $.model.selectedIndex) {
        return $.model
      }
      return $.evolve({ selectedIndex: index }).run(
        HtmlCommand.scrollIntoView(Item.at(index), silent, { block: 'nearest', behavior: 'auto' }),
      )
    },
    MovedPointer: ($) => ($.model.mouseEnabled ? $.model : $.evolve({ mouseEnabled: true })),
    ClickedItem: ($, { index }) => {
      const command = $.props.commands[index]
      return command === undefined ? $.model : $.emit(SlashCommandListEvents.Selected({ command }))
    },
  },
  subscriptions: ({ props }) => {
    const keyPress = props.keyPress
    return [
      keyPress !== undefined &&
        Subscription.make('key-press', [keyPress.id, keyPress.key, keyPress.shift], ([id, key, shift]) =>
          Stream.fromEffect(Effect.succeed(SlashCommandListMessage.PressedKey({ id, key, shift }))),
        ),
      Subscription.make('command-count', [props.commands.length], () =>
        Stream.fromEffect(Effect.succeed(SlashCommandListMessage.ChangedCommandCount())),
      ),
    ]
  },
  view: (h, model) => {
    const { commands, isLoading = false, error = null, showSkillsHint = false } = h.props
    if (isLoading) {
      return h.div
        .class('flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground')
        .children(Icon(h, 'LoaderCircle', LoaderCircle, { class: 'h-4 w-4 animate-spin' }), h.span.children('Loading commands...'))
    }
    if (error) {
      return h.div
        .class('flex items-center gap-2 px-3 py-2 text-sm text-destructive')
        .children(Icon(h, 'CircleAlert', CircleAlert, { class: 'h-4 w-4' }), h.span.children(error))
    }
    const hint = showSkillsHint
      ? h.div
          .class('px-1.5 py-1.5 text-xs text-muted-foreground border-t border-border')
          .children('skills the agent has not reported yet are still accepted')
      : undefined
    if (commands.length === 0) {
      return h.div
        .class('p-1')
        .children(h.div.class('px-2 py-1.5 text-xs text-muted-foreground').children('no commands found'), hint)
    }
    return h.div.class('p-1').children(
      h.div
        .class('grid max-h-[360px] grid-cols-[minmax(0,max-content)_minmax(0,1fr)_max-content] overflow-y-auto')
        .children(
          commands.map((cmd, index) =>
            Button(h, { variant: 'ghost', size: 'sm', class: rowClass(index === model.selectedIndex) })
              .key(cmd.name)
              .ref(Item.at(index))
              .attr('tabindex', '-1')
              .on('mouseenter', SlashCommandListMessage.EnteredItem({ index }))
              .on('pointermove', SlashCommandListMessage.MovedPointer())
              .on('click', SlashCommandListMessage.ClickedItem({ index }))
              .children(
                h.span.class('max-w-[360px] truncate text-left').children(cmd.name),
                h.span.class('truncate text-left text-xs text-muted-foreground').children(cmd.description),
                h.span
                  .class('justify-self-end px-1.5 py-0.5 text-[10px] text-muted-foreground bg-muted normal-case')
                  .children(cmd.source),
              ),
          ),
        ),
      hint,
    )
  },
})
