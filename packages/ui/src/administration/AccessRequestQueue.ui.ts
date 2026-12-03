import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'

import { Button } from '../components/button.ui'
import { Tabs, TabsList, TabsRoot, TabsTrigger } from '../components/tabs.ui'

export type AccessRequestItem = RiptideApiOutputs['auth']['admin']['accessRequests']['list'][number]
export type AccessRequestStatus = 'pending' | 'archived'

export function getAccessRequesterInitials(name: string | null, email: string): string {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? []
  if (parts.length > 1) return `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase()
  if (parts[0]) return parts[0].slice(0, 2).toUpperCase()
  return email.slice(0, 2).toUpperCase()
}

export function formatAccessRequestAge(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`
  const years = Math.floor(months / 12)
  return `${years} year${years === 1 ? '' : 's'} ago`
}

const COLUMN_LABELS = ['Requester', 'Requested artifact', 'Requested', 'Actions']

const isStatus = (value: string): value is AccessRequestStatus => value === 'pending' || value === 'archived'

// `AccessRequestQueue(h, { status, onStatusChange: (status) => msg, requests, renderArtifact: (request) => [...], ... })`.
// Where React took `ReactNode` renderers, the renderers return the cell's children. Give `key` when two are drawn in one view.
export const AccessRequestQueue = <Msg, A extends View.Children<Msg>, P extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly status: AccessRequestStatus
    readonly onStatusChange: (status: AccessRequestStatus) => NoInfer<Msg> | undefined
    readonly requests: ReadonlyArray<AccessRequestItem>
    readonly pendingCount?: number | undefined
    readonly archivedCount?: number | undefined
    readonly isLoading: boolean
    readonly error?: unknown
    readonly onRetry: () => NoInfer<Msg> | undefined
    readonly renderArtifact: (request: AccessRequestItem) => A
    readonly renderPendingActions: (request: AccessRequestItem) => P
  },
) => {
  const { status, requests, pendingCount, archivedCount } = input

  const row = (request: AccessRequestItem) =>
    h.tr
      .key(request.id)
      .class('border-b border-border last:border-b-0')
      .children(
        h.td
          .class('px-3 py-2 align-middle text-sm')
          .children(
            h.div
              .class('flex items-center gap-2')
              .children(
                h.div
                  .class('flex size-7 items-center justify-center bg-muted text-xs text-foreground')
                  .children(getAccessRequesterInitials(request.requesterName, request.requesterEmail)),
                h.div
                  .class('flex min-w-0 flex-col')
                  .children(
                    h.span.class('truncate text-foreground').children(request.requesterEmail),
                    request.requesterName
                      ? h.span.class('truncate text-xs text-muted-foreground').children(request.requesterName)
                      : null,
                  ),
              ),
          ),
        h.td
          .class('px-3 py-2 align-middle text-sm')
          .children(
            input.renderArtifact(request),
            request.taskName ? h.div.class('text-xs text-muted-foreground').children(request.taskName) : null,
          ),
        h.td
          .class('px-3 py-2 align-middle text-sm text-muted-foreground')
          .children(formatAccessRequestAge(request.requestedAt)),
        h.td
          .class('px-3 py-2 align-middle text-sm')
          .children(
            status === 'pending'
              ? input.renderPendingActions(request)
              : h.span.class('text-xs text-muted-foreground').children('—'),
          ),
      )

  const body = () => {
    if (input.isLoading) {
      return h.div.class('py-12 text-center text-xs text-muted-foreground').children('Loading…')
    }
    if (input.error) {
      return h.div
        .class('space-y-3 py-12 text-center text-xs text-muted-foreground')
        .attr('role', 'alert')
        .children(
          h.p.children('Unable to load access requests.'),
          Button(h, { size: 'sm', variant: 'outline' })
            .on('click', () => input.onRetry())
            .children('Retry'),
        )
    }
    if (requests.length === 0) {
      return h.div
        .class('py-12 text-center text-xs text-muted-foreground')
        .children(status === 'pending' ? 'No pending access requests.' : 'No archived requests.')
    }
    return h.div
      .class('overflow-x-auto border border-border')
      .children(
        h.table
          .class('w-full min-w-[660px] border-collapse')
          .children(
            h.thead.children(
              h.tr
                .class('bg-muted/50')
                .children(
                  COLUMN_LABELS.map((label) =>
                    h.th
                      .key(label)
                      .class(
                        'border-b border-border px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground',
                      )
                      .children(label),
                  ),
                ),
            ),
            h.tbody.children(requests.map(row)),
          ),
      )
  }

  return h.div.class('space-y-4').children(
    Tabs(h, {
      key: input.key,
      props: { value: status, tabs: [{ value: 'pending' }, { value: 'archived' }] },
      onEmit: { Selected: ({ value }) => (isStatus(value) ? input.onStatusChange(value) : undefined) },
      view: (tabs) =>
        TabsRoot(h, tabs).children(
          TabsList(h, tabs).children(
            TabsTrigger(h, tabs, { value: 'pending' }).children(
              `Pending${pendingCount === undefined ? '' : ` (${pendingCount})`}`,
            ),
            TabsTrigger(h, tabs, { value: 'archived' }).children(
              `Archived${archivedCount === undefined ? '' : ` (${archivedCount})`}`,
            ),
          ),
        ),
    }),
    body(),
  )
}
