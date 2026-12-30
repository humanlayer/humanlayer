import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'
import { artifactPathSchema, sharedFolderNameSchema } from '../../lib/filename-validation'

export const ShareFolderInputSchema = z.object({
	sourceTaskId: z.uuid().describe('The task that has the folder. You need read access to it'),
	sourcePath: artifactPathSchema.describe('The folder in that task, such as screenshots'),
	taskId: z.uuid().describe('The task to show the folder in. You need edit access to it'),
	name: sharedFolderNameSchema.describe('What to call the folder there. Nothing else in the task can use the name'),
})

export const ShareFolderOutputSchema = z.object({
	sharedFolderId: z.uuid(),
	transactionId: z.string(),
})

/**
 * Shows a folder of one task in another, read-only and always up to date. Nobody gains access: the
 * files show only to people who can open the source task.
 */
export const shareFolderContract = contractBuilder.input(ShareFolderInputSchema).output(ShareFolderOutputSchema)
