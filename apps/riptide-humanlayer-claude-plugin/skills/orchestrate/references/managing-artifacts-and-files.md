# Manage task artifacts and files

Artifacts are the files in a task's `.humanlayer/tasks/<slug>/` folder. `storageType` is `postgres` for text and `s3` for binary files. Find task IDs with [list-tasks.md](list-tasks.md).

## List

```bash
humanlayer --dev api artifacts list --task-id <task id> > /tmp/hl-artifacts.json
jq -r '.artifacts[] | [.fileName, .storageType, .fileSizeBytes] | @tsv' /tmp/hl-artifacts.json
```

- `--path "screenshots/"` lists one folder, which must end in `/`. `--path "notes.md"` lists one artifact.
- `--include-deleted` also lists deleted artifacts, which have `"isDeleted": true`.

## Upload a file from disk

The file name can include folders, for example `uploads/notes.md`. Check the type with `file --brief --mime-type "<path>"`.

Text:

```bash
content="$(cat "<path>"; printf x)"; content="${content%x}"
humanlayer --dev api artifacts upsert --task-id <task id> --file-name "<file name>" --content "$content"
```

Binary, or text over about 1 MB, which is too long for one command-line argument:

```bash
f="<path>"
size=$(wc -c < "$f" | tr -d ' ')
hash=$(shasum -a 256 "$f" | cut -d' ' -f1)
type=$(file --brief --mime-type "$f")
humanlayer --dev api artifacts create-upload --task-id <task id> --file-name "<file name>" \
  --content-type "$type" --content-hash "$hash" --file-size-bytes "$size" > /tmp/hl-upload.json
curl -sS -f -X PUT -H "Content-Type: $type" --data-binary @"$f" "$(jq -r .uploadUrl /tmp/hl-upload.json)"
```

- The `printf x` keeps trailing newlines, which `$(...)` would drop.
- `upsert` replaces an artifact with the same name and keeps the old one as a version. Its output says `"created": false` when it replaced one.
- The `Content-Type` header must match `--content-type`.

## Share a folder with another task

To use one task's files in another, share the folder instead of copying it. It shows up there as a read-only folder and follows every change to the original.

```bash
humanlayer --dev api folders share --source-task-id <from task id> --source-path screenshots --task-id <to task id> --name <folder name>
humanlayer --dev api folders unshare --task-id <to task id> --name <folder name>
```

- It needs the Artifact folders experiment, in Settings > Experiments. If the command fails because it is off, copy the files instead, and tell the user about the setting.
- You need read access to the source task and edit access to the task that gets the folder. Nobody gains access: people who can't open the source task see the folder's name and no files.
- The name is one folder at the top of the task. It fails if the task already uses the name.
- Change the files in the source task. Copy a file to another folder to make your own version.

## Copy to another task

Copy a file to change it separately from the original.

Text: read the content, then upsert it into the other task.

```bash
humanlayer --dev api artifacts get --task-id <from task id> --file-name "<file name>" > /tmp/hl-artifact.json
content="$(jq -j .content /tmp/hl-artifact.json; printf x)"; content="${content%x}"
humanlayer --dev api artifacts upsert --task-id <to task id> --file-name "<file name>" --content "$content"
```

Binary: `get` returns a `downloadUrl` instead of `content`. Download the file, then upload it as a binary file above.

```bash
humanlayer --dev api artifacts get --task-id <from task id> --file-name "<file name>" > /tmp/hl-artifact.json
curl -sS -f -o /tmp/hl-artifact-file "$(jq -r .downloadUrl /tmp/hl-artifact.json)"
```

## Move to another task

Copy it, check the hashes match, then delete the original.

## Delete and restore

A path that ends in `/` is a whole folder:

```bash
humanlayer --dev api artifacts delete --task-id <task id> --paths "screenshots/" "notes.md" > /tmp/hl-deleted.json
```

- If nothing is at one of the paths, it fails and deletes nothing.
- Deleting also turns off their public links, which stay off after a restore.
- Each host moves its copy of a deleted file to `.trash/` in the task's folder. A host whose copy has an edit the cloud doesn't have keeps the file and uploads it again, which brings the artifact back.

To undo a delete, pass back the `artifactIds` from its output:

```bash
humanlayer --dev api artifacts restore --task-id <task id> --artifact-ids $(jq -r '.artifactIds[]' /tmp/hl-deleted.json)
```

To restore artifacts deleted earlier, use their `id` from `artifacts list --include-deleted`:

```bash
humanlayer --dev api artifacts restore --task-id <task id> --artifact-ids <artifact id> <artifact id>
```

## Check

```bash
humanlayer --dev api artifacts get --task-id <task id> --file-name "<file name>" | jq -r '.storageType, .contentHash'
```

A copy's `contentHash` matches the source's. For a binary upload, it equals the SHA-256 `$hash`.
