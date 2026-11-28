import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage, AvatarRoot } from '../avatar.ui'

export const AVATAR_PAIR_IMAGE =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' fill='%23e11d48'/><circle cx='32' cy='26' r='12' fill='white'/><rect x='14' y='42' width='36' height='16' rx='8' fill='white'/></svg>"

const people = [
  { key: 'loaded', src: AVATAR_PAIR_IMAGE, alt: 'Loaded', initials: 'LO', class: undefined },
  { key: 'broken', src: 'data:image/png;base64,broken', alt: 'Broken', initials: 'BR', class: undefined },
  { key: 'none', src: undefined, alt: 'None', initials: 'NO', class: 'size-12 text-lg' },
  { key: 'rounded', src: undefined, alt: 'Rounded', initials: 'RD', class: 'rounded-full' },
]

export const AvatarPairDemo = Html.component({
  name: 'AvatarPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex flex-col gap-4 p-4').children(
      h.div.class('flex items-center gap-3').children(
        people.map((person) =>
          Avatar(h, {
            key: person.key,
            props: { src: person.src },
            view: (avatar) =>
              AvatarRoot(h, avatar, { class: person.class }).children(
                AvatarImage(h, avatar, { alt: person.alt }),
                AvatarFallback(h, avatar)?.children(person.initials),
              ),
          }),
        ),
      ),
      AvatarGroup(h).children(
        ['A', 'B', 'C'].map((initials) =>
          Avatar(h, {
            key: initials,
            props: {},
            view: (avatar) =>
              AvatarRoot(h, avatar, { class: 'rounded-full' }).children(AvatarFallback(h, avatar)?.children(initials)),
          }),
        ),
        AvatarGroupCount(h).children('+3'),
      ),
    ),
})
