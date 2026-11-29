import { Story } from '@effect/ui/testing'
import type { Editor } from '@tiptap/react'
import { Stream } from 'effect'
import { expect, it } from 'vitest'

import { createMarkdownViewerV2Editor } from '../viewer/useMarkdownViewerV2Editor.ui'
import {
  ArtifactController,
  ArtifactControllerMessage,
  type ArtifactControllerPortsUi,
} from './useArtifactController.ui'

const ports: ArtifactControllerPortsUi = {
  document: { content: '# Plan\n\nBody.\n' },
  persistence: {
    createComment: () => undefined,
    deleteComment: () => undefined,
    createReply: () => undefined,
    resolveComment: () => undefined,
  },
  comments: { rows: [], authors: new Map() },
  keyboard: {
    documentScopes: ['document'],
    toggleScopes: ['document'],
    reviewScope: 'review',
    enabled: true,
    navigationEnabled: true,
    searchEnabled: true,
  },
  focus: { lastNavWasHotkey: false, setLastNavWasHotkey: () => undefined },
  identity: { artifactId: 'artifact-1', userId: 'user-1' },
}

const props = { ports, hotkeys: () => Stream.empty }

const start = () => ArtifactController.init(props).model
type Model = ReturnType<typeof start>
type Message = typeof ArtifactControllerMessage.Type
type Props = Parameters<typeof ArtifactController.init>[0]
// SAFETY: `update` takes `never` on the erased component type; the messages are this component's own.
const update = ArtifactController.update as unknown as (
  model: Model,
  message: Message,
  props: Props,
) => { readonly model: Model }
const send = (model: Model, message: Message) => update(model, message, props).model

it('starts idle with the panels the ports ask for', () => {
  const model = start()
  expect(model.reviewTarget).toEqual({ phase: 'idle' })
  expect(model.panel.commentRailOpen).toBe(true)
  expect(model.appliedContent).toBe('# Plan\n\nBody.\n')
  expect(model.editor).toBeNull()
})

it('keeps the legend collapse and the comment rail in the Model', () => {
  const model = send(
    send(start(), ArtifactControllerMessage.ToggledFocusHotkeys()),
    ArtifactControllerMessage.ToggledCommentRail(),
  )
  expect(model.focusHotkeysCollapsed).toBe(true)
  expect(model.panel.commentRailOpen).toBe(false)
})

it('draws an empty view-model before the editor exists', () => {
  const view = Story.parts(ArtifactController, { model: start(), props })
  expect(view.editor).toBeNull()
  expect(view.outlineItems).toEqual([])
  expect(view.threads).toEqual([])
  expect(view.composer).toBeNull()
  expect(view.deepLinkReady).toBe(false)
  expect(view.search).toEqual({ isOpen: false, query: '', currentIndex: 0, totalMatches: 0 })
})

it('derives the outline and blocks from the editor the Subscription created', () => {
  const editor = createMarkdownViewerV2Editor({ content: ports.document.content })
  try {
    // SAFETY: the core Editor stands in for the React Editor, as the port's own stream does.
    const model = send(start(), ArtifactControllerMessage.CreatedEditor({ editor: editor as Editor }))
    const view = Story.parts(ArtifactController, { model, props })
    expect(view.outlineItems.map((item) => item.text)).toEqual(['Plan'])
    expect(view.blocks.length).toBeGreaterThan(0)
    expect(view.outlineOpen).toBe(true)
  } finally {
    editor.destroy()
  }
})
