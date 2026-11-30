import type { Component, View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'

/**
 * Content a component draws where it places it, written as a function of the helper `h` of the view that places it.
 * A reader finds the owner of shared state above it by where it is declared, not by where it is placed: a slot passed
 * down through components that own state (`UpdateProvider`, `UiProvider`...) is declared outside them, so its readers find
 * none. A component that places routed content inside such an owner takes it as a `Render` prop and calls it with its own
 * `h`, inside the owner's closure, so the content is declared there.
 */
export type Render = <Msg>(h: Html.H<Msg>) => View.Content<Msg, Component.Shared.Any> | null

export const RenderProp = opaque<Render>()

// A `Render` that may draw several nodes, for a slot that takes children.
export type RenderMany = <Msg>(h: Html.H<Msg>) => View.Input<Msg, Component.Shared.Any>

export const RenderManyProp = opaque<RenderMany>()
