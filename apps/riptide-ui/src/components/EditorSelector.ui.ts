import type { Html } from '@effect/ui/html'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@humanlayer/ui/components/select.ui'

import type { EditorType } from '@/hooks/stores/settingsStore'
import { EDITOR_OPTIONS } from '@/lib/preferences'

const editorTypeOf = (value: string): EditorType | undefined =>
	EDITOR_OPTIONS.find((editor) => editor.value === value)?.value

// The Select's popup has to sit beside its trigger, so the caller passes the trigger's parent element (with its other children already added):
// `EditorSelector(h, { parent: h.div.class('flex items-center gap-4').children(h.p('...')), value, onValueChange: (editor) => msg })`.
export const EditorSelector = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly parent: ReturnType<Html.H<Msg>['div']['class']>
		readonly value: EditorType
		readonly onValueChange: (value: EditorType) => NoInfer<Msg> | undefined
	},
) =>
	Select(h, {
		key: input.key,
		props: {
			items: EDITOR_OPTIONS.map((editor) => ({ value: editor.value, label: editor.label })),
			value: input.value,
		},
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => undefined,
			Picked: ({ value }) => {
				const editor = editorTypeOf(value)
				return editor === undefined ? undefined : input.onValueChange(editor)
			},
		},
		view: (select) =>
			input.parent.children(
				SelectContent(h, select, {
					children: EDITOR_OPTIONS.map((editor) =>
						SelectItem(h, select, {
							value: editor.value,
							children: [
								h.div
									.class('flex flex-col gap-0.5')
									.children(
										h.span.class('font-medium').children(editor.label),
										editor.description
											? h.span
													.class('text-sm opacity-70 group-data-[state=checked]:opacity-100')
													.children(editor.description)
											: undefined,
									),
							],
						}),
					),
				}),
				SelectTrigger(h, select, {
					class: 'w-[150px] shrink-0 h-8 px-2.5',
					children: [
						h.div
							.class('flex items-center gap-1.5')
							.children(
								h.span.children(EDITOR_OPTIONS.find((editor) => editor.value === input.value)?.label),
							),
					],
				}),
			),
	})
