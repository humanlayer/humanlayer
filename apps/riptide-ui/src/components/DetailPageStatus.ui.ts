import type { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'

import { AppBreadcrumb } from '@/components/AppBreadcrumb.ui'
import { ResourceNotFound } from '@/components/ResourceNotFound.ui'

// The app shell skips the breadcrumb on detail routes, so states shown before the page layout render their own.
// Draw it as `DetailPageLoading(h, { label })`. It holds the breadcrumb component, so draw one of the two states per view.
export const DetailPageLoading = <Msg>(h: Html.H<Msg>, input: { readonly label: string }) =>
	h.div.class('flex h-full min-h-0 flex-col').children(
		AppBreadcrumb(h, { props: {} }),
		h.div
			.attr('role', 'status')
			.class('flex flex-1 flex-col items-center justify-center gap-3')
			.children(
				SyncGridAnimation(h, { variant: 'snake', size: 'lg', speed: 120, class: 'text-accent' }),
				h.p.class('text-sm text-muted-foreground').children(input.label),
			),
	)

// Draw it as `DetailPageNotFound(h, { title, description, backTo: { label, path } })`.
export const DetailPageNotFound = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly title: string
		readonly description: string
		readonly backTo: { readonly label: string; readonly path: string }
	},
) =>
	h.div.class('flex h-full min-h-0 flex-col').children(
		AppBreadcrumb(h, { props: {} }),
		h.div.class('min-h-0 flex-1').children(
			ResourceNotFound(h, {
				props: { title: input.title, description: input.description, backTo: input.backTo },
			}),
		),
	)
