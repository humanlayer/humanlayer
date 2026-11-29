import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { NotificationToast } from '../notifications/NotificationToast'
import { NotificationToastPairDemo } from './notification-toast.pair.ui'

const meta = { title: 'Ports/NotificationToast', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const none = () => undefined

const approval = {
  kind: 'approval',
  headline: 'Needs your approval',
  subject: 'Run migrations',
  moreCount: 0,
  shortcut: '⌘⇧N',
} as const
const comment = {
  kind: 'artifact_comment',
  headline: 'Ada Lovelace commented on the plan',
  subject: 'Plan: billing rollout with a subject long enough to truncate in the toast',
  moreCount: 3,
  shortcut: '⌘⇧N',
} as const

export const ReactShortcut: Story = {
  render: () => <NotificationToast {...approval} onOpen={none} onShowAll={none} onClose={none} />,
}
export const PortShortcut: Story = {
  render: () => <Island component={NotificationToastPairDemo} props={approval} />,
}

export const ReactMore: Story = {
  render: () => <NotificationToast {...comment} onOpen={none} onShowAll={none} onClose={none} />,
}
export const PortMore: Story = {
  render: () => <Island component={NotificationToastPairDemo} props={comment} />,
}

export const ReactFailed: Story = {
  render: () => (
    <NotificationToast
      {...approval}
      kind="session_failed"
      headline="Session failed"
      subject="Session 4"
      onOpen={none}
      onShowAll={none}
      onClose={none}
    />
  ),
}
export const PortFailed: Story = {
  render: () => (
    <Island
      component={NotificationToastPairDemo}
      props={{ ...approval, kind: 'session_failed', headline: 'Session failed', subject: 'Session 4' }}
    />
  ),
}
