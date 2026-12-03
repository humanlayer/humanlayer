import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { CodeLayerToaster } from '@humanlayer/ui/components/CodeLayerToaster.react'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation'
import { MountReact } from '@humanlayer/ui/runtime/react-mount'
import { createElement } from 'react'

// The toaster stays on React: hosted on a `display: contents` element in the shell's flex column.
const renderToaster = () => createElement(CodeLayerToaster)

// `FullScreenShell(h, { children })`: the full-height frame with the toaster and the scrolling main area.
export const FullScreenShell = <Msg, C extends View.Children<Msg>>(h: Html.H<Msg>, input: { readonly children: C }) =>
	h.div.class('flex flex-col min-h-dvh h-dvh max-h-dvh bg-background text-foreground').children(
		h.div
			.key('toaster')
			.style({ display: 'contents' })
			.onMount(MountReact({ render: renderToaster })),
		h.main.class('flex-1 overflow-auto').children(input.children),
	)

export const LoadingShell = <Msg>(h: Html.H<Msg>) =>
	FullScreenShell(h, {
		children: [
			h.div
				.class('flex h-full items-center justify-center')
				.children(SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' })),
		],
	})
