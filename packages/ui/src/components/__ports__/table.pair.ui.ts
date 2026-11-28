import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../table.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const TableDemo = Html.component({
  name: 'TableDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => Table(h, { class: 'w-96' }).children(
      TableCaption(h).children('Caption'),
      TableHeader(h).children(
        TableRow(h).children(TableHead(h).children('Name'), TableHead(h).children('Status')),
      ),
      TableBody(h).children(
        TableRow(h).children(TableCell(h).children('Alpha'), TableCell(h).children('Ready')),
        TableRow(h).attr('data-state', 'selected').children(TableCell(h).children('Beta'), TableCell(h).children('Busy')),
      ),
      TableFooter(h).children(TableRow(h).children(TableCell(h).children('Total'), TableCell(h).children('2'))),
    ),
})
