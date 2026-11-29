import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Avatar, Byline } from '../Avatar.ui'

// A 40px square that loads at once, and one that never does (its data is not an image), so one avatar shows the picture
// over the initials and one falls back to them.
const picture = (fill: string) =>
	`data:image/svg+xml;utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${fill}"/></svg>`,
	)}`
export const LOADED_PICTURE = picture('#2563eb')
export const BROKEN_PICTURE = 'data:image/png;base64,AAAA'

// The avatars and bylines of Avatar.tsx, drawn through the ported ones.
export const AvatarDemo = Html.component({
	name: 'AvatarDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		h.div
			.style({ display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px' })
			.children(
				h.div
					.style({ display: 'flex', alignItems: 'center', gap: '12px' })
					.children(
						Avatar(h, { key: 'initials', props: { name: 'Ada Lovelace' } }),
						Avatar(h, { key: 'loaded', props: { name: 'Ada Lovelace', src: LOADED_PICTURE } }),
						Avatar(h, { key: 'broken', props: { name: 'Grace Hopper', src: BROKEN_PICTURE } }),
						Avatar(h, { key: 'large', props: { name: 'Alan Turing', size: 32 } }),
						Avatar(h, { key: 'small', props: { name: 'Edsger Dijkstra', size: 12 } }),
					),
				h.div.children(Byline(h, { key: 'person', name: 'Ada Lovelace', src: LOADED_PICTURE, agent: false })),
				h.div.children(Byline(h, { key: 'agent', name: 'Ada Lovelace', src: LOADED_PICTURE, agent: true })),
				h.div.children(Byline(h, { key: 'plain', name: 'Grace Hopper', agent: false, size: 24 })),
			),
})
