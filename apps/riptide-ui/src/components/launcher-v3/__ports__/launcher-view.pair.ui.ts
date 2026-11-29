import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { LauncherHostControl } from '../controls/LauncherHostControl.ui'
import { LauncherPermissionControl } from '../controls/LauncherPermissionControl.ui'
import {
	LauncherTrayView,
	LauncherV3Status,
	LauncherV3Submit,
	LauncherV3View,
	LauncherWorkflowSummary,
} from '../LauncherV3View.ui'

const DemoMessage = UiSchema.TaggedEnum({ Touched: {} })

const noMessages = { init: () => ({}), update: { Touched: ($: { readonly model: object }) => $.model } }

const HOSTS = [
	{ id: 'local', label: 'Dexters MacBook Pro', isLocal: true },
	{ id: 'remote', label: 'Remote development host', isLocal: false },
] as const

export const LauncherTrayDemo = Html.component({
	name: 'LauncherTrayDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	...noMessages,
	view: (h) => {
		const permission = (key: string) =>
			LauncherPermissionControl(h, {
				key,
				props: { permissionsMode: 'auto', unavailableReasons: {}, idPrefix: key },
				onEmit: { Picked: () => DemoMessage.Touched(), Blurred: () => undefined },
			})
		const host = (key: string) =>
			LauncherHostControl(h, {
				key,
				props: { state: { status: 'available', hosts: HOSTS }, selectedHostId: 'local', isDesktopApp: true },
				onEmit: {
					Picked: () => DemoMessage.Touched(),
					RequestedOpenDaemonSettings: () => undefined,
					RequestedLaunchDesktopApp: () => undefined,
					RequestedDownloadDesktopApp: () => undefined,
					Blurred: () => undefined,
				},
			})
		return LauncherTrayView(h, {
			props: { keys: ['permission', 'host', 'workflow'] },
			slots: {
				permission: permission('permission'),
				'overflow-permission': permission('overflow-permission'),
				host: host('host'),
				'overflow-host': host('overflow-host'),
				workflow: LauncherWorkflowSummary(h),
				'overflow-workflow': LauncherWorkflowSummary(h),
				submit: LauncherV3Submit(h),
			},
		})
	},
})

export const LauncherSubmitDemo = Html.component({
	name: 'LauncherSubmitDemo',
	props: Schema.Struct({
		disabled: Schema.optional(Schema.Boolean),
		submitting: Schema.optional(Schema.Boolean),
		waiting: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	...noMessages,
	view: (h) => LauncherV3Submit(h, h.props),
})

export const LauncherStatusDemo = Html.component({
	name: 'LauncherStatusDemo',
	props: Schema.Struct({ message: Schema.NullOr(Schema.String), waiting: Schema.optional(Schema.Boolean) }),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	...noMessages,
	view: (h) => LauncherV3Status(h, h.props) ?? h.div.class('contents'),
})

export const LauncherPageDemo = Html.component({
	name: 'LauncherPageDemo',
	props: Schema.Struct({ withUploads: Schema.Boolean }),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	...noMessages,
	view: (h) => {
		const box = (label: string) => h.div.children(label)
		return LauncherV3View(h, {
			identity: box('identity'),
			prompt: box('prompt'),
			uploads: h.props.withUploads ? box('uploads') : undefined,
			agent: box('agent'),
			tray: box('tray'),
			'host-state': box('host-state'),
			status: box('status'),
			progress: box('progress'),
			chips: box('chips'),
			drafts: box('drafts'),
			'workflow-graph': box('workflow-graph'),
			workspace: box('workspace'),
		})
	},
})
