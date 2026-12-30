# Correct and recover project memory

Use a [**pin**](checkpoint-pins.md) for a named decision that must survive later saves and restores. Use a **rule** for a constraint specific to one checkpoint. Use a **note** for an observation that can be left out of a short brief. Each save supplies its own rules and watched files. Pins keep their original evidence until you explicitly replace them.

## Correct a free-text note

Run this exercise in a disposable project containing an ordinary `README.md` file. Use a new task and session. The example assumes the `asb` CLI is on your path. From a built source checkout, you can substitute `node /absolute/path/to/dist/cli.js` for `asb`.

~~~sh
asb project checkpoint --task receipts --session practice --history --json
asb project checkpoint --task receipts --session practice --save --expect 0 --agent reviewer --watch README.md --next "Check invoice rounding" --rule "Use test data only" --note "Rounding happens per item"
asb project checkpoint --task receipts --session practice --save --expect 1 --agent reviewer --watch README.md --next "Verify the combined total" --rule "Use test data only" --rule "Round once per invoice" --note "Rounding happens per invoice"
asb project checkpoint --task receipts --session practice --query rounding --tokens 160 --json
~~~

The last command should return checkpoint 2's action and both rules. The original claim can still appear as a **Historical** note. Search ranks matching words and has no way to decide that two statements contradict one another.

~~~sh
asb project checkpoint --task receipts --session practice --ignore 1 --expect 2
asb project checkpoint --task receipts --session practice --query rounding --tokens 160 --json
asb project checkpoint --task receipts --session practice --history --json
~~~

Verify that only the corrected citation appears in the brief. History should show revision 3, checkpoint 2 selected and checkpoint 1 ignored. Ignoring affects the entire checkpoint. Copy any still-valid information to the corrected version before ignoring the original.

For real work, use your own revision from `--history` for each write. If a concurrent update wins, reread the active version and reconcile it before retrying. A checkpoint ID identifies a saved version. A revision counts every successful write, including changes to selection or visibility.

## Undo an exclusion

After the exercise, `--include 1 --expect 3` makes checkpoint 1 searchable again while leaving 2 selected. Only do this if the earlier note is useful. To select 1, use `--restore 1 --expect 4` with the same task and session. Restoring selects that version's action, rules and watched files while retaining the current pins. Project code stays untouched. Ignoring the selected version clears the selection until you save or explicitly restore a version.

## Handle limited context and stale files

~~~sh
asb project checkpoint --task receipts --session practice --chars 40 --json
~~~

With checkpoint 2 selected and an unchanged README, expect `held`. Increase the budget until all active rules and the next action fit. The token estimate covers the brief. Allow extra room for tool framing and the JSON envelope. When a model has very little context, pass only the reviewed `brief` field.

| Recall status | Operator action |
| --- | --- |
| `ready` | Read the active rules. Check historical evidence with `--inspect CITATION` before acting on an older claim. |
| `stale` | Inspect changed paths and `--pins`. Verify the new behavior and refresh each affected decision with `--replace-pin`. |
| `held` | Check the JSON `reason`. For a budget hold, use `required.tokens` and `required.chars`. For an ignored source, inspect `--pins` before replacing, dropping or re-enabling it. |
| `empty` | Check project, task, session, selected version and reader permissions. |

The CLI exits 3 for the last three statuses. Treat any nonzero exit as a stop for automatic handoff. Freshness checks cover the selected checkpoint and each current pin's source. Check other historical notes manually. Use `asb project checkpoint --demo --json` to exercise file drift and recovery without touching your project.

## Retention and recovery

- Saved checkpoints remain on disk until the store is removed. History pages show 20 entries. Follow the returned `before` value with `--history --before ID`. Search considers up to 128 matching earlier checkpoints. Older entries remain available by citation.
- Keep `.shadow-brain/checkpoints/` out of Git and restrict access to it. SQLite stores typed notes, pins, rules, agent labels, file paths and fingerprints in plaintext. Ignored entries remain inspectable. Exclusion does not erase a secret or retract a previous export.
- For a local backup, stop all writers and readers, then copy the **entire checkpoint directory** to protected storage. Keep a separate copy of the project revision. Store backups outside the checkout. Avoid copying a live SQLite file on its own.
- For recovery, stop clients, preserve the current directory separately and restore the complete trusted backup to the same canonical project path. A different project path fails the identity check. Verify the selected citation and watched files with `--history --json` and `--inspect CITATION`. Run the project's tests before resuming work.

See [client permissions](checkpoint-clients.md), [retrieval limits and test results](checkpoint-evaluation.md) and the [checkpoint command reference](launch/RELEASE_NOTES_v7.30.0-rc.1.md).
