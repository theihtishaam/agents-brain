# How much fits in a small handoff?

The [checkpoint quality tests](../tools/verify-checkpoint-quality.mjs) run against a disposable SQLite store. They measure whether Shadow Brain can find a saved observation, identify its source and keep active instructions intact. They use synthetic notes, local files and a second CLI process. They require no model calls or API keys.

## Reproduce the checks

From a source checkout, use a supported Node.js build with SQLite and FTS5.

~~~sh
npm ci --ignore-scripts
npm run build
node --test --test-reporter=spec tools/verify-checkpoint-quality.mjs
~~~

Each run creates fresh projects with randomized citation IDs. The checks compare returned citations to the records actually saved in each project. They also reopen the database from another process with a different working directory.

## Observed results

All six tests passed locally on Windows with Node.js 26.13.1.

| Check | Inputs | Observed behavior |
| --- | --- | --- |
| Find the right earlier fact | Six queries across 31 checkpoints, including 24 newer partial matches | The first historical hit identified the right source in 6 of 6 queries. The longest brief used 64 estimated tokens under a 72-token cap. |
| Keep constraints intact | 48 combinations of token and character limits, including exact boundaries | 20 complete handoffs and 28 explicit holds. No active rule was clipped. |
| Handle a correction | Shipping threshold raised from 250 to 400 | The new rule was active. The older observation was marked historical. Restoring the older version excluded the later correction. |
| Avoid repetition | The same sentence saved three times | One copy survived. A separate historical note retained its own citation and could be ignored independently. |
| Separate contexts | Matching words under different tasks, sessions and sharing permissions | Only eligible observations were returned. An unknown query added no matching notes. An unknown session returned no handoff. |
| Recover after restart | A fresh CLI process, an edited watched file, a deleted file and restored contents | The reopened brief and citations matched exactly. Both file changes withheld the handoff. Restoring the original bytes made it available again. |

## Interpret the results

- Search uses terms from saved notes. The examples exercise English, Arabic, accented spelling and a punctuated identifier. A query with no matching note can still return the active next action and rules.
- The active handoff must fit in full. If the command returns `held`, raise the budget or save a more concise next action and rule set. Repeat all active constraints on each save.
- The budget covers the brief. JSON fields, tool framing and the agent's own prompts use additional context. The token estimate is a local heuristic. Each model can count the same text differently.
- A watched file protects the active checkpoint. An older note can refer to different files that have since changed. Inspect the citation before relying on that older observation. For example, run `asb project checkpoint --task order --session day --inspect CITATION` with a citation from your own brief.
- A save records only the supplied action, rules, notes and watched-file fingerprints. Retrieval considers up to 128 recent matching older checkpoints before ranking eligible notes. Important decisions belong in the active rule set. These six checks cannot establish recall of unsaved facts or accuracy on unrelated repositories.
