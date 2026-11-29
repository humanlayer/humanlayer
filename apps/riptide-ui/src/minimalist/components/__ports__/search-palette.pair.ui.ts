import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

import { SearchPalette } from '../SearchPalette.ui'

const OpenPaletteOnMount = Mount.make('OpenPaletteOnMount', {}, (_node: HTMLElement) => Effect.succeed(undefined))

const OpenerMessage = UiSchema.TaggedEnum({ MountedOpener: {} })

// Opens the palette the moment it is on the page, as the story's React twin does with `setSearchOpen(true)`.
const PaletteOpener = Html.component({
	name: 'PaletteOpener',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: OpenerMessage,
}).make({
	init: () => ({}),
	update: { MountedOpener: ($) => $.send(UiProvider, UiStateMessage.ChangedSearchOpen({ open: true })) },
	view: (h) => h.span.onMount(OpenPaletteOnMount({}).pipe(Mount.map(() => OpenerMessage.MountedOpener()))),
})

export const SearchPalettePairDemo = Html.component({
	name: 'SearchPalettePairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () => h.div.children(PaletteOpener(h, { props: {} }), SearchPalette(h, { props: {} })),
		}),
})
