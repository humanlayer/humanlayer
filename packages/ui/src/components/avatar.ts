import { Html } from '@effect/ui/html'
import { Avatar as KitAvatar, type AvatarImg, AvatarProps, type AvatarSpan } from '@effect/ui-kit/Avatar'
import { Schema } from 'effect'

import { cn } from '../lib/utils'

// Radix's Avatar takes the image source on its `Image` child; the kit's takes it on the root. This owner holds the source (`props`), so a consumer draws the parts:
// `Avatar(h, { props: { src }, view: (avatar) => AvatarRoot(h, avatar).children(AvatarImage(h, avatar, { alt }), AvatarFallback(h, avatar)?.children('AL')) })`.
export const Avatar = Html.component({
  name: 'UiAvatar',
  props: AvatarProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => p.child(KitAvatar, { props: p.props, parts: (avatar) => avatar }),
})

interface AvatarParts {
  readonly root: <Msg, R = never>(element: AvatarSpan<Msg, R>) => AvatarSpan<Msg, R>
  readonly image: <Msg, R = never>(element: AvatarImg<Msg, R>) => AvatarImg<Msg, R> | undefined
  readonly fallback: <Msg, R = never>(element: AvatarSpan<Msg, R>) => AvatarSpan<Msg, R> | undefined
}

export const AvatarRoot = <Msg>(h: Html.H<Msg>, avatar: AvatarParts, input?: { readonly class?: string | undefined }) =>
  avatar
    .root(h.span.attr('data-slot', 'avatar'))
    .class(cn('relative flex size-8 shrink-0 overflow-hidden rounded-none', input?.class))

// `undefined` until the image has loaded, as Radix renders no `<img>` before then.
export const AvatarImage = <Msg>(
  h: Html.H<Msg>,
  avatar: AvatarParts,
  input?: { readonly class?: string | undefined; readonly alt?: string | undefined },
) =>
  avatar
    .image(h.img.attr('data-slot', 'avatar-image').attr('alt', input?.alt))
    ?.class(cn('aspect-square size-full rounded-none', input?.class))

// `undefined` while the image shows or `fallbackDelay` has not passed.
export const AvatarFallback = <Msg>(
  h: Html.H<Msg>,
  avatar: AvatarParts,
  input?: { readonly class?: string | undefined },
) =>
  avatar
    .fallback(h.span.attr('data-slot', 'avatar-fallback'))
    ?.class(cn('bg-muted flex size-full items-center justify-center rounded-none', input?.class))

export const AvatarGroup = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attr('data-slot', 'avatar-group')
    .class(cn('flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background', input?.class))

export const AvatarGroupCount = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attr('data-slot', 'avatar-group-count')
    .class(
      cn(
        'relative flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm text-muted-foreground ring-2 ring-background',
        input?.class,
      ),
    )
