import { PERMISSION_MODES } from '@humanlayer/ui/constants/permission-modes'
import { RPI_SKILLS, SKILL_ID_TO_SLASH_COMMAND } from '@humanlayer/ui/constants/rpi-skills'
import { Effect, Option, Schema, type Stream } from 'effect'

import { type HotkeyPress, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import type { NextStepData } from '@/hooks/live-queries/useTaskHasNextStep.ui'
import { bigintToNumber } from '@/utils/session-transforms'

type DraftSearch = (typeof import('@/routes/_app/sessions/draft').Route)['types']['fullSearchSchema']

const PermissionsMode = Schema.Literals(PERMISSION_MODES)

// `useTaskNextStep({ taskId, canCreateSession, editingSessionId })` as pieces, for the task detail page that owns the state.
// The page's Model holds `nextStep` (`opaque<TaskHasNextStepResult>()`) and `siblingRead`
// (`opaque<LiveQueryRead<...>>()`, initial `noLiveQueryRead()`), and wires:
//   Subscription.make('taskNextStep', [taskId], ([taskId]) =>
//     taskHasNextStepStream(taskId).pipe(Stream.map(ChangedNextStep)))                                  // `@/hooks/live-queries/useTaskHasNextStep.ui`
//   Subscription.make('existingSession', [taskId, targetLabel, cutoffMs, excludeSessionId], ([taskId, targetLabel, cutoffMs, excludeSessionId]) =>
//     existingSessionForNextStepStream({ taskId, targetLabel, cutoffMs, excludeSessionId }).pipe(Stream.map(ChangedSiblings)))
//                                                                                                       // `@/hooks/live-queries/useExistingSessionForNextStep.ui`
//   canProceed && Subscription.make('next-step-hotkey', taskNextStepHotkeyStream().pipe(Stream.map(PressedNextStepHotkey)))
// with `targetLabel = nextStepTargetLabelOf(nextStep.nextStepData)`, `cutoffMs = nextStepCutoffMsOf(nextStep.sessionCreatedAt)`,
// `excludeSessionId = nextStep.sessionId`, `siblingSessionId = siblingSessionIdOf(siblingRead.data, targetLabel)`
// (`useExistingSessionForNextStep.ui`) and `canProceed = taskNextStepHotkeyEnabled({ canCreateSession, nextStepData, editingSessionId })`.
// `view` and `update` read the hook's value with `taskNextStepOf({ nextStepData, siblingSessionId })`; the click and the press run
// `proceedToNextStepEffect({ nextStepData, siblingSessionId })` as a Command body (the press only when `nextStepData` is set).

// The RPI skill the suggested next step names; its label names the target session, e.g. 'create-research' → 'rpi:research'.
export const nextStepSkillOf = (nextStepData: NextStepData | null | undefined) =>
	nextStepData?.nextStepType ? RPI_SKILLS.find((skill) => skill.skillId === nextStepData.nextStepType) : undefined

export const nextStepTargetLabelOf = (nextStepData: NextStepData | null | undefined): string | null =>
	nextStepSkillOf(nextStepData)?.label.name ?? null

// Only siblings created AFTER the source session count, to handle rewind/redo scenarios.
export const nextStepCutoffMsOf = (sessionCreatedAt: bigint | null): number | null =>
	bigintToNumber(sessionCreatedAt) ?? null

// The hook's returned value, minus its handler: `proceedToNextStepEffect` is the handler.
// When the sibling session already exists, the TaskSummary button becomes a "View <phase> session" outline link instead of a launch action.
export const taskNextStepOf = (input: {
	readonly nextStepData: NextStepData | null
	readonly siblingSessionId: string | null
}) => {
	const { nextStepData, siblingSessionId } = input
	const nextStepSkill = nextStepSkillOf(nextStepData)
	const nextStepTargetLabel = nextStepSkill?.label.name ?? null
	const nextStepLabelOverride =
		siblingSessionId && nextStepTargetLabel
			? `View ${nextStepSkill?.label.title ? `${nextStepSkill.label.title} session` : 'session'}`
			: undefined
	return { nextStepData, nextStepTargetLabel, siblingSessionId, nextStepLabelOverride }
}

// `handleProceedToNextStep`: to the sibling session when it exists, else to a draft with the slash command pre-filled.
export const proceedToNextStepEffect = (input: {
	readonly nextStepData: NextStepData | null
	readonly siblingSessionId: string | null
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { nextStepData, siblingSessionId } = input
		if (siblingSessionId) {
			return navigate({ to: '/sessions/$sessionId', params: { sessionId: siblingSessionId } })
		}

		if (!nextStepData) {
			return Effect.void
		}

		const slashCommand = SKILL_ID_TO_SLASH_COMMAND[nextStepData.nextStepType]
		const workingDir = nextStepData.suggestedDirectory || nextStepData.workingDirectory
		const permissionsMode = Option.getOrUndefined(
			Schema.decodeUnknownOption(PermissionsMode)(nextStepData.permissionsMode),
		)
		const search: DraftSearch = { slashCommand, updateTaskDir: true }
		if (nextStepData.taskId) {
			search.taskId = nextStepData.taskId
		}
		if (workingDir) {
			search.workingDirectory = workingDir
		}
		if (permissionsMode) {
			search.permissionsMode = permissionsMode
		}

		return navigate({ to: '/sessions/draft', search })
	})

// The hotkey's `enabled`.
export const taskNextStepHotkeyEnabled = (input: {
	readonly canCreateSession: boolean
	readonly nextStepData: NextStepData | null
	readonly editingSessionId: string | null
}): boolean => input.canCreateSession && !!input.nextStepData && input.editingSessionId === null

// Cmd+Shift+Enter - Proceed to next step. Declare it only while `taskNextStepHotkeyEnabled`.
export const taskNextStepHotkeyStream = (): Stream.Stream<HotkeyPress> =>
	hotkeyStream('mod+shift+enter', {
		scopes: [HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL],
		preventDefault: true,
		enableOnFormTags: true,
		enableOnContentEditable: true,
	})
