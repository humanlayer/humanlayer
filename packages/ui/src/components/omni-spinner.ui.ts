import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Random, Schema, Stream } from 'effect'
import { LoaderCircle } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

export const DEFAULT_VERBS = [
  'accelerating',
  'actuating',
  'adhering',
  'aggregating',
  'amplifying',
  'anthropomorphizing',
  'attending',
  'balancing',
  'bamboozling',
  'capacitizing',
  'clauding',
  'collapsing',
  'conducting',
  'defragmenting',
  'densifying',
  'diffusing',
  'enchanting',
  'enshrining',
  'extrapolating',
  'finagling',
  'fixating',
  'frolicking',
  'fusing',
  'generating',
  'gravitating',
  'harmonizing',
  'hyperthreading',
  'hypothecating',
  'ideating',
  'inducting',
  'ionizing',
  'layering',
  'mechanizing',
  'overclocking',
  'overcomplicating',
  'philosophizing',
  'photosynthesizing',
  'potentiating',
  'proliferating',
  'propagating',
  'prototyping',
  'quantizing',
  'radiating',
  'recalibrating',
  'receiving',
  'reflecting',
  'riffing',
  'schlepping',
  'shapeshifting',
  'simplifying',
  'sublimating',
  'superconducting',
  'synergizing',
  'thriving',
  'transcribing',
  'transisting',
  'triangulating',
  'vibing',
  'zooming',
]

/** Single-verb list for callers who want a plain "Thinking" instead of the rotating verbs. */
export const PLAIN_VERBS = ['thinking']

const SPINNER_TYPES = 4

export const OmniSpinnerProps = Schema.Struct({
  className: Schema.optional(Schema.String),
  showVerb: Schema.optional(Schema.Boolean),
  verbs: Schema.optional(Schema.Array(Schema.String)),
  label: Schema.optional(Schema.String),
})

const OmniSpinnerModel = Schema.Struct({
  verb: Schema.String,
  spinnerOrder: Schema.Array(Schema.Number),
  currentIndex: Schema.Number,
  semiCircleDirection: Schema.Literals(['forward', 'backward']),
  semiCircleScale: Schema.Number,
})

const OmniSpinnerMessage = UiSchema.TaggedEnum({
  CycledSpinner: {},
  RotatedVerb: { verb: Schema.String },
  ChangedSemiCircle: {},
})

const capitalised = (verbs: ReadonlyArray<string>, random: number) => {
  const verb = verbs[Math.floor(random * verbs.length)]
  return verb === undefined ? '' : verb.charAt(0).toUpperCase() + verb.slice(1)
}

// The React version drew these with Math.random in its lazy initial state: the call order is kept.
const shuffledOrder = () => {
  const types = [0, 1, 2, 3]
  for (let i = types.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[types[i], types[j]] = [types[j] ?? 0, types[i] ?? 0]
  }
  return types
}

const nextSemiCircleScale = (scale: number) => {
  if (scale === 1) {
    return 0.7
  }
  if (scale === 0.7) {
    return 0.85
  }
  return 1
}

const spinnerTypeOf = (model: typeof OmniSpinnerModel.Type) => model.spinnerOrder[model.currentIndex]

const semiCircleSpinner = <Msg>(h: Html.H<Msg>, model: typeof OmniSpinnerModel.Type) =>
  h.div
    .key('0')
    .class('relative w-4 h-4 flex items-center justify-center')
    .children(
      h.div
        .class('transition-transform duration-500')
        .style({ transform: `scale(${model.semiCircleScale})`, width: '100%', height: '100%' })
        .children(
          h.svg
            .class(
              `${model.semiCircleDirection === 'forward' ? 'animate-spin' : 'animate-spin-reverse'} text-primary`,
            )
            .attrs({ viewBox: '0 0 24 24', fill: 'none' })
            .style({ width: '100%', height: '100%' })
            .children(
              h.circle.attrs({
                cx: '12',
                cy: '12',
                r: '10',
                stroke: 'currentColor',
                'stroke-width': '4',
                'stroke-dasharray': '31.4 31.4',
                'stroke-linecap': 'round',
              }),
            ),
        ),
    )

const pulsingSpinner = <Msg>(h: Html.H<Msg>) =>
  h.div
    .key('1')
    .class('relative w-4 h-4 flex items-center justify-center')
    .children(
      h.div
        .class('animate-pulse w-4 h-4')
        .children(Icon(h, 'LoaderCircle', LoaderCircle, { class: 'w-4 h-4 animate-spin text-primary' })),
    )

const bouncingDots = <Msg>(h: Html.H<Msg>) =>
  h.div
    .key('2')
    .class('flex items-center gap-1')
    .children(
      h.div.class('w-1.5 h-1.5 bg-primary rounded-full animate-bounce').style({ animationDelay: '0ms' }),
      h.div.class('w-1.5 h-1.5 bg-primary rounded-full animate-bounce').style({ animationDelay: '150ms' }),
      h.div.class('w-1.5 h-1.5 bg-primary rounded-full animate-bounce').style({ animationDelay: '300ms' }),
    )

const waveformBars = <Msg>(h: Html.H<Msg>) =>
  h.div
    .key('3')
    .class('flex items-center gap-0.5')
    .children(
      h.div.class('w-1 h-2 bg-primary/40 rounded-full animate-bounce-slow'),
      h.div.class('w-1 h-3 bg-primary/60 rounded-full animate-bounce-medium'),
      h.div.class('w-1 h-2 bg-primary/80 rounded-full animate-bounce-fast'),
      h.div.class('w-1 h-1 bg-primary/60 rounded-full animate-bounce-medium delay-150'),
      h.div.class('w-1 h-2 bg-primary/40 rounded-full animate-bounce-slow delay-300'),
    )

const spinnerFor = <Msg>(h: Html.H<Msg>, model: typeof OmniSpinnerModel.Type, type: number) => {
  if (type === 0) {
    return semiCircleSpinner(h, model)
  }
  if (type === 1) {
    return pulsingSpinner(h)
  }
  if (type === 2) {
    return bouncingDots(h)
  }
  return waveformBars(h)
}

// Waits a random 5-10 seconds, then moves on to the next spinner. Re-declared per index, so each spinner gets its own delay.
const cycleStream = Stream.fromEffect(
  Random.nextBetween(5000, 10000).pipe(
    Effect.flatMap((delay) => Effect.sleep(`${delay} millis`)),
    Effect.as(OmniSpinnerMessage.CycledSpinner()),
  ),
)

// A new verb every random 2-20 seconds, for as long as it is declared.
const verbStream = (verbs: ReadonlyArray<string>) =>
  Stream.fromEffectRepeat(
    Random.nextIntBetween(2000, 20000).pipe(
      Effect.flatMap((interval) => Effect.sleep(`${interval} millis`)),
      Effect.andThen(Random.next),
      Effect.map((random) => OmniSpinnerMessage.RotatedVerb({ verb: capitalised(verbs, random) })),
    ),
  )

const semiCircleStream = Stream.fromEffectRepeat(
  Effect.sleep('2 seconds').pipe(Effect.as(OmniSpinnerMessage.ChangedSemiCircle())),
)

// The port of `OmniSpinner`. Draw it as `OmniSpinner(h, { props: { className, showVerb, verbs, label } })`; `verbs` defaults to `DEFAULT_VERBS`.
export const OmniSpinner = Html.component({
  name: 'OmniSpinner',
  props: OmniSpinnerProps,
  model: OmniSpinnerModel,
  message: OmniSpinnerMessage,
}).make({
  init: ($) =>
    $.set({
      verb: capitalised($.props.verbs ?? DEFAULT_VERBS, Math.random()),
      spinnerOrder: shuffledOrder(),
      currentIndex: 0,
      semiCircleDirection: 'forward',
      semiCircleScale: 1,
    }),
  update: {
    CycledSpinner: ($) => {
      const currentIndex = ($.model.currentIndex + 1) % SPINNER_TYPES
      // The semi-circle starts over each time it comes back.
      return $.model.spinnerOrder[currentIndex] === 0
        ? $.evolve({ currentIndex, semiCircleScale: 1, semiCircleDirection: 'forward' })
        : $.evolve({ currentIndex })
    },
    RotatedVerb: ($, { verb }) => $.evolve({ verb }),
    ChangedSemiCircle: ($) =>
      $.evolve({
        semiCircleScale: nextSemiCircleScale($.model.semiCircleScale),
        semiCircleDirection: $.model.semiCircleDirection === 'forward' ? 'backward' : 'forward',
      }),
  },
  subscriptions: ({ model, props }) => {
    const verbs = props.verbs ?? DEFAULT_VERBS
    return [
      Subscription.make('cycle-spinner', [model.currentIndex], () => cycleStream),
      props.showVerb !== false &&
        props.label === undefined &&
        Subscription.make('rotate-verb', [verbs.join('\u0000')], () => verbStream(verbs)),
      spinnerTypeOf(model) === 0 && Subscription.make('change-semi-circle', semiCircleStream),
    ]
  },
  view: (h, model) => {
    const { className, showVerb = true, label } = h.props
    const type = spinnerTypeOf(model)
    return h.div
      .attrs({ 'data-slot': 'omni-spinner' })
      .class(cn('flex items-center gap-2', className))
      .children(
        type !== undefined && spinnerFor(h, model, type),
        showVerb &&
          h.span
            .class('text-muted-foreground opacity-80 animate-fade-pulse text-xs')
            .children(label ?? model.verb),
      )
  },
})
