import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../breadcrumb.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const BreadcrumbDemo = Html.component({
  name: 'BreadcrumbDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => Breadcrumb(h).children(
      BreadcrumbList(h).children(
        BreadcrumbItem(h).children(BreadcrumbLink(h).attr('href', '/').children('Home')),
        BreadcrumbSeparator(h),
        BreadcrumbItem(h).children(BreadcrumbEllipsis(h)),
        BreadcrumbSeparator(h, { children: ['/'] }),
        BreadcrumbItem(h).children(BreadcrumbPage(h).children('Current')),
      ),
    ),
})
