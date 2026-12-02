import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { ThemeBridge } from '@humanlayer/ui/effect-ui/theme-bridge'
import { themeToCodeFenceShiki } from '@humanlayer/ui/lib/shiki-theme-mapping'
import { areOptionsEqual, DIFFS_TAG_NAME, File as PierreFile, type SupportedLanguages } from '@pierre/diffs'
import { getOrCreateWorkerPoolSingleton } from '@pierre/diffs/worker'
import { Effect, Schema, Stream } from 'effect'

import { POOL_OPTIONS } from '@/components/diffs/WiredDiffWorkerPoolProvider.ui'

const codeFenceOptions = {
	disableFileHeader: true,
	disableLineNumbers: true,
	overflow: 'wrap',
} as const

const CODE_FENCE_BACKGROUND = 'color-mix(in oklab, var(--terminal-bg) 94%, black)'

// The worker pool the app shell's WiredDiffWorkerPoolProvider owns: the singleton is shared, so this returns it
// (the options only apply when nothing has created it yet). Without Web Workers the file tokenizes on the main thread.
const workerPool = (shikiTheme: string) =>
	typeof Worker === 'undefined'
		? undefined
		: getOrCreateWorkerPoolSingleton({ poolOptions: POOL_OPTIONS, highlighterOptions: { theme: shikiTheme } })

// Pierre's `File` on the host node, as the React `File` component drove it: hydrate once, then `setOptions` and `render`
// on each change, forcing a re-render only when the options differ. It sends nothing.
const DrawCodeFence = Mount.makeStream(
	'DrawCodeFence',
	{ args: { code: Schema.String, language: Schema.optional(Schema.String), theme: Schema.String } },
	(node: unknown, _args, changes) =>
		Stream.callback<never>(
			Effect.fnUntraced(function* (_queue) {
				let instance: PierreFile | undefined
				yield* Effect.addFinalizer(() =>
					Effect.sync(() => {
						instance?.cleanUp()
						instance = undefined
					}),
				)
				yield* Stream.runForEach(changes, ({ code, language, theme }) =>
					Effect.sync(() => {
						if (!(node instanceof HTMLElement)) {
							return
						}
						// SAFETY: fence languages are shiki ids, which Pierre binds for `lang`; unknown ids fall back to plain text.
						const file = {
							name: 'snippet.txt',
							contents: code,
							lang: language as SupportedLanguages | undefined,
						}
						const options = { ...codeFenceOptions, theme }
						if (instance === undefined) {
							instance = new PierreFile(options, workerPool(theme), true)
							instance.hydrate({
								file,
								fileContainer: node,
								lineAnnotations: undefined,
								prerenderedHTML: undefined,
							})
						}
						const forceRender = !areOptionsEqual(instance.options, options)
						instance.setOptions(options)
						instance.render({ file, lineAnnotations: undefined, forceRender })
					}),
				).pipe(Effect.forkScoped)
			}),
		).pipe(Stream.map(() => Component.noop)),
)

const PierreCodeFenceMessage = UiSchema.TaggedEnum({ ChangedTheme: { shikiTheme: Schema.String } })

// Code fence rendered with Pierre's single-file viewer so tokenization happens in the worker pool mounted by
// WiredDiffWorkerPoolProvider, the same pipeline as the diff views.
// Draw it as `PierreCodeFence(h, { props: { code, language } })`.
export const PierreCodeFence = Html.component({
	name: 'PierreCodeFence',
	props: Schema.Struct({ code: Schema.String, language: Schema.optional(Schema.String) }),
	model: Schema.Struct({ shikiTheme: Schema.String }),
	message: PierreCodeFenceMessage,
}).make({
	init: ($) => $.set({ shikiTheme: themeToCodeFenceShiki(readBridge(ThemeBridge)?.theme) }),
	update: {
		ChangedTheme: ($, { shikiTheme }) => $.evolve({ shikiTheme }),
	},
	subscriptions: () => [
		Subscription.make(
			'theme',
			bridgeStream(ThemeBridge).pipe(
				Stream.map((context) =>
					PierreCodeFenceMessage.ChangedTheme({ shikiTheme: themeToCodeFenceShiki(context?.theme) }),
				),
			),
		),
	],
	view: (h, model) =>
		h
			.el(DIFFS_TAG_NAME)
			.attr('style', `--diffs-bg: ${CODE_FENCE_BACKGROUND}`)
			.onMount(DrawCodeFence({ code: h.props.code, language: h.props.language, theme: model.shikiTheme })),
})
