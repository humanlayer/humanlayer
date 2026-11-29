import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { CommentColumn } from '../comment-column'
import {
  COMMENT_COLUMN_PAIR_USER,
  COMMENT_COLUMN_PAIR_USERS,
  CommentColumnPair,
  type CommentColumnPairVariant,
  commentColumnPairData,
} from './comment-column.pair.ui'

const meta = { title: 'Ports/CommentColumn', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined

const ReactColumn = ({ variant }: { variant: CommentColumnPairVariant }) => (
  <div className="h-[600px] relative w-80">
    <CommentColumn
      {...commentColumnPairData(variant)}
      onReply={noop}
      onDelete={noop}
      onResolve={variant === 'resolvable' ? noop : undefined}
      currentUserId={COMMENT_COLUMN_PAIR_USER}
      userLookup={COMMENT_COLUMN_PAIR_USERS}
    />
  </div>
)

const PortColumn = ({ variant }: { variant: CommentColumnPairVariant }) => (
  <Island component={CommentColumnPair} props={{ variant }} islandKey={`column-${variant}`} />
)

export const ReactEmpty: Story = { render: () => <ReactColumn variant="empty" /> }
export const PortEmpty: Story = { render: () => <PortColumn variant="empty" /> }
export const ReactSingle: Story = { render: () => <ReactColumn variant="single" /> }
export const PortSingle: Story = { render: () => <PortColumn variant="single" /> }
export const ReactStacked: Story = { render: () => <ReactColumn variant="stacked" /> }
export const PortStacked: Story = { render: () => <PortColumn variant="stacked" /> }
export const ReactResolvable: Story = { render: () => <ReactColumn variant="resolvable" /> }
export const PortResolvable: Story = { render: () => <PortColumn variant="resolvable" /> }
