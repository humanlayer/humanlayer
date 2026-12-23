/** More would only fill the prompt. */
const MAX_LISTED_FILES = 50

/** A folder of another task that this one can read. */
export interface SharedFolderInstructions {
	readonly name: string
	/** Where its files come from, for example `screenshots/ in the task "Login page"`. */
	readonly source: string
	readonly isEmpty: boolean
}

/**
 * What every agent is told about its task's artifacts. `folder` is the path the agent should use, and
 * `missingFiles` names the files that couldn't be downloaded to this host. Set `movesFollowFiles` only
 * when the host moves and deletes artifacts with their files. A host does while its owner has the artifact
 * folders experiment on, so the advice about folders goes with it. The plugins only upload, and know
 * nothing about the experiment or `sharedFolders`.
 */
export function artifactInstructions(
	folder: string,
	missingFiles: readonly string[] = [],
	movesFollowFiles = false,
	sharedFolders: readonly SharedFolderInstructions[] = [],
): string {
	const folders = movesFollowFiles ? `\n\n${foldersNote(folder)}` : ''
	const missing = missingFiles.length > 0 ? `\n\n${missingFilesNote(missingFiles)}` : ''
	const shared = sharedFolders.length > 0 ? `\n\n${sharedFoldersNote(folder, sharedFolders)}` : ''
	return `Your task's artifacts are in ${folder}.

If the user requests an rpi: skill, or asks you to continue work on a task, and doesn't mention a file, look here first.${folders}

To search, use this folder as the search path, for example: rg "text" ${folder}
A search that starts at the repository root won't find these files.
The folder can be a symlink. To list it, end its path with a slash, for example: find ${folder}/ -type f
Without the slash, find and ls -l show it as empty.

When conversing with the user or writing markdown artifacts, you can inline artifact previews (HTML, images, etc.; not Markdown) using:
\`\`\`task-artifact
${folder}/${movesFollowFiles ? 'mocks/' : ''}page.html
\`\`\`
Note: The artifact file must be written to the task directory first. This syntax works both in conversation messages and in markdown documents you write to the task directory.
Note: Do not use task-artifact fenced blocks for Markdown artifacts. To reference a Markdown artifact, tell the user the artifact file name and that it is available in the Artifacts tab of the sidebar.
Note: To show an image, save it here (Bash is fine) and embed it with ![alt](${folder}/${movesFollowFiles ? 'screenshots/' : ''}image.png). Images elsewhere, like /tmp, won't display.${shared}${missing}`
}

function foldersNote(folder: string): string {
	return `Keep the documents the user reads, such as research, designs and plans, at the top
level. Put everything else in a folder inside ${folder}, never in a folder of the
same name in the repository:

  mocks/         HTML mockups and the images they use
  screenshots/   images of the product
  experiments/   data and results from trying something, in one folder per experiment
  evidence/      proof that finished work behaves correctly
  uploads/       files the user attached. Don't add your own files here
  tmp/           anything nobody needs next week. Most views hide this folder from the user,
                 but it still uploads, so keep browser profiles and secrets out of it

These won't fit every case. If none does, make a folder with a short, plain name.
Use mv and rm to reorganize. Comments and links follow a moved file. A move onto another file's name makes the content a new version of that file, and the moved file's comments and links stay behind. Move a file and edit it in separate commands, or it can become a new file without them.`
}

function sharedFoldersNote(folder: string, sharedFolders: readonly SharedFolderInstructions[]): string {
	const lines = sharedFolders.map(({ name, source, isEmpty }) => {
		const empty = isEmpty
			? '. It has no files here: either the source folder is empty, or your user cannot open that task'
			: ''
		return `- ${folder}/${name}/ comes from ${source}${empty}`
	})
	return `Other tasks share these folders with your task. They are read-only here, and follow their source:
${lines.join('\n')}
To change a file, change it in the task it comes from. To make your own version, copy it to another folder
with cat, for example cat ${folder}/design/colors.md > ${folder}/colors.md. A copy that cp makes is read-only until that command ends.`
}

function missingFilesNote(files: readonly string[]): string {
	const listed = files.slice(0, MAX_LISTED_FILES).map((file) => `- ${file}`)
	if (files.length > listed.length) listed.push(`- and ${files.length - listed.length} more`)
	return `These files belong to the task, but their newest version hasn't reached this host:
${listed.join('\n')}
HumanLayer keeps trying, and tries again after each shell command, so look for a file again before you need it.
If it still isn't there, or looks out of date, tell the user. Don't guess what it says, and don't write a new file in its place.`
}
