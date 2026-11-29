import { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { isHtmlFile, isImageFile } from '../lib/file-types'
import { Dialog, DialogContent } from './dialog.ui'

// Content-only fullscreen modal for previewable artifacts (image / HTML / PDF).
// `ArtifactFullscreenModal(h, { key?, open, onOpenChange: (open) => msg, fileName, url, iframeRenderKey?, htmlSandbox? })`.
// Its Dialog is a headless owner: give a second modal under one parent its own `key`.
export const ArtifactFullscreenModal = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly open: boolean
    readonly onOpenChange?: ((open: boolean) => NoInfer<Msg> | undefined) | undefined
    readonly fileName: string
    readonly url: string
    // Rekeys iframe previews when the backing artifact changes without changing its URL.
    readonly iframeRenderKey?: string | number | bigint | undefined
    // App-supplied iframe sandbox string; applied only to the HTML iframe (pdf gets none).
    readonly htmlSandbox?: string | undefined
  },
) => {
  const frame = h.iframe
    .attrs({
      src: input.url,
      title: input.fileName,
      sandbox: isHtmlFile(input.fileName) ? input.htmlSandbox : undefined,
      tabindex: '-1',
    })
    .class('w-full h-full border-0')
  return Dialog(h, {
    key: input.key,
    props: { open: input.open },
    onEmit: {
      RequestedOpen: () => input.onOpenChange?.(true),
      RequestedClose: () => input.onOpenChange?.(false),
    },
    view: (dialog) =>
      DialogContent(h, dialog, {
        class: '!max-w-[95vw] !w-[95vw] !h-[95vh] !p-2 !gap-0 overflow-hidden flex items-center justify-center',
        children: [
          isImageFile(input.fileName)
            ? h.img
                .attrs({ src: input.url, alt: input.fileName })
                .class('max-w-full max-h-full object-contain')
            : input.iframeRenderKey === undefined
              ? frame
              : frame.key(String(input.iframeRenderKey)),
        ],
      }) ?? View.text(''),
  })
}
