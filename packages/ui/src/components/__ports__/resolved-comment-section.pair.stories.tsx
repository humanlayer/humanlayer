import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ResolvedCommentSection } from '../resolved-comment-section'
import {
  RESOLVED_SECTION_PAIR_USER,
  RESOLVED_SECTION_PAIR_USERS,
  ResolvedCommentSectionPair,
  type ResolvedCommentSectionPairVariant,
  resolvedSectionPairThreads,
} from './resolved-comment-section.pair.ui'

const meta = { title: 'Ports/ResolvedCommentSection', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined

const ReactSection = ({ variant }: { variant: ResolvedCommentSectionPairVariant }) => (
  <div className="w-80">
    <ResolvedCommentSection
      threads={resolvedSectionPairThreads(variant)}
      onReply={noop}
      onDelete={noop}
      onEdit={variant === 'actions' ? noop : undefined}
      onUnresolve={variant === 'actions' ? noop : undefined}
      currentUserId={RESOLVED_SECTION_PAIR_USER}
      userLookup={RESOLVED_SECTION_PAIR_USERS}
    />
  </div>
)

const PortSection = ({ variant }: { variant: ResolvedCommentSectionPairVariant }) => (
  <Island component={ResolvedCommentSectionPair} props={{ variant }} islandKey={`resolved-${variant}`} />
)

export const ReactEmpty: Story = { render: () => <ReactSection variant="empty" /> }
export const PortEmpty: Story = { render: () => <PortSection variant="empty" /> }
export const ReactResolved: Story = { render: () => <ReactSection variant="resolved" /> }
export const PortResolved: Story = { render: () => <PortSection variant="resolved" /> }
export const ReactActions: Story = { render: () => <ReactSection variant="actions" /> }
export const PortActions: Story = { render: () => <PortSection variant="actions" /> }
