import type { Html } from '@effect/ui/html'
import { File as FileGlyph, FileText, Folder } from 'lucide'

import { Icon } from '../effect-ui/icon'

// The port of `FileMentionNode`'s markup: tiptap's `NodeViewProps` become the node's attrs, and the host draws the node view with this.
export interface FileMentionNodeInput {
  readonly id: string
  readonly label: string
  readonly isDirectory: boolean
  readonly isArtifact: boolean
}

const mentionIcon = <Msg>(h: Html.H<Msg>, input: FileMentionNodeInput) => {
  const options = { class: 'inline-block mr-1 h-3.5 w-3.5' }
  if (input.isArtifact) {
    return Icon(h, 'FileText', FileText, options)
  }
  return input.isDirectory ? Icon(h, 'Folder', Folder, options) : Icon(h, 'File', FileGlyph, options)
}

export const FileMentionNode = <Msg>(h: Html.H<Msg>, input: FileMentionNodeInput) =>
  h.span
    .class('mention')
    .attrs({
      // NodeViewWrapper marks its root and sets this style.
      'data-node-view-wrapper': '',
      contenteditable: 'false',
      'data-mention': input.id,
      'data-is-artifact': input.isArtifact ? 'true' : 'false',
      'data-is-directory': input.isDirectory ? 'true' : 'false',
    })
    .style({ whiteSpace: 'normal' })
    .children(
      mentionIcon(h, input),
      input.isArtifact ? `@artifact:${input.label || input.id}` : `@file:${input.label || input.id}`,
    )
