import type { Html } from '@effect/ui/html'
import { CircleAlert } from 'lucide'

import { Icon } from '../../../runtime/icon'

export const UnknownMessageContent = <Msg>(h: Html.H<Msg>) =>
  h.div
    .class('flex items-center gap-2 text-sm text-muted-foreground')
    .children(Icon(h, 'CircleAlert', CircleAlert, { class: 'w-4 h-4' }), h.span.children('Unknown message type'))
