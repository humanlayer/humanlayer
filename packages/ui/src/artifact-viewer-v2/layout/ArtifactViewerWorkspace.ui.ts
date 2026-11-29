import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { ResizableGroupRoot, ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../../components/resizable.ui'
import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import type { ArtifactTracePort } from '../trace/artifact-side-panel-trace'

const Layout = Schema.Record(Schema.String, Schema.Number)
type Layout = typeof Layout.Type

const ArtifactViewerWorkspaceMessage = UiSchema.TaggedEnum({
  ChangedGroupLayout: { layout: Layout },
  SettledGroupLayout: { layout: Layout, isUserInteraction: Schema.Boolean },
  ChangedSettleKey: {},
  HandledGroupCommand: { token: Schema.String },
})

export const ArtifactViewerWorkspaceEvents = UiSchema.TaggedEnum({
  // Destination size constraints and its saved layout are settled (React's `onLayoutReady`).
  Settled: {},
})

// `hasOutline` and `hasRail` are React's `outline != null` and `rail != null`: pass the matching `outline` and `rail` slots only when they are true.
// `layoutReadyKey` remounts only the readiness check for a new host transition.
export const ArtifactViewerWorkspaceProps = Schema.Struct({
  hasOutline: Schema.Boolean,
  hasRail: Schema.Boolean,
  class: Schema.optional(Schema.String),
  layoutId: Schema.optional(Schema.String),
  layoutReadyKey: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  trace: Schema.optional(opaque<ArtifactTracePort>()),
  traceInstanceId: Schema.optional(Schema.String),
})
type ArtifactViewerWorkspaceProps = typeof ArtifactViewerWorkspaceProps.Type

const ArtifactViewerWorkspaceModel = Schema.Struct({
  // The group's current layout, as its `ChangedLayout` events report it. Empty until the group has a size.
  layout: Layout,
  // The destination the saved layout has been applied (or found not to apply) for.
  appliedFor: Schema.NullOr(Schema.String),
  // The settle key `Settled` was last reported for.
  readyKey: Schema.NullOr(Schema.String),
  // The layout request the group has not handled yet.
  command: Schema.NullOr(Schema.Struct({ token: Schema.String, layout: Layout })),
  commands: Schema.Number,
})
type ArtifactViewerWorkspaceModel = typeof ArtifactViewerWorkspaceModel.Type

// "-left" versions the persisted layout: earlier iterations stored sizes for a [document, outline] order, which would misapply to the current [outline, document] arrangement. The rail suffix versions it again: a layout saved for [outline, document] must not misapply to [outline, document, rail] (different panel count).
const destinationOf = (props: ArtifactViewerWorkspaceProps) =>
  `artifact-viewer-v2-workspace-left-${props.layoutId ?? 'default'}${props.hasRail ? '-rail' : ''}`

const settleKeyOf = (props: ArtifactViewerWorkspaceProps) =>
  `${destinationOf(props)}:${props.hasOutline}:${props.layoutReadyKey ?? 'default'}`

const expectedIdsOf = (props: ArtifactViewerWorkspaceProps) => [
  ...(props.hasOutline ? ['outline'] : []),
  'document',
  ...(props.hasRail ? ['review-rail'] : []),
]

const storageKeyOf = (id: string) => `react-resizable-panels:${id}`

const isLayout = (value: unknown): value is Layout =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((size) => typeof size === 'number')

// A layout saved by an earlier version of the library: `{ '<panel ids joined by comma>': { layout: [sizes] } }`.
const readLegacyLayout = (value: unknown): Layout | undefined => {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }
  const keys = Object.keys(value)
  const [key] = keys
  if (keys.length !== 1 || key === undefined) {
    return undefined
  }
  const entry: unknown = Object.entries(value).find(([name]) => name === key)?.[1]
  const sizes: unknown = typeof entry === 'object' && entry !== null && 'layout' in entry ? entry.layout : undefined
  if (!Array.isArray(sizes)) {
    return undefined
  }
  const ids = key.split(',')
  if (ids.length !== sizes.length) {
    return undefined
  }
  return Object.fromEntries(ids.map((id, index) => [id, sizes[index]]))
}

// `useDefaultLayout`'s read: the layout saved under `react-resizable-panels:<id>`, current or legacy shape.
const readSavedLayout = (id: string): Layout | undefined => {
  try {
    const raw = window.localStorage.getItem(storageKeyOf(id))
    if (!raw) {
      return undefined
    }
    const parsed: unknown = JSON.parse(raw)
    return isLayout(parsed) ? parsed : readLegacyLayout(parsed)
  } catch {
    return undefined
  }
}

interface Decision {
  readonly ready: boolean
  readonly appliedFor: string | null
  readonly apply: Layout | undefined
}

// React's `applyDestinationLayout`: apply the saved layout once the group has registered exactly the panels this destination shows.
const decide = (
  layout: Layout,
  appliedFor: string | null,
  props: ArtifactViewerWorkspaceProps,
  saved: Layout | undefined,
): Decision => {
  const destination = destinationOf(props)
  const current = Object.keys(layout)
  // No layout yet: the group has no size, which is what the observer waited for in React.
  if (current.length === 0) {
    return { ready: false, appliedFor, apply: undefined }
  }
  if (appliedFor === destination) {
    return { ready: true, appliedFor, apply: undefined }
  }
  const expected = expectedIdsOf(props)
  if (expected.length === 1) {
    return { ready: true, appliedFor: destination, apply: undefined }
  }
  if (current.length !== expected.length || expected.some((id) => !(id in layout))) {
    return { ready: false, appliedFor, apply: undefined }
  }
  if (!saved) {
    return { ready: true, appliedFor: destination, apply: undefined }
  }
  if (current.every((id) => id in saved) && current.length === Object.keys(saved).length) {
    return { ready: true, appliedFor: destination, apply: saved }
  }
  // The destination is ready but this saved panel combination is not currently mounted.
  return { ready: true, appliedFor, apply: undefined }
}

// Only a layout the user changed is saved (`onlySaveAfterUserInteractions`), and only while the outline is mounted so closing it (document panel becomes 100%) does not clobber the saved outline width.
const RecordWorkspaceLayout = Command.make(
  'ui/RecordWorkspaceLayout',
  {
    args: {
      layoutId: Schema.String,
      traceInstanceId: Schema.optional(Schema.String),
      trace: Schema.optional(opaque<ArtifactTracePort>()),
      layout: Layout,
      isUserInteraction: Schema.Boolean,
    },
  },
  ({ layoutId, traceInstanceId, trace, layout, isUserInteraction }) =>
    Effect.sync(() => {
      trace?.record('workspace-layout', {
        instanceId: traceInstanceId,
        layoutId,
        layout: JSON.stringify(layout),
      })
      if (isUserInteraction) {
        try {
          window.localStorage.setItem(storageKeyOf(layoutId), JSON.stringify(layout))
        } catch (error) {
          console.error(error)
        }
      }
      return Component.noop
    }),
)

const settle = (model: ArtifactViewerWorkspaceModel, props: ArtifactViewerWorkspaceProps) => {
  const key = settleKeyOf(props)
  if (model.readyKey === key) {
    return { fields: {}, ready: false }
  }
  const decision = decide(model.layout, model.appliedFor, props, readSavedLayout(destinationOf(props)))
  if (!decision.ready) {
    return { fields: {}, ready: false }
  }
  const commands = model.commands + (decision.apply === undefined ? 0 : 1)
  return {
    fields: {
      appliedFor: decision.appliedFor,
      readyKey: key,
      commands,
      command:
        decision.apply === undefined
          ? model.command
          : { token: `${destinationOf(props)}#${commands}`, layout: decision.apply },
    },
    ready: true,
  }
}

/**
 * Workspace shell that lays out the document beside the caller-supplied
 * outline and review-rail slots. The outline sits in a resizable panel to
 * the left of the document and the review rail to its right; both widths
 * persist locally across viewers. Which slots exist (outline open/closed,
 * review rail present) is owned by the consuming composition: `hasOutline` and
 * `hasRail` say so. The document goes in the `document` slot (React's `children`).
 * `Settled` is React's `onLayoutReady`.
 */
export const ArtifactViewerWorkspace = Html.component({
  name: 'ArtifactViewerWorkspace',
  props: ArtifactViewerWorkspaceProps,
  model: ArtifactViewerWorkspaceModel,
  message: ArtifactViewerWorkspaceMessage,
  events: ArtifactViewerWorkspaceEvents,
  slots: ['outline', 'document', 'rail'],
  restore: false,
}).make({
  init: () => ({ layout: {}, appliedFor: null, readyKey: null, command: null, commands: 0 }),
  update: {
    ChangedGroupLayout: ($, { layout }) => {
      const next = settle({ ...$.model, layout }, $.props)
      const step = $.evolve({ layout, ...next.fields })
      return next.ready ? step.emit(ArtifactViewerWorkspaceEvents.Settled()) : step
    },
    SettledGroupLayout: ($, { layout, isUserInteraction }) =>
      $.props.hasOutline
        ? $.run(
            RecordWorkspaceLayout.make({
              layoutId: destinationOf($.props),
              traceInstanceId: $.props.traceInstanceId,
              trace: $.props.trace,
              layout,
              isUserInteraction,
            }),
          )
        : $.model,
    ChangedSettleKey: ($) => {
      const next = settle($.model, $.props)
      const step = $.evolve(next.fields)
      return next.ready ? step.emit(ArtifactViewerWorkspaceEvents.Settled()) : step
    },
    HandledGroupCommand: ($, { token }) => ($.model.command?.token === token ? $.evolve({ command: null }) : $.model),
  },
  subscriptions: ({ model, props }) =>
    model.readyKey === settleKeyOf(props)
      ? []
      : [Subscription.make('ArtifactViewerWorkspace.settle', [settleKeyOf(props)], () => Stream.make(ArtifactViewerWorkspaceMessage.ChangedSettleKey()))],
  view: (h, model) => {
    const { hasOutline, hasRail } = h.props
    return ResizablePanelGroup(h, {
      props: {
        orientation: 'horizontal',
        defaultLayout: readSavedLayout(destinationOf(h.props)),
        panels: [
          ...(hasOutline ? [{ id: 'outline', defaultSize: '14rem', minSize: '8rem', maxSize: '40%' }] : []),
          { id: 'document', minSize: '40%' },
          ...(hasRail ? [{ id: 'review-rail', defaultSize: '18rem', minSize: '12rem', maxSize: '40%' }] : []),
        ],
        command: model.command === null ? undefined : { ...model.command, action: 'setLayout' },
      },
      onEmit: {
        ChangedLayout: ({ layout }) => ArtifactViewerWorkspaceMessage.ChangedGroupLayout({ layout }),
        SettledLayout: ({ layout, isUserInteraction }) =>
          ArtifactViewerWorkspaceMessage.SettledGroupLayout({ layout, isUserInteraction }),
        ResizedPanel: () => undefined,
        HandledCommand: ({ token }) => ArtifactViewerWorkspaceMessage.HandledGroupCommand({ token }),
      },
      view: (group) =>
        ResizableGroupRoot(h, group, { class: cn('artifact-viewer-v2-workspace', h.props.class) }).children(
          hasOutline
            ? [
                ResizablePanel(h, group, { id: 'outline', class: 'artifact-viewer-v2-outline-panel' }).children(
                  h.slots.outline,
                ),
                ResizableHandle(h, group, {
                  after: 'outline',
                  withHandle: true,
                  class: 'artifact-viewer-v2-workspace-handle',
                }),
              ]
            : null,
          ResizablePanel(h, group, { id: 'document' }).children(h.slots.document),
          hasRail
            ? [
                ResizableHandle(h, group, {
                  after: 'document',
                  withHandle: true,
                  class: 'artifact-viewer-v2-rail-handle',
                }),
                ResizablePanel(h, group, { id: 'review-rail', class: 'artifact-viewer-v2-rail-panel' }).children(
                  h.slots.rail,
                ),
              ]
            : null,
        ),
    })
  },
})
