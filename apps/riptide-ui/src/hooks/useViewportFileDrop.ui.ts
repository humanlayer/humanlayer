import { Mount } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'

import { registerViewportFileDrop } from '@/lib/viewport-file-drop'

// `useViewportFileDrop(handler)` as a Mount on the surface's root element. It registers for as long as the element
// lives, keeps its place in the registration stack, and reads `enabled` as it changes (`false` where the hook got
// `null`: no task, host offline). A file dropped anywhere in the viewport arrives as a message:
//   h.div.onMount(ViewportFileDrop({ enabled: canUpload }).pipe(Mount.map((files) => Message.DroppedFiles({ files }))))
// Map it with a `Schema` for `File[]` (`opaque<File[]>()`) in the message.
export const ViewportFileDrop = Mount.makeStream(
	'app/ViewportFileDrop',
	{ args: { enabled: Schema.Boolean } },
	(_node: HTMLElement, { enabled }, changes) =>
		Stream.callback<File[]>((queue) =>
			Effect.gen(function* () {
				const state = { enabled }
				const handler = (files: File[]) => {
					Queue.offerUnsafe(queue, files)
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => registerViewportFileDrop({ getHandler: () => (state.enabled ? handler : null) })),
					(unregister) => Effect.sync(unregister),
				)
				yield* Stream.runForEach(changes, (args) =>
					Effect.sync(() => {
						state.enabled = args.enabled
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)
